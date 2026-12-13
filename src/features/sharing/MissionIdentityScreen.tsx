import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Platform, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MenuSelect } from "@/components/menu/MenuSelect";
import { MenuToggle } from "@/components/menu/MenuToggle";
import { MenuGroup } from "@/components/menu/MenuGroup";
import { MenuSection } from "@/components/menu/MenuSection";
import { FormScroll } from "@/components/ui/FormScroll";
import {
  Backdrop,
  PAGE_PORTRAIT_SIDE,
  PageTopBar,
  PageTopDivider,
} from "@/components/ui/PageChrome";
import { SheetButtons } from "@/components/ui/SheetButtons";
import { TextField } from "@/components/ui/TextField";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { RANK_MAX } from "@/features/account/NameAndRankScreen";
import { isLandscape } from "@/features/map/layout";
import {
  DISMOUNTED_ROLES,
  entityOfRole,
  roleOfEntity,
  teammateSidc,
  UNIT_TYPES,
  type UnitType,
} from "@/features/symbology/presets";
import { RoleSymbolImage } from "@/features/symbology/RoleSymbolImage";
import { roleText } from "@/features/team/roster";
import { SymbolImage } from "@/features/symbology/SymbolImage";
import { useRememberedObservable } from "@/hooks/use-observable";
import { useScrolled } from "@/hooks/use-scrolled";
import { useCommandContext } from "@/lib/db/command-context-provider";
import {
  CALLSIGN_MAX,
  CALLSIGN_RULE,
  normalizeCallsign,
} from "@/lib/identity/callsign";
import { useAccount } from "@/stores/account";

import { setMissionIdentity, type SetMissionIdentityBody } from "./api";
import { callsignTaken, sharingMessage } from "./messages";
import { observeMissionAccess, type MissionAccess } from "./roles";
import { observeTeamMission, type TeamMission } from "./team-data";

/** About's width: the groups don't stretch across a wide screen. */
const MAX_CONTENT_WIDTH = 720;
/** Each group pads its own sides by 16; the page pads the rest so they line up with the bar. */
const GROUP_INSET = 16;

/** The roles to pick from, each with the symbol it gives (a friendly dismounted individual, no leader mark). */
const ROLE_OPTIONS = DISMOUNTED_ROLES.map((id) => {
  const t = UNIT_TYPES.find((u) => u.id === id)!;
  const sidc = teammateSidc(entityOfRole(id), false);
  return {
    value: id,
    label: t.label,
    keywords: t.keywords,
    icon: <SymbolImage sidc={sidc} width={32} height={26} />,
    fieldIcon: <SymbolImage sidc={sidc} width={26} height={20} />,
  };
  // Unspecified first, then A to Z (as the unit form lists its types).
}).sort(
  (a, b) =>
    Number(b.value === "dismounted-unspecified") -
      Number(a.value === "dismounted-unspecified") ||
    a.label.localeCompare(b.label),
);

/**
 * The Callsign, rank and role screen (a page over Team, from Edit under Mission callsign, rank and role): a callsign and rank used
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
  const mission = useRememberedObservable<TeamMission | null>(
    ctx.db,
    `team-mission:${missionId}`,
    () => observeTeamMission(ctx.db, missionId),
    null,
    [ctx, missionId],
  );
  const access = useRememberedObservable<MissionAccess | null>(
    ctx.db,
    `team-access:${missionId}:${myPublicId ?? ""}`,
    () => observeMissionAccess(ctx.db, missionId, myPublicId),
    null,
    [ctx, missionId, myPublicId],
  );
  const known = mission !== null && access !== null;
  const mine = access?.members.find((m) => m.publicId === myPublicId);
  const accountCallsign = user?.preferred_callsign ?? "";
  const accountRank = user?.rank ?? "";

  // Prefilled once, when the own row first arrives (typing is never overwritten).
  const [callsign, setCallsign] = useState<string | null>(null);
  const [rank, setRank] = useState<string | null>(null);
  const [role, setRole] = useState<UnitType | null>(null);
  const [leader, setLeader] = useState<boolean | null>(null);
  const callsignValue = callsign ?? mine?.missionCallsign ?? "";
  const rankValue = rank ?? mine?.missionRank ?? "";
  const roleValue = role ?? roleOfEntity(mine?.missionRole);
  const leaderValue = leader ?? mine?.missionLeader ?? false;
  const [saving, setSaving] = useState(false);
  // A ref, not state: a second tap in the same frame must see the first tap's lock.
  const busy = useRef(false);
  // The field at fault turns red: `callsign` for a taken or invalid callsign, `both` for anything else.
  const [error, setError] = useState<{
    text: string;
    field: "callsign" | "both";
  } | null>(null);
  const close = () => router.back();

  const save = async () => {
    // Until the own row loads there is nothing to compare with: saving then would clear what was set.
    if (busy.current || !mine) return;
    setError(null);
    const typed = callsignValue.trim();
    const normalized = typed === "" ? "" : normalizeCallsign(typed);
    if (normalized === null)
      return setError({ text: CALLSIGN_RULE, field: "callsign" });
    // Only what changed is sent: sending a prefilled automatic callsign (HAWK 2) would make it a chosen one.
    const body: SetMissionIdentityBody = {};
    if (normalized !== mine.missionCallsign) body.callsign = normalized;
    const trimmedRank = rankValue.trim();
    if (trimmedRank !== mine.missionRank.trim()) body.rank = trimmedRank;
    const roleEntity = entityOfRole(roleValue);
    // A role this app doesn't know reads as Unspecified: only a pick changes it, so it's never cleared unasked.
    if (role !== null && roleEntity !== mine.missionRole)
      body.role = roleEntity;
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
        result.error.code === "callsign_taken"
          ? {
              text: callsignTaken(normalized || accountCallsign),
              field: "callsign",
            }
          : {
              text: sharingMessage(result.error, "missionIdentity"),
              field: "both",
            },
      );
      return;
    }
    router.back();
  };

  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = isLandscape(width, height);
  const scroll = useScrolled();
  const account = accountRank
    ? `${accountCallsign} · ${accountRank}`
    : accountCallsign;
  const sides = {
    paddingLeft: insets.left + PAGE_PORTRAIT_SIDE,
    paddingRight: insets.right + PAGE_PORTRAIT_SIDE,
  };
  // A modal on iOS starts below the status bar in portrait (as Team does); landscape and Android show it full screen.
  const top = Platform.OS === "android" || landscape ? insets.top : 0;

  return (
    <View
      testID="mission-identity-form"
      className="flex-1 overflow-hidden bg-surface-sunken"
    >
      <Backdrop width={width} height={height} />
      <PageTopBar
        testID="mission-identity-top"
        title="TEAM"
        onBack={close}
        close
        style={{ paddingTop: top + 12, ...sides }}
      />
      <PageTopDivider
        testID="mission-identity-top-divider"
        scrolled={scroll.scrolled}
      />
      <FormScroll
        testID="mission-identity-scroll"
        // A tap anywhere that isn't a control, or a drag, puts the keyboard away.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        onScroll={scroll.onScroll}
        scrollEventThrottle={scroll.scrollEventThrottle}
        contentContainerStyle={{
          paddingLeft: sides.paddingLeft - GROUP_INSET,
          paddingRight: sides.paddingRight - GROUP_INSET,
          paddingTop: 16,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <View
          className="w-full self-center"
          style={{ maxWidth: MAX_CONTENT_WIDTH }}
        >
          <View className="gap-1 px-4 pb-6">
            <Text
              accessibilityRole="header"
              className={`font-mono-bold text-text ${landscape ? "text-[28px] leading-[36px]" : "text-3xl leading-[40px]"}`}
            >
              Callsign, rank and role
            </Text>
            {mission?.name ? (
              <Text className="text-base text-text-muted">{mission.name}</Text>
            ) : null}
          </View>
          {known ? (
            <>
              {/* What the team will see, kept at the top so it shows the role and leader mark as they change below. */}
              <View className="px-4 pb-6">
                <View
                  testID="mission-identity-preview"
                  className="flex-row items-center gap-4 rounded-xl border border-border bg-surface-raised p-4"
                >
                  <RoleSymbolImage
                    sidc={teammateSidc(entityOfRole(roleValue), leaderValue)}
                    width={56}
                    height={46}
                  />
                  <View className="shrink gap-0.5">
                    <Text className="text-sm text-text-muted">
                      How your team sees you
                    </Text>
                    <Text
                      numberOfLines={1}
                      className="font-mono-bold text-base text-text"
                    >
                      {[
                        callsignValue.trim().toUpperCase() || accountCallsign,
                        roleText(entityOfRole(roleValue), leaderValue),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  </View>
                </View>
              </View>
              <MenuGroup title="Callsign and rank" icon="account-outline">
                <MenuSection label="Callsign">
                  <TextField
                    clearable
                    accessibilityLabel="Callsign"
                    placeholder={accountCallsign || "Callsign"}
                    value={callsignValue}
                    onChangeText={setCallsign}
                    autoCapitalize="characters"
                    maxLength={CALLSIGN_MAX}
                    returnKeyType="next"
                    invalid={
                      error?.field === "callsign" || error?.field === "both"
                    }
                  />
                </MenuSection>
                <MenuSection label="Rank">
                  <TextField
                    clearable
                    accessibilityLabel="Rank"
                    accessibilityHint="Optional"
                    placeholder={accountRank || "Rank"}
                    // Rank can stay empty: marked Optional until something is typed (then the × shows there).
                    trailing={
                      rankValue ? undefined : (
                        <Text
                          testID="rank-optional"
                          className="text-sm text-text-muted"
                        >
                          Optional
                        </Text>
                      )
                    }
                    value={rankValue}
                    onChangeText={setRank}
                    autoCapitalize="none"
                    maxLength={RANK_MAX}
                    returnKeyType="done"
                    invalid={error?.field === "both"}
                  />
                </MenuSection>
                <MenuSection>
                  <Text className="text-sm text-text-muted">
                    {`Set a different callsign and rank for ${mission?.name ?? "this mission"}. This will not affect your account callsign and rank. Leave empty to use ${account}.`}
                  </Text>
                </MenuSection>
              </MenuGroup>
              <MenuGroup title="Role" icon="account-star-outline">
                <MenuSection>
                  <MenuSelect<UnitType>
                    label="Role"
                    options={ROLE_OPTIONS}
                    value={roleValue}
                    onChange={setRole}
                  />
                </MenuSection>
                <MenuSection>
                  <MenuToggle
                    label="Leader"
                    value={leaderValue}
                    onValueChange={setLeader}
                  />
                </MenuSection>
              </MenuGroup>
              <View className="gap-3 px-4">
                {error ? (
                  <Text className="text-sm text-danger">{error.text}</Text>
                ) : null}
                <SheetButtons
                  submitLabel="Save"
                  busy={saving || !mine}
                  onSubmit={() => void save()}
                  onCancel={close}
                />
              </View>
            </>
          ) : (
            <LoadingSpinner
              testID="mission-identity-loading"
              label="Loading your callsign, rank and role"
            />
          )}
        </View>
      </FormScroll>
    </View>
  );
}
