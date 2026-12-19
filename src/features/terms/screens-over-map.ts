/** The mission map's route in the root stack (src/app/missions/[missionId].tsx). */
const MAP_ROUTE = 'missions/[missionId]';
/** expo-router nests the root layout's stack under this route in the container's state. */
const ROOT_SLOT = '__root';

type NavState = { routes: readonly { name: string; state?: unknown }[] };

/**
 * How many screens the Terms gate closes as it opens: everything over the top open map, so after Agree the person is
 * back on it and its live locations reconnect; with no map open, everything over the missions.
 */
export function screensOverMap(state: NavState | undefined): number {
  let stack = state;
  while (stack && stack.routes.length === 1 && stack.routes[0].name === ROOT_SLOT && stack.routes[0].state) {
    stack = stack.routes[0].state as NavState;
  }
  const routes = stack?.routes ?? [];
  if (routes.length === 0) return 0;
  const mapAt = routes.map((route) => route.name).lastIndexOf(MAP_ROUTE);
  return routes.length - 1 - Math.max(mapAt, 0);
}
