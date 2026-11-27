import { useCloseMenuOnceShown } from '@/features/menus/use-close-menu-once-shown';
import { SettingsScreen } from '@/features/settings/SettingsScreen';

export default function SettingsRoute() {
  useCloseMenuOnceShown();
  return <SettingsScreen />;
}
