import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { MenuSelect } from '@/components/menu/MenuSelect';
import { MenuToggle } from '@/components/menu/MenuToggle';
import { FormSheet } from '@/components/ui/FormSheet';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { TextField } from '@/components/ui/TextField';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { RANK_MAX } from '@/features/account/NameAndRankScreen';
import { isLandscape } from '@/features/map/layout';
import { DISMOUNTED_ROLES, entityOfRole, roleOfEntity, teammateSidc, UNIT_TYPES, type UnitType } from '@/features/symbology/presets';
import { RoleSymbolImage } from '@/features/symbology/RoleSymbolImage';
import { SymbolImage } from '@/features/symbology/SymbolImage';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { CALLSIGN_MAX, CALLSIGN_RULE, normalizeCallsign } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';

import { setMissionIdentity, type SetMissionIdentityBody } from './api';
import { callsignTaken, sharingMessage } from './messages';
import { observeMissionAccess, type MissionAccess } from './roles';
import { observeTeamMission, type TeamMission } from './team-data';

/** The roles to pick from, each with the symbol it gives (a friendly dismounted individual, no leader mark). */
const ROLE_OPTIONS = DISMOUNTED_ROLES.map((id) => {
  const t = UNIT_TYPES.find((u) => u.id === id)!;
  const sidc = teammateSidc(entityOfRole(id), false);
  return { value: id, label: t.label, keywords: t.keywords, icon: <SymbolImage sidc={sidc} width={32} height={26} />, fieldIcon: <SymbolImage sidc={sidc} width={26} height={20} /> };
});

/**
 * The Callsign, rank and role sheet (from Edit under Mission callsign, rank and role, on Team): a callsign and rank used
 * only in this mission (empty fields use the account's), and the role and leader mark that set the symbol the team sees
 * you as, previewed here. Prefilled with what you set for this mission; a failed save keeps the sheet open with the reason
 * and what was typed.
 */
export function MissionIdentityScreen({ missionId }: { missionId: string }) {
  const router = useRouter();
  const ctx = useCommandContext();
  const user = useAccount((s) => s.user);
  const myPublicId = user?.public_id ?? null;
  // Remembered as Team (where it opens from) read them, so the fields open filled in; until both are read the sheet shows
  // none of them, never empty fields that then fill.
  const mission = useRememberedObservable<TeamMission | null>(ctx.db, `team-mission:${missionId}`, () => observeTeamMission(ctx.db, missionId), null, [ctx, missionId]);
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `team-access:${missionId}:${myPublicId ?? ''}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  const known = mission !== null && access !== null;
  const mine = access?.members.find((m) => m.publicId === myPublicId);
  const accountCallsign = user?.preferred_callsign ?? '';
  const accountRank = user?.rank ?? '';

  // Prefilled once, when the own row first arrives (typing is never overwritten).
  const [callsign, setCallsign] = useState<string | null>(null);
  const [rank, setRank] = useState<string | null>(null);
  const [role, setRole] = useState<UnitType | null>(null);
  const [leader, setLeader] = useState<boolean | null>(null);
  const callsignValue = callsign ?? mine?.missionCallsign ?? '';
  const rankValue = rank ?? mine?.missionRank ?? '';
  const roleValue = role ?? roleOfEntity(mine?.missionRole);
  const leaderValue = leader ?? mine?.missionLeader ?? false;
  const [saving, setSaving] = useState(false);
  // A ref, not state: a second tap in the same frame must see the first tap's lock.
  const busy = useRef(false);
  // The field at fault turns red: `callsign` for a taken or invalid callsign, `both` for anything else.
  const [error, setError] = useState<{ text: string; field: 'callsign' | 'both' } | null>(null);
  const close = () => router.back();

  const save = async () => {
    // Until the own row loads there is nothing to compare with: saving then would clear what was set.
    if (busy.current || !mine) return;
    setError(null);
    const typed = callsignValue.trim();
    const normalized = typed === '' ? '' : normalizeCallsign(typed);
    if (normalized === null) return setError({ text: CALLSIGN_RULE, field: 'callsign' });
    // Only what changed is sent: sending a prefilled automatic callsign (HAWK 2) would make it a chosen one.
    const body: SetMissionIdentityBody = {};
    if (normalized !== mine.missionCallsign) body.callsign = normalized;
    const trimmedRank = rankValue.trim();
    if (trimmedRank !== mine.missionRank.trim()) body.rank = trimmedRank;
    const roleEntity = entityOfRole(roleValue);
    // A role this app doesn't know reads as Unspecified: only a pick changes it, so it's never cleared unasked.
    if (role !== null && roleEntity !== mine.missionRole) body.role = roleEntity;
    if (leaderValue !== mine.missionLeader) body.leader = leaderValue;
    if (Object.keys(body).length === 0) return router.back();
    busy.current = true;
    setSaving(true);
    const result = await setMissionIdentity(missionId, body);
    busy.current = false;
    setSaving(false);
    if (!result.ok) {
      // A cleared field is refused when the account callsign it goes back to is shown by someone else.
      setError(
        result.error.code === 'callsign_taken'
          ? { text: callsignTaken(normalized || accountCallsign), field: 'callsign' }
          : { text: sharingMessage(result.error, 'missionIdentity'), field: 'both' },
      );
      return;
    }
    router.back();
  };

  // As Name and rank: iPhone landscape shows the sheet full screen, so the ✕ closes it and the fields share a row.
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const account = accountRank ? `${accountCallsign} · ${accountRank}` : accountCallsign;

  return (
    <FormSheet testID="mission-identity-form" title="Callsign, rank and role" onClose={close} closeButton>
      {known ? (
        <>
          <View testID="mission-identity-fields" className={landscape ? 'flex-row gap-3' : 'gap-4'}>
            <View className={landscape ? 'flex-1' : undefined}>
              <TextField
                clearable
                accessibilityLabel="Callsign"
                placeholder={accountCallsign || 'Callsign'}
                value={callsignValue}
                onChangeText={setCallsign}
                autoFocus
                autoCapitalize="characters"
                maxLength={CALLSIGN_MAX}
                returnKeyType="next"
                invalid={error !== null}
              />
            </View>
            <View className={landscape ? 'flex-1' : undefined}>
              <TextField
                clearable
                accessibilityLabel="Rank"
                accessibilityHint="Optional"
                placeholder={accountRank || 'Rank'}
                // Rank can stay empty: marked Optional until something is typed (then the × shows there).
                trailing={
                  rankValue ? undefined : (
                    <Text testID="rank-optional" className="text-sm text-text-muted">
                      Optional
                    </Text>
                  )
                }
                value={rankValue}
                onChangeText={setRank}
                autoCapitalize="none"
                maxLength={RANK_MAX}
                returnKeyType="done"
                onSubmitEditing={() => void save()}
                invalid={error?.field === 'both'}
              />
            </View>
          </View>
          <Text className="text-sm text-text-muted">
            {`Set a different callsign and rank for ${mission?.name ?? 'this mission'}. This will not affect your account callsign and rank. Leave empty to use ${account}.`}
          </Text>
          <View testID="mission-identity-role" className="gap-3">
            <MenuSelect<UnitType> label="Role" options={ROLE_OPTIONS} value={roleValue} onChange={setRole} />
            <MenuToggle label="Leader" value={leaderValue} onValueChange={setLeader} />
            <View testID="mission-identity-preview" className="flex-row items-center gap-3 pt-2">
              <RoleSymbolImage sidc={teammateSidc(entityOfRole(roleValue), leaderValue)} width={48} height={40} />
              <Text className="text-sm text-text-muted">How your team sees you</Text>
            </View>
          </View>
          {error ? <Text className="text-sm text-danger">{error.text}</Text> : null}
          <SheetButtons submitLabel="Save" busy={saving || !mine} onSubmit={() => void save()} onCancel={close} />
        </>
      ) : (
        <LoadingSpinner testID="mission-identity-loading" label="Loading your callsign and rank" />
      )}
    </FormSheet>
  );
}
