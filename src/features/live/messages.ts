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
  /** On, while the mission isn't running: nothing goes out until it does. */
  notStarted: 'Turned on · shared once sharing starts',
  ended: 'Turned on · paused while sharing is ended',
  stopped: 'Turned on · paused while sharing is stopped',
} as const;
export const OPEN_SETTINGS = 'Open Settings';

/** Asked once, over the map, before the system asks for Always (Android 11 and later: its Location permission page). */
export const BACKGROUND_EXPLAIN = {
  title: 'Share in the background',
  message: "RTAP keeps sharing your location with your team when the app isn't in use, so they can still see you when your screen is locked.",
  confirm: 'Continue',
  cancel: 'Not now',
} as const;

/** The sheet's second point: the choice to make on the system's screen, in its own words. */
export function backgroundExplainStep(os: string): string {
  return os === 'android' ? 'On the next screen, choose Allow all the time.' : 'Next, choose Change to Always Allow. If Settings opens instead, tap Location, then Always.';
}

/** The map's Team menu: who is on the mission and where they show. */
export const TEAM_MENU = {
  notRunning: 'Locations show while the mission is running.',
  noMatch: (q: string) => `No members match "${q}".`,
  manage: 'Manage team',
  searchPlaceholder: 'Search members',
  /** The green lead of an active status; the rest follows it, muted (the menu draws "Active" apart). */
  active: 'Active',
  mapOpenDetail: 'map open',
  backgroundDetail: 'in the background',
  sharingDetail: 'sharing your location',
  /** A row's status, a fuller wording of the map's marker states: their app is open, or sharing from the background. */
  mapOpen: 'Active · map open',
  background: 'Active · in the background',
  /** No position: no marker on the map. */
  notSharing: 'Not sharing their location',
  /**
   * Dimmed on the map: no update for over a minute. `ageMs` is over a minute; the past tense says where that last
   * update came from then, e.g. "Last seen 1 hr 20 min ago · had the map open".
   */
  lastSeen: (ageMs: number, background: boolean) => {
    const min = Math.floor(ageMs / 60_000);
    const hr = Math.floor(min / 60);
    const rest = min % 60;
    const age = min < 60 ? `${min} min` : `${hr} hr${rest ? ` ${rest} min` : ''}`;
    return `Last seen ${age} ago · ${background ? 'was in the background' : 'had the map open'}`;
  },
  /** The You row while your position goes out, and while it doesn't. */
  sharing: 'Active · sharing your location',
  youNotSharing: 'Not sharing your location',
  /** Your own row's screen-reader name: your callsign, marked as you (the card shows a YOU pill). */
  you: (name: string) => `${name} (you)`,
  youPill: 'You',
  /** Team's You card, after a rank with no role. */
  noRole: 'No role',
  /** Team's You card with neither rank nor role: opens Edit. */
  addRankAndRole: 'Add rank and role',
  /** Join requests waiting on this mission, read after Manage team (in the Team menu and the main menu). */
  requestsWaiting: (n: number) => `${n} ${n === 1 ? 'request' : 'requests'} waiting`,
} as const;
