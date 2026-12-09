/** Settings > Location > Team: sharing is no longer one switch for every mission. */
export const LIVE_SETTINGS_LINE = 'Location sharing is set for each mission, on its Team screen.';

/** A member's notice when the mission's owner stopped everyone's location sharing (their switch there turned off). */
export const OWNER_STOP_NOTICE = 'The mission owner stopped location sharing for everyone.';
export const OWNER_STOP_DETAIL = "To share yours again, turn on Your location on this mission's Team screen.";

/** Android's notification while this device shares its location from the background (the foreground service's). */
export const BACKGROUND_NOTIFICATION_TITLE = 'Sharing your location';
export const backgroundNotificationBody = (missionName: string) => `With ${missionName}. Open RTAP to stop.`;
