import { Redirect } from 'expo-router';

/**
 * Development builds only: the Team menu preview (Missions → Developer menu → Team preview). In a release build
 * (preview or production) `__DEV__` is false, so the route just goes home. The require sits inside `if (__DEV__)` so
 * the bundler folds the branch away and leaves the preview's code out of a release bundle (an early return before it
 * would not: the bundler gathers requires before dead code is dropped).
 */
export default function DevTeamRoute() {
  if (__DEV__) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { TeamPreview } = require('@/features/dev/TeamPreview') as typeof import('@/features/dev/TeamPreview');
    return <TeamPreview />;
  }
  return <Redirect href="/" />;
}
