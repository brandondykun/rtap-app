import { View } from 'react-native';

import { MenuHeader } from '@/components/menu/MenuHeader';
import { MapSettings, YouSettings } from '@/features/settings/SettingsGroups';
import { useMenu } from '@/stores/menu';

import { defineMenu, type MenuComponentProps } from '../define-menu';

export function SettingsMenu(_props: MenuComponentProps<'settings'>) {
  const close = useMenu((s) => s.closeMenu);
  return (
    // A little room between the pinned header and the first row.
    <View className="pt-3">
      <MenuHeader title="Settings" leading={{ label: 'Close', icon: 'close', iconOnly: true, onPress: close }} />
      <YouSettings />
      <MapSettings />
    </View>
  );
}

export const settingsMenu = defineMenu({
  id: 'settings',
  family: 'app',
  title: 'Settings',
  icon: 'cog-outline',
  component: SettingsMenu,
});
