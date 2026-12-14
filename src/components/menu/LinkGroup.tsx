import { Fragment } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * `tone: 'danger'`: a row that removes something (Delete, Leave), its icon and title red. `count`: an amber number before
 * the chevron (join requests waiting on Manage team), read after the title.
 */
export type Link = {
  icon: IconName;
  title: string;
  subtitle: string;
  onPress: () => void;
  tone?: 'danger';
  count?: { value: number; label: string; testID: string };
};

/**
 * Rows in one bordered group, split by hairlines: an amber icon in a tile, a title over a muted line, a chevron.
 * `compact`: shorter rows (a sheet with more under them, like a mission's ⋯ sheet).
 */
export function LinkGroup({ links, compact = false }: { links: readonly Link[]; compact?: boolean }) {
  const { colors } = useTheme();
  return (
    <View testID="menu-links" className="overflow-hidden rounded-2xl border border-border bg-surface-sunken">
      {links.map((link, i) => (
        <Fragment key={link.title}>
          {i > 0 ? <View className="h-px bg-border" /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={link.count ? `${link.title}, ${link.count.label}` : link.title}
            accessibilityHint={link.subtitle}
            onPress={link.onPress}
            className={`flex-row items-center active:opacity-60 ${compact ? 'gap-4 px-4 py-3.5' : 'gap-4 p-4'}`}>
            <View className={`items-center justify-center rounded-xl border border-border bg-surface-raised ${compact ? 'h-11 w-11' : 'h-12 w-12'}`}>
              <Icon name={link.icon} size={compact ? 20 : 22} color={link.tone === 'danger' ? colors.danger : colors.accent} />
            </View>
            <View className="flex-1">
              <Text className={`font-bold ${compact ? 'text-base' : 'text-lg'} ${link.tone === 'danger' ? 'text-danger' : 'text-text'}`}>{link.title}</Text>
              <Text numberOfLines={1} className="text-sm text-text-muted">
                {link.subtitle}
              </Text>
            </View>
            {link.count ? (
              <View testID={link.count.testID} className="h-6 min-w-6 items-center justify-center rounded-full bg-accent px-1.5">
                <Text className="text-sm font-bold text-on-accent">{link.count.value}</Text>
              </View>
            ) : null}
            <Icon name="chevron-right" size={20} color={colors['text-muted']} />
          </Pressable>
        </Fragment>
      ))}
    </View>
  );
}
