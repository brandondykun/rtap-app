import { Fragment } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

export type Link = { icon: IconName; title: string; subtitle: string; onPress: () => void };

/** Rows in one bordered group, split by hairlines: an amber icon in a tile, a title over a muted line, a chevron. */
export function LinkGroup({ links }: { links: readonly Link[] }) {
  const { colors } = useTheme();
  return (
    <View testID="menu-links" className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
      {links.map((link, i) => (
        <Fragment key={link.title}>
          {i > 0 ? <View className="h-px bg-border" /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={link.title} accessibilityHint={link.subtitle} onPress={link.onPress} className="flex-row items-center gap-4 p-4 active:opacity-60">
            <View className="h-12 w-12 items-center justify-center rounded-xl border border-border bg-surface-raised">
              <Icon name={link.icon} size={22} color={colors.accent} />
            </View>
            <View className="flex-1">
              <Text className="text-lg font-bold text-text">{link.title}</Text>
              <Text numberOfLines={1} className="text-sm text-text-muted">
                {link.subtitle}
              </Text>
            </View>
            <Icon name="chevron-right" size={20} color={colors['text-muted']} />
          </Pressable>
        </Fragment>
      ))}
    </View>
  );
}
