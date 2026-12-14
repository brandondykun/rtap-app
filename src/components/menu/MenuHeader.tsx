import { useContext, useLayoutEffect } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { PanelHeaderSlot } from './panel-header-slot';

export type MenuHeaderAction = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  icon?: IconName;
  /** An outlined icon button (no text, `label` is its screen-reader name) instead of the amber primary. */
  iconOnly?: boolean;
  /** With `iconOnly`: an "on" state (amber icon on an amber-subtle fill), e.g. while search is open. */
  active?: boolean;
  /** With `iconOnly`: an amber count at its top right (join requests waiting on Manage team), read after `label`. */
  count?: { value: number; label: string; testID: string };
};

/** One height for every header button (icon-only or with text, bordered or filled), so they line up exactly. */
const BUTTON_HEIGHT = 'h-8';

/** A state shown where a trailing button would go: an outlined icon, not a button (read out as `label`). */
export type MenuHeaderStatus = { icon: IconName; label: string; tone: 'success' | 'accent' | 'danger' | 'muted' };

const STATUS_TONES = {
  success: { box: 'border-success bg-success-subtle', icon: 'success' },
  accent: { box: 'border-accent bg-accent-selected', icon: 'accent' },
  danger: { box: 'border-danger bg-danger-subtle', icon: 'danger' },
  muted: { box: 'border-border bg-surface-raised', icon: 'text-muted' },
} as const;

export type MenuHeaderProps = {
  title: string;
  leading?: MenuHeaderAction;
  trailing?: MenuHeaderAction;
  /** A second icon-only button, left of an icon-only `trailing` (Team's search beside Manage team). */
  secondary?: MenuHeaderAction;
  /** Amber text in the trailing place, not a button (the app's name on the main menu). */
  badge?: string;
  /** A state in the trailing place, when there is no trailing action (Activity's sync state). */
  status?: MenuHeaderStatus;
};

/**
 * Leading outlined action (Cancel / Close / Back), centered uppercase title, trailing amber primary button (or an
 * outlined icon button for a non-primary tool, like Layers' search). Inside a
 * Panel it is drawn pinned above the scrolling content, so Close and the primary action never scroll away.
 */
export function MenuHeader(props: MenuHeaderProps) {
  const slot = useContext(PanelHeaderSlot);
  // Every render hands the Panel the current row (its handlers close over the menu's latest state).
  useLayoutEffect(() => {
    slot?.(props);
  });
  // A layout cleanup: it runs before the next menu's header hands over its row, so it never clears that one.
  useLayoutEffect(() => () => slot?.(null), [slot]);
  return slot ? null : <MenuHeaderRow {...props} />;
}

/** The header row itself (in a portrait Panel it is also the sheet's drag area). */
export function MenuHeaderRow({ title, leading, trailing, secondary, badge, status }: MenuHeaderProps) {
  const { colors } = useTheme();
  return (
    <View className="flex-row items-center px-4 py-2">
      <View className="min-w-20 items-start">
        {leading?.iconOnly && leading.icon ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={leading.label}
            accessibilityState={{ disabled: !!leading.disabled }}
            disabled={leading.disabled}
            onPress={leading.onPress}
            hitSlop={8}
            className={`active:opacity-60 ${BUTTON_HEIGHT} items-center justify-center rounded-xl border border-border bg-surface-raised px-3 ${leading.disabled ? 'opacity-40' : ''}`}>
            <Icon name={leading.icon} size={20} color={colors.text} />
          </Pressable>
        ) : leading ? (
          <Pressable
            accessibilityRole="button"
            onPress={leading.onPress}
            hitSlop={8}
            className={`${BUTTON_HEIGHT} flex-row items-center rounded-xl border border-border bg-surface-raised active:opacity-60 ${leading.icon ? 'pl-2 pr-4' : 'px-4'}`}>
            {leading.icon ? <Icon name={leading.icon} size={18} color={colors.text} /> : null}
            <Text className="font-semibold text-text">{leading.label}</Text>
          </Pressable>
        ) : null}
      </View>
      <Text accessibilityRole="header" numberOfLines={1} className="flex-1 text-center text-base font-bold uppercase tracking-widest text-text">
        {title}
      </Text>
      <View className="min-w-20 flex-row items-center justify-end gap-3">
        {secondary?.icon ? <IconOnlyButton action={secondary} /> : null}
        {trailing?.iconOnly && trailing.icon ? (
          <IconOnlyButton action={trailing} />
        ) : trailing ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={trailing.label}
            accessibilityState={{ disabled: !!trailing.disabled }}
            disabled={trailing.disabled}
            onPress={trailing.onPress}
            className={`active:opacity-60 ${BUTTON_HEIGHT} flex-row items-center gap-1 rounded-xl bg-accent px-4 ${trailing.disabled ? 'opacity-40' : ''}`}>
            {trailing.icon ? <Icon name={trailing.icon} size={18} color={colors['on-accent']} /> : null}
            <Text className="font-bold text-on-accent">{trailing.label}</Text>
          </Pressable>
        ) : status ? (
          <View
            testID="menu-header-status"
            accessible
            accessibilityLabel={status.label}
            className={`${BUTTON_HEIGHT} items-center justify-center rounded-xl border px-3 ${STATUS_TONES[status.tone].box}`}>
            <Icon name={status.icon} size={20} color={colors[STATUS_TONES[status.tone].icon]} />
          </View>
        ) : badge ? (
          <Text className="text-base font-bold uppercase tracking-widest text-accent">{badge}</Text>
        ) : null}
      </View>
    </View>
  );
}

/** An outlined icon button (`label` is its screen-reader name); `active` shows it on (amber icon on an amber fill). */
function IconOnlyButton({ action }: { action: MenuHeaderAction }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.count ? `${action.label}, ${action.count.label}` : action.label}
      accessibilityState={{ disabled: !!action.disabled, selected: !!action.active }}
      disabled={action.disabled}
      onPress={action.onPress}
      hitSlop={8}
      className={`active:opacity-60 ${BUTTON_HEIGHT} items-center justify-center rounded-xl border px-3 ${action.active ? 'border-accent bg-accent-selected' : 'border-border bg-surface-raised'} ${action.disabled ? 'opacity-40' : ''}`}>
      {action.icon ? <Icon name={action.icon} size={20} color={action.active ? colors.accent : colors.text} /> : null}
      {action.count ? (
        <View testID={action.count.testID} className="absolute -right-2 -top-2 h-5 min-w-5 items-center justify-center rounded-full border border-surface bg-accent px-1">
          <Text className="text-xs font-bold text-on-accent">{action.count.value}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}
