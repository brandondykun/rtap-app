import { act, screen } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { renderWithProviders } from '@/test-utils/render';

import { Avatar } from './account-parts';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

type User = components['schemas']['User'];
const user = (over: Partial<User> = {}): User =>
  ({ id: 'u', email: 'a@b.test', email_confirmed: true, public_id: 'PUB', date_joined: '2026-01-01T00:00:00Z', subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, ...over }) as User;
const passInUse = (expires: number) => ({
  id: 'p', plan: 'platoon' as const, source: 'dev' as const, created_at: '2026-11-30T00:00:00Z', seats: 30, mission: 'm', expires_at: new Date(expires).toISOString(),
});

afterEach(() => jest.useRealTimers());

it('a pass in use: the ticket badge, which drops off by itself once the pass runs out', async () => {
  jest.useFakeTimers();
  await renderWithProviders(<Avatar text="TA" user={user({ op_passes: [passInUse(Date.now() + 5_000)] })} size="portrait" />);
  expect(screen.getByTestId('account-badge-op_pass')).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime(20_000);
  });
  expect(screen.queryByTestId('account-badge-op_pass')).toBeNull();
});

it("tells a screen reader the plan: no plan, or the subscription's name (m31 checks only the badge on iOS)", async () => {
  const first = await renderWithProviders(<Avatar text="TA" user={user()} size="portrait" />);
  expect(screen.getByLabelText('No plan')).toBeTruthy();
  expect(screen.queryByTestId('account-badge-subscription')).toBeNull();
  first.unmount();
  const squad = { plan: 'squad', source: 'dev', started_at: '2026-01-01T00:00:00Z', expires_at: null };
  await renderWithProviders(<Avatar text="TA" user={user({ subscription: squad } as unknown as Partial<User>)} size="portrait" />);
  expect(screen.getByLabelText('Squad subscription')).toBeTruthy();
  expect(screen.getByTestId('account-badge-subscription')).toBeTruthy();
});
