/** Settings > Location > Team: sharing is no longer one switch for every mission. */
export const LIVE_SETTINGS_LINE = 'Location sharing is set for each mission, on its Team screen.';

/** A member's notice when the mission's owner stopped everyone's location sharing (their switch there turned off). */
export const OWNER_STOP_NOTICE = 'The mission owner stopped location sharing for everyone.';
export const OWNER_STOP_DETAIL = "To share yours again, turn on Your location on this mission's Team screen.";

/** Android's notification while this device shares its location from the background (the foreground service's). */
export const BACKGROUND_NOTIFICATION_TITLE = 'Sharing your location';
export const backgroundNotificationBody = (missionName: string) => `With ${missionName}. Turn it off on the mission's Team screen.`;

/** Team's row for this device's location sharing in the mission: its label, and what it does now. */
export const YOUR_LOCATION = 'Your location';
export const YOUR_LOCATION_STATUS = {
  background: 'Shared, also in the background',
  mapOpen: 'Shared while the map is open. Allow Always in Settings to share in the background.',
  off: 'Not shared',
  noLocation: 'Not shared. Allow location for RTAP in Settings to share it.',
} as const;
export const OPEN_SETTINGS = 'Open Settings';

/** Asked once, over the map, before the system asks for Always (Android 11 and later: before its Settings page opens). */
export const BACKGROUND_EXPLAIN = {
  title: 'Share in the background',
  message: 'Keep sharing your location when RTAP is in the background, so your team can still see you with your device in your pocket.',
  confirm: 'Continue',
  cancel: 'Not now',
} as const;
