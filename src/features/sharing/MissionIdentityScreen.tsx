import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MenuSelect } from '@/components/menu/MenuSelect';
import { FormScroll } from '@/components/ui/FormScroll';
import { Icon } from '@/components/ui/Icon';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Backdrop, PAGE_PORTRAIT_SIDE, PageTopBar, PageTopDivider } from '@/components/ui/PageChrome';
import { SheetButtons } from '@/components/ui/SheetButtons';
import { TextField } from '@/components/ui/TextField';
import { Card, Section } from '@/features/account/ui/AccountParts';
import { RANK_MAX } from '@/features/account/NameAndRankScreen';
import { isLandscape } from '@/features/map/layout';
import { DISMOUNTED_ROLES, entityOfRole, roleOfEntity, teammateSidc, UNIT_TYPES, type UnitType } from '@/features/symbology/presets';
import { RoleSymbolImage } from '@/features/symbology/RoleSymbolImage';
import { SymbolImage } from '@/features/symbology/SymbolImage';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useScrolled } from '@/hooks/use-scrolled';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { CALLSIGN_MAX, CALLSIGN_RULE, normalizeCallsign } from '@/lib/identity/callsign';
import { useAccount } from '@/stores/account';
import { useTheme } from '@/theme/ThemeProvider';

import { setMissionIdentity, type SetMissionIdentityBody } from './api';
import { callsignTaken, sharingMessage } from './messages';
import { observeMissionAccess, type MissionAccess } from './roles';
import { observeTeamMission, type TeamMission } from './team-data';

/** The groups don't stretch across a wide screen. */
const MAX_CONTENT_WIDTH = 720;

/** The roles to pick from, each with the symbol it gives (a friendly dismounted individual, no leader mark). Unspecified first, then A to Z. */
const ROLE_OPTIONS = DISMOUNTED_ROLES.map((id) => {
  const t = UNIT_TYPES.find((u) => u.id === id)!;
  const sidc = teammateSidc(entityOfRole(id), false);
  return { value: id, label: t.label, keywords: t.keywords, icon: <SymbolImage sidc={sidc} width={30} height={30} />, fieldIcon: <SymbolImage sidc={sidc} width={24} height={24} /> };
}).sort((a, b) => Number(b.value === 'dismounted-unspecified') - Number(a.value === 'dismounted-unspecified') || a.label.localeCompare(b.label));

/** A field's label over it: small capitals, muted (the design's field label). */
function FieldLabel({ children }: { children: string }) {
  return <Text className="text-xs font-semibold uppercase tracking-widest text-text-muted">{children.toUpperCase()}</Text>;
}

/**
 * The Callsign, rank and role screen (a page over Team, from Edit under Mission callsign, rank and role): a callsign and
 * rank used only in this mission (empty fields use the account's, which their placeholders show), and the role and leader
 * mark that set the symbol the team sees you as, previewed at the top. Prefilled with what you set for this mission; a
 * failed save keeps the screen open with the reason and what was typed.
 */
export function MissionIdentityScreen({ missionId }: { missionId: string }) {
  const router = useRouter();
  const ctx = useCommandContext();
  const { colors } = useTheme();
  const user = useAccount((s) => s.user);
  const myPublicId = user?.public_id ?? null;
  // Remembered as Team (where it opens from) read them, so the fields open filled in; until both are read the screen
  // shows none of them, never empty fields that then fill.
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

  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const scroll = useScrolled();
  const sides = { paddingLeft: insets.left + PAGE_PORTRAIT_SIDE, paddingRight: insets.right + PAGE_PORTRAIT_SIDE };
  // A modal on iOS starts below the status bar in portrait (as Team does); landscape and Android show it full screen.
  const top = Platform.OS === 'android' || landscape ? insets.top : 0;
  const missionName = mission?.name ?? 'this mission';
  // What the team sees: this mission's rank and callsign (else the account's), and LEAD with the leader mark.
  const shownRank = rankValue.trim() || accountRank;
  const shownCallsign = callsignValue.trim().toUpperCase() || accountCallsign;

  return (
    <View testID="mission-identity-form" className="flex-1 overflow-hidden bg-surface-sunken">
      <Backdrop width={width} height={height} />
      <PageTopBar testID="mission-identity-top" title="TEAM" onBack={close} close style={{ paddingTop: top + 12, ...sides }} />
      <PageTopDivider testID="mission-identity-top-divider" scrolled={scroll.scrolled} />
      <FormScroll
        testID="mission-identity-scroll"
        // A tap anywhere that isn't a control, or a drag, puts the keyboard away.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        onScroll={scroll.onScroll}
        scrollEventThrottle={scroll.scrollEventThrottle}
        contentContainerStyle={{ ...sides, paddingTop: 16, paddingBottom: insets.bottom + 24 }}>
        <View className="w-full gap-6 self-center" style={{ maxWidth: MAX_CONTENT_WIDTH }}>
          <View className="gap-1">
            <Text accessibilityRole="header" className="text-2xl font-bold text-text">
              Callsign, rank and role
            </Text>
            <Text testID="mission-identity-for" className="text-base text-text-muted">
              For <Text className="font-bold text-text-body">{missionName}</Text>
            </Text>
          </View>
          {known ? (
            <>
              {/* What the team will see, at the top, so it follows the fields and the role below as they change. */}
              <Card testID="mission-identity-preview">
                {[
                  <View key="preview" className="flex-row items-center gap-4 px-4 py-3.5">
                    <RoleSymbolImage sidc={teammateSidc(entityOfRole(roleValue), leaderValue)} width={40} height={36} />
                    <View className="min-w-0 shrink grow gap-0.5">
                      <Text className="font-mono-bold text-xs uppercase tracking-[2px] text-text-muted">How your team sees you</Text>
                      <View className="flex-row flex-wrap items-center gap-2">
                        {shownRank ? <Text className="font-mono text-xl tracking-[1px] text-text-muted">{shownRank}</Text> : null}
                        <Text className="font-mono-bold text-xl tracking-[1px] text-text">{shownCallsign}</Text>
                        {leaderValue ? (
                          <View className="rounded-md bg-accent-selected-tag px-2 py-0.5">
                            <Text className="font-mono-bold text-[11px] uppercase tracking-[1.5px] text-accent">LEAD</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="text-sm text-text-muted">{`In ${missionName} only`}</Text>
                    </View>
                  </View>,
                ]}
              </Card>
              <Section title="Callsign & rank">
                <Card testID="mission-identity-names">
                  {[
                    <View key="fields" className="gap-4 p-4">
                      <View className="gap-2">
                        <FieldLabel>Callsign</FieldLabel>
                        <TextField
                          mono
                          clearable
                          accessibilityLabel="Callsign"
                          placeholder={accountCallsign || 'Callsign'}
                          value={callsignValue}
                          onChangeText={setCallsign}
                          autoCapitalize="characters"
                          maxLength={CALLSIGN_MAX}
                          returnKeyType="next"
                          invalid={error?.field === 'callsign' || error?.field === 'both'}
                        />
                      </View>
                      <View className="gap-2">
                        <FieldLabel>Rank</FieldLabel>
                        <TextField
                          mono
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
                          invalid={error?.field === 'both'}
                        />
                      </View>
                    </View>,
                    <View key="note" className="flex-row gap-3 px-4 py-3">
                      {/* Half-way to the page's darker surface, so the note sits back from the fields above it. */}
                      <View pointerEvents="none" className="absolute inset-0 bg-surface-sunken opacity-50" />
                      <Icon name="information-outline" size={20} color={colors['text-muted']} />
                      <Text className="flex-1 text-base leading-6 text-text-muted">{`Only changes how you appear in ${missionName}. Your account callsign and rank stay the same.`}</Text>
                    </View>,
                  ]}
                </Card>
              </Section>
              <Section title="Role">
                <Card testID="mission-identity-role">
                  {[
                    <View key="role" className="p-4">
                      <MenuSelect<UnitType> label="Role" options={ROLE_OPTIONS} value={roleValue} onChange={setRole} />
                    </View>,
                    <View key="leader" className="flex-row items-center justify-between gap-3 px-4 py-3.5">
                      <View className="shrink gap-0.5">
                        <Text className="text-base font-semibold text-text">Team leader</Text>
                        <Text className="text-sm text-text-muted">Shows you as leader to your team</Text>
                      </View>
                      <Switch
                        accessibilityLabel="Team leader"
                        value={leaderValue}
                        onValueChange={setLeader}
                        trackColor={{ false: colors.border, true: colors.accent }}
                        thumbColor={colors.text}
                        ios_backgroundColor={colors.border}
                      />
                    </View>,
                  ]}
                </Card>
              </Section>
              <View className="gap-3">
                {error ? <Text className="text-sm text-danger">{error.text}</Text> : null}
                <SheetButtons submitLabel="Save" busy={saving || !mine} onSubmit={() => void save()} onCancel={close} />
              </View>
            </>
          ) : (
            <LoadingSpinner testID="mission-identity-loading" label="Loading your callsign, rank and role" />
          )}
        </View>
      </FormScroll>
    </View>
  );
}
