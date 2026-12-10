import { ShapeSource, SymbolLayer } from '@rnmapbox/maps';
import { useEffect, useMemo, useState } from 'react';

import { memberName, observeMissionAccess, type MissionAccess } from '@/features/sharing/roles';
import { useRememberedObservable } from '@/hooks/use-observable';
import { useCommandContext } from '@/lib/db/command-context-provider';
import { useAccount } from '@/stores/account';
import { useSettings } from '@/stores/settings';
import { useTeammates } from '@/stores/teammates';
import { useTheme } from '@/theme/ThemeProvider';

import { POINT_LABEL_MIN_ZOOM } from './PointsLayer';
import { makeTeammateHeadingStyle, makeTeammateIconStyle, makeTeammateLabelStyle } from './styles';
import { teammateFeatures } from './teammate-features';
import { useLabelTextSize } from './use-label-text-size';
import { useSymbolScale } from './use-symbol-scale';

/** How often the ages are worked out again. */
export const AGE_TICK_MS = 10_000;

const NO_ACCESS: MissionAccess = { role: 'local', canInvite: false, members: [], joinedAt: null };
const NO_TEAMMATES = {};

/** Teammates' live positions in this mission, named as Team names them. Not touchable. */
export function TeammatesLayer({ missionId }: { missionId: string }) {
  const ctx = useCommandContext();
  const { colors } = useTheme();
  const myPublicId = useAccount((s) => s.user?.public_id ?? null);
  const access = useRememberedObservable(ctx.db, `mission-access:${missionId}:${myPublicId ?? ''}`, () => observeMissionAccess(ctx.db, missionId, myPublicId), NO_ACCESS, [
    ctx,
    missionId,
    myPublicId,
  ]);
  const names = useMemo(() => new Map(access.members.map((m) => [m.publicId, memberName(m)])), [access.members]);
  // Positions of another mission (the store is cleared by the socket's snapshot) are never drawn.
  const byPublicId = useTeammates((s) => (s.missionId === missionId ? s.byPublicId : NO_TEAMMATES));
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), AGE_TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // A position arriving between ticks is drawn at once; it can't be from the future, so its age is just 0 until the tick.
  const shape = useMemo(() => teammateFeatures(byPublicId, names, now), [byPublicId, names, now]);

  const labelSize = useLabelTextSize();
  const symbolScale = useSymbolScale();
  const showLabels = useSettings((s) => s.showMapLabels);
  const iconStyle = useMemo(() => makeTeammateIconStyle(symbolScale), [symbolScale]);
  const headingStyle = useMemo(() => makeTeammateHeadingStyle(symbolScale), [symbolScale]);
  const labelStyle = useMemo(
    () => ({ ...makeTeammateLabelStyle(colors, labelSize, symbolScale), visibility: showLabels ? 'visible' : 'none' }) as const,
    [colors, labelSize, symbolScale, showLabels],
  );
  return (
    <ShapeSource id="teammates" shape={shape}>
      {/* The cone turns with the heading, under the disc. A dimmed teammate has none: their heading is old news, and it
          would show through the see-through disc. */}
      <SymbolLayer id="teammates-headings" style={headingStyle} filter={['all', ['get', 'hasHeading'], ['!', ['get', 'stale']]]} />
      <SymbolLayer id="teammates-icons" style={iconStyle} />
      {/* Callsigns hide when zoomed out, like point labels; the discs always show. */}
      <SymbolLayer id="teammates-labels" style={labelStyle} minZoomLevel={POINT_LABEL_MIN_ZOOM} />
    </ShapeSource>
  );
}
