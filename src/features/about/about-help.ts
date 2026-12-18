import type { OverlayHelp } from '@/features/overlays/overlays-help';

/** The map screen itself, for the About page: the crosshair, the readouts, the map buttons and the menus. */
export const MAP_HELP: readonly OverlayHelp[] = [
  {
    title: 'CTR, the crosshair',
    help: 'The crosshair always marks the middle of the map. The CTR row under the map shows the grid beneath it, with its distance and bearing from you (from the OP in OP mode). Move the map to put the crosshair on a spot, then press CTR in any tool to use that spot.',
  },
  {
    title: 'ME, your position',
    help: 'The ME row shows your grid, your altitude and how accurate your GPS fix is (±). Tap it to center the map on you. If location is off, or your manual position is not set yet, the row says so: tap it to set your position.',
  },
  {
    title: 'Map buttons',
    help: 'Once you turn the map, a compass appears: tap it to turn the map back to north up. The + and − buttons zoom (Show zoom buttons in Settings), and pinching zooms either way.',
  },
  {
    title: 'Menus',
    help: 'Menus open as a sheet at the bottom (a drawer on the left in landscape), and the map stays usable behind them. Drag the sheet up or down to resize it. Tap the bar along its top edge (its right edge in landscape) to hide it, and the tab left behind to bring it back.',
  },
];

/** Adding, viewing and editing units, points, lines and polygons, for the About page. */
export const ITEMS_HELP: readonly OverlayHelp[] = [
  {
    title: 'Adding an item',
    help: 'Tap UNIT, POINT, LINE or POLYGON, then tap the map or press CTR to place it. Fill in its details and tap Save.',
  },
  {
    title: 'Drawing lines and polygons',
    help: 'Add one point at a time, by tapping the map or pressing CTR. Undo takes back the last change. To move a point, tap it, then tap the map or press Move to CTR, and Done. A polygon can also be a circle: set its center, then its edge, or type the radius.',
  },
  {
    title: 'Viewing an item',
    help: 'Tap an item on the map to open its card. A unit or point shows its grid with its distance (DIST), direction (DIR) and altitude (ALT) from you. A polygon shows its distance to the center, its perimeter (or radius) and its area. A line or polygon lists its points under Points: tap one to center the map on it.',
  },
  {
    title: 'Card buttons',
    help: 'Center moves the map to the item (Fit shows a whole line or polygon). Hide hides it on your map until you tap Show. Lengths shows the length of each side of a line or polygon on the map. Delete removes it: tap it twice to confirm.',
  },
  {
    title: 'Editing',
    help: 'Tap Edit, make your changes, then Save (or Cancel). To move a unit or point, type its grid, press Center to use the crosshair, or tap Map and then the map. Tap the notes to change them without opening Edit.',
  },
  {
    title: 'Range rings',
    help: 'Artillery and mortar units can have a threat range, and air defense units a horizontal and vertical range. Enter the range when adding or editing the unit; Ring on its card shows or hides the circle on the map.',
  },
];

/** Callsign, rank and role, and the per-mission ones, for the About page. */
export const IDENTITY_HELP: readonly OverlayHelp[] = [
  { title: 'Your defaults', help: 'Your account callsign and rank are used in every mission, and in invites and requests to join.' },
  {
    title: 'Per mission',
    help: "A mission can have its own: tap Edit beside your callsign under You on its Team screen. Only that mission's team sees them, and your role sets the symbol they see you as. Leave callsign and rank empty to use your defaults.",
  },
  {
    title: 'Unique in a mission',
    help: 'No two members of a mission share a callsign. If yours is taken when you join, you get a number (HAWK 2) and a notice saying so. Change it any time.',
  },
  { title: 'In Activity', help: 'Activity shows each person by the callsign they had in that mission at the time, and notes when it changes.' },
];

/** Missions, for the About page. */
export const MISSIONS_HELP: readonly OverlayHelp[] = [
  {
    title: 'What a mission is',
    help: 'A mission is one map with its own units, points, lines, polygons and overlays. Your settings are shared by all your missions.',
  },
  {
    title: 'Switching and managing',
    help: 'Open Menu and tap Back to missions to see them all. Tap one to open it, or New to start one. Search by name, or sort by Recent, Name or Most items. Swipe a mission left to Edit its name or Delete it.',
  },
];

/** Team locations, for the About page: who sees you, the markers, background sharing and how to stop it. */
export const LOCATIONS_HELP: readonly OverlayHelp[] = [
  {
    title: 'Who sees you',
    help: 'Only the members of a shared mission, and only while that mission is running. Your location is set for each mission: turn Your location on or off on its Team screen. It is on by default.',
  },
  {
    title: 'The markers',
    help: 'Each teammate shows as the symbol for their role, with the leader mark if they lead. The cone shows the direction they face, or the direction they are moving when they share from the background (no cone when they are still); the Team menu says which. A marker with no update for over a minute is dimmed, shows its age and has no cone.',
  },
  {
    title: 'Sharing in the background',
    help: 'With Your location on and Always allowed for RTAP, your location keeps sharing after you lock the device or open another app. It starts while the mission map is open. Android shows a notification while it shares (also while the mission map is open), and iOS shows its location indicator.',
  },
  {
    title: 'Stopping it',
    help: 'Turn off Your location on the Team screen, leave the mission, open another mission or sign out. Swiping RTAP away stops it too. If you only allow location while using the app, your team sees you while the map is open.',
  },
  {
    title: "The owner's stop",
    help: "While the mission is sharing, the owner can tap Stop everyone's location sharing on the Team screen. It turns everyone's Your location off. Members see a notice, and can turn theirs back on.",
  },
];
