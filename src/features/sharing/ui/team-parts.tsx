import { Children, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { CountCircle } from '@/components/ui/CountCircle';
import { Icon, type IconName } from '@/components/ui/Icon';
import { initials } from '@/features/missions/format';
import { useTheme } from '@/theme/ThemeProvider';

/** A Team section: its label (mono capitals, with a count when it has one), an action at its right, over its content. */
export function TeamSection({
  testID,
  label,
  count,
  waiting,
  right,
  children,
}: {
  testID?: string;
  label: string;
  count?: number;
  /** Instead of `count`: the amber circle Manage team shows (join requests waiting), and what it's read as. */
  waiting?: { value: number; label: string };
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View testID={testID} className="gap-3">
      <View className="min-h-5 flex-row items-center justify-between gap-3">
        {waiting ? (
          <View accessible accessibilityLabel={`${label}, ${waiting.label}`} className="flex-row items-center gap-2">
            <Text className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">{label}</Text>
            <CountCircle value={waiting.value} testID={testID ? `${testID}-count` : undefined} />
          </View>
        ) : (
          <Text className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">{count === undefined ? label : `${label} · ${count}`}</Text>
        )}
        {right}
      </View>
      {children}
    </View>
  );
}

/** Rows on one card, a hairline between each. */
export function TeamCard({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View className="overflow-hidden rounded-2xl border border-border-subtle bg-surface">
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 ? <View className="h-px bg-border-subtle" /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

/** A small tag beside a name or the run tag: OWNER in amber. The same box as the run tag, so they line up in a row. */
export function TeamTag({ text, tone }: { text: string; tone: 'accent' | 'muted' }) {
  return (
    <View className={`rounded-md border border-transparent px-2 py-0.5 ${tone === 'accent' ? 'bg-accent-tag' : 'bg-surface-raised'}`}>
      <Text className={`font-mono-bold text-[11px] uppercase tracking-[1.5px] ${tone === 'accent' ? 'text-accent' : 'text-text-muted'}`}>{text}</Text>
    </View>
  );
}

/**
 * A person on a Team card: their role symbol (`lead`) or initials, their callsign (or public ID), rank and name under
 * it, tags, and what can be done on the right. `muted`: someone not in yet (a pending invite).
 */
export function PersonRow({ name, detail, tags, lead, muted = false, children }: { name: string; detail?: string; tags?: ReactNode; lead?: ReactNode; muted?: boolean; children?: ReactNode }) {
  return (
    <View className="min-h-[60px] flex-row items-center gap-3 px-4 py-3">
      {lead ?? (
        <View className={`h-9 w-9 items-center justify-center rounded-[10px] bg-surface-raised ${muted ? 'opacity-60' : ''}`}>
          <Text className="font-mono-bold text-[13px] text-text">{initials(name)}</Text>
        </View>
      )}
      <View className="flex-1 gap-0.5">
        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
          <Text numberOfLines={1} className={`shrink font-mono-bold text-base uppercase tracking-[1.5px] ${muted ? 'text-text-muted' : 'text-text'}`}>
            {name}
          </Text>
          {tags}
        </View>
        {detail ? (
          <Text testID="person-detail" numberOfLines={1} className="text-sm text-text-muted">
            {detail}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const CARD_TONE = {
  plain: { box: 'border-border-subtle bg-surface', icon: 'text-muted' },
  accent: { box: 'border-accent bg-accent-wash', icon: 'accent' },
  danger: { box: 'border-danger-card-border bg-danger-card', icon: 'danger' },
} as const;

/**
 * Team's status and problem cards: plain (a line and Start, an Op Pass), amber (a limit: no seats left) or red (to fix:
 * the plan ran out, too many members, couldn't load). With `text`, an icon and the line lead; `children` follow under it.
 */
export function StatusCard({
  tone = 'plain',
  icon,
  text,
  testID,
  children,
}: {
  tone?: keyof typeof CARD_TONE;
  icon?: IconName;
  text?: string;
  testID?: string;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const look = CARD_TONE[tone];
  return (
    <View className={`gap-3 rounded-2xl border p-4 ${look.box}`}>
      {text !== undefined ? (
        <View className="flex-row items-start gap-3">
          {icon ? <Icon name={icon} size={20} color={colors[look.icon]} /> : null}
          <Text testID={testID} className="flex-1 text-sm text-text-body">
            {text}
          </Text>
        </View>
      ) : null}
      {children}
    </View>
  );
}
