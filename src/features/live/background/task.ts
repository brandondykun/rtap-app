import type { LocationObject } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { request } from '@/features/account/request';
import { api } from '@/lib/api/client';
import type { ApiFailure } from '@/lib/api/errors';
import { useAccount } from '@/stores/account';
import { useLocationSharing } from '@/stores/location-sharing';

import { noteOwnerStop } from '../use-owner-stop';
import { BACKGROUND_TASK, readBackgroundJob, readBackgroundSent, stopBackgroundSharing, writeBackgroundSent, type BackgroundJob } from './controller';
import { backgroundFix, shouldSendBackground } from './decide';

type Body = TaskManager.TaskManagerTaskBody<{ locations?: LocationObject[] } | null>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/**
 * Whether a refused send means this device must stop sending there: not a member (404), the mission not running, the
 * owner's stop (the switch turns off, with the member's notice when the app is next in front), the session ended (a
 * 401 the client's refresh couldn't fix) or no API in this build. A rate limit, a server error or no connection only
 * skips that fix.
 */
function refusedForGood(failure: ApiFailure, job: BackgroundJob): boolean {
  if (failure.kind === 'unavailable') return true;
  if (failure.kind !== 'api') return false;
  if (failure.status === 401 || failure.status === 404) return true;
  if (failure.status !== 409) return false;
  if (failure.code === 'location_stopped') {
    const stoppedAt = isRecord(failure.data) ? failure.data.stopped_at : undefined;
    if (typeof stoppedAt === 'string') noteOwnerStop(job.missionId, stoppedAt, job.missionCreatedAtMs, job.role);
    return true;
  }
  return failure.code === 'mission_not_running';
}

/** One send at a time: a batch arriving while one is out is skipped (a newer fix follows). */
let sending = false;

/**
 * Each batch of background fixes: sends the newest as a `background` position (it never counts as mission activity)
 * when the cadence allows, or stops the updates when they shouldn't run any more. Sending stops once the job is gone,
 * its account isn't the one signed in, or the mission's switch is off. Nothing goes out while the app is in front:
 * the live socket sends then.
 */
export async function runBackgroundTask({ data, error, executionInfo }: Body): Promise<void> {
  if (error || executionInfo?.appState === 'active') return;
  const locations = data?.locations ?? [];
  if (locations.length === 0 || sending) return;
  const job = readBackgroundJob();
  if (!job || useAccount.getState().user?.id !== job.accountId) return stopBackgroundSharing();
  const sharing = useLocationSharing.getState();
  if (!sharing.sharingOn(job.missionId, job.missionCreatedAtMs)) return stopBackgroundSharing();
  // A DELETE of this device's position there is still owed: nothing goes out until the app has sent it.
  if (sharing.liveClearPending.includes(job.missionId)) return;

  const newest = locations.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
  const fix = backgroundFix(newest);
  const now = Date.now();
  if (!shouldSendBackground(readBackgroundSent(), fix, now)) return;

  sending = true;
  try {
    const ackStop = sharing.byMission[job.missionId]?.ackStop ?? null;
    const result = await request(() =>
      api.POST('/api/v1/missions/{mission_id}/position/', {
        params: { path: { mission_id: job.missionId } },
        body: { ...fix, source: 'background', ack_stop: ackStop },
      }),
    );
    if ('data' in result) writeBackgroundSent({ lat: fix.lat, lon: fix.lon, sentAtMs: now });
    else if (refusedForGood(result.failure, job)) await stopBackgroundSharing();
  } finally {
    sending = false;
  }
}

// At module scope, so a launch by the system without the UI (the task waking the app) has it defined.
TaskManager.defineTask<{ locations?: LocationObject[] } | null>(BACKGROUND_TASK, runBackgroundTask);
