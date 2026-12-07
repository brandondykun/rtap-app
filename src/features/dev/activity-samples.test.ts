import { describe, expect, it } from '@jest/globals';

import { activitySample, PREVIEW_STATES } from './activity-samples';

const NOW = new Date(2026, 10, 24, 15, 0).getTime();

describe('activitySample', () => {
  it("gives each state its own badge", () => {
    const labels = Object.fromEntries(PREVIEW_STATES.map((s) => [s, activitySample(s, NOW).status?.label]));
    expect(labels).toEqual({
      synced: 'Everything is synced',
      uploading: 'Waiting to upload',
      offline: 'Waiting to upload',
      fixing: 'Needs fixing',
      local: 'Not shared',
      stopped: 'Waiting to upload',
      loading: 'Everything is synced',
      empty: 'Everything is synced',
      quiet: 'Everything is synced',
      starting: 'Needs fixing',
    });
  });

  it('shows teammates, every affiliation, a run of edits and the 30-day end when synced', () => {
    const { history } = activitySample('synced', NOW);
    expect(new Set(history.rows.map((r) => r.actor))).toEqual(new Set(['You', 'VIPER 1', 'GHOST', 'Someone']));
    expect(new Set(history.rows.map((r) => r.affiliation).filter(Boolean))).toEqual(new Set(['friend', 'hostile', 'neutral', 'unknown']));
    expect(history.rows.find((r) => r.count > 1)).toMatchObject({ actor: 'VIPER 1', text: 'moved HOS-3', count: 4 });
    expect(history.missionOlderThanWindow).toBe(true);
  });

  it("marks new today's teammate changes and one synced late, never your own", () => {
    const { history, seen } = activitySample('synced', NOW);
    const fresh = history.rows.filter((r) => r.newestSeq !== null && seen != null && r.newestSeq > seen);
    expect(fresh.map((r) => `${r.actor} ${r.text}`)).toEqual(
      expect.arrayContaining(['VIPER 1 moved HOS-3', 'GHOST added EA-1', 'GHOST added OP-2']),
    );
    expect(fresh.some((r) => r.self)).toBe(false);
    expect(fresh.some((r) => r.actor === 'Someone')).toBe(false);
  });

  it("a file that never synced shows only this device's changes, and its problems can't be dismissed", () => {
    const local = activitySample('local', NOW);
    expect(local.history.rows.every((r) => r.self)).toBe(true);
    expect(local.localNote).toBe('This mission stays on this device. Sign in, then Start sharing to bring your team in.');
    expect(local.canDismiss).toBe(false);
  });

  it('needs fixing lists real problem copy, one of them one that keeps the only copy', () => {
    const { fixing, waitingLine } = activitySample('fixing', NOW);
    expect(fixing.map((r) => r.message.fix)).toContain('Shorten its name to sync it.');
    expect(fixing.filter((r) => r.protects)).toHaveLength(1);
    expect(waitingLine).toEqual({ lead: 'Not connected.', text: "4 changes will upload when you're back online." });
  });

  it('says why changes wait', () => {
    // Uploading: no line (it would pop in and out); the marks pulse instead.
    expect(activitySample('uploading', NOW)).toMatchObject({ waitingLine: null, uploading: true });
    expect(activitySample('stopped', NOW).waitingLine).toEqual({ lead: null, text: '4 changes will upload when you sign back in.' });
    expect(activitySample('synced', NOW).waitingLine).toBeNull();
  });

  it('empty has no rows on a new mission, and on an older one (quiet); loading more shows the spinner', () => {
    expect(activitySample('empty', NOW).history).toMatchObject({ rows: [], missionOlderThanWindow: false });
    expect(activitySample('quiet', NOW).history).toMatchObject({ rows: [], missionOlderThanWindow: true });
    expect(activitySample('loading', NOW).history.more).toBe(true);
  });
});
