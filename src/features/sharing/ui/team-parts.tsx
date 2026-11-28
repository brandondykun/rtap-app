import { Children, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { initials } from '@/features/missions/format';

/** A Team section: its label (mono capitals, with a count when it has one) over its content. */
export function TeamSection({ testID, label, count, children }: { testID?: string; label: string; count?: number; children: ReactNode }) {
  return (
    <View testID={testID} className="gap-3">
      <Text className="font-mono-bold text-[11px] uppercase tracking-[3px] text-text-muted">{count === undefined ? label : `${label} · ${count}`}</Text>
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

/** A small tag beside a name: OWNER in amber, YOU in grey. */
export function TeamTag({ text, tone }: { text: string; tone: 'accent' | 'muted' }) {
  return (
    <View className={`rounded-md px-2 py-1 ${tone === 'accent' ? 'bg-accent-tag' : 'bg-surface-raised'}`}>
      <Text className={`font-mono-bold text-[11px] tracking-[2px] ${tone === 'accent' ? 'text-accent' : 'text-text-muted'}`}>{text}</Text>
    </View>
  );
}

/** A person on a Team card: their initials, their callsign (or public ID), rank and name under it, tags, and what can be done on the right. */
export function PersonRow({ name, detail, note, tags, children }: { name: string; detail?: string; note?: string; tags?: ReactNode; children?: ReactNode }) {
  return (
    <View className="min-h-[60px] flex-row items-center gap-3 px-3 py-3">
      <View className="h-9 w-9 items-center justify-center rounded-[10px] bg-surface-raised">
        <Text className="font-mono-bold text-[13px] text-text">{initials(name)}</Text>
      </View>
      <View className="flex-1 gap-0.5">
        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
          <Text numberOfLines={1} className="shrink font-mono-bold text-base uppercase tracking-[2px] text-text">
            {name}
          </Text>
          {tags}
        </View>
        {detail ? (
          <Text testID="person-detail" numberOfLines={1} className="text-sm text-text-muted">
            {detail}
          </Text>
        ) : null}
        {note ? (
          <Text testID="person-note" className="text-sm text-text-muted">
            {note}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}
