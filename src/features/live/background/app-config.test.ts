import app from '../../../../app.json';

const locationPlugin = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-location') as [string, Record<string, unknown>];

it('Android holds RECEIVE_BOOT_COMPLETED: expo-task-manager persists its jobs, and Android refuses them without it', () => {
  expect(app.expo.android.permissions).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
});

it('the iOS Always purpose string says the screen is locked, not a pocket', () => {
  expect(locationPlugin[1].locationAlwaysAndWhenInUsePermission).toBe(
    "RTAP shares your location with your mission's team even when the app isn't in use, so they can still see you when your screen is locked.",
  );
});
