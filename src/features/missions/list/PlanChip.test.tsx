import { fireEvent, screen } from '@testing-library/react-native';

import type { components } from '@/lib/api/schema';
import { renderWithProviders } from '@/test-utils/render';

import { PlanChip } from './account-parts';

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

type User = components['schemas']['User'];
const user = (over: Partial<User> = {}): User =>
  ({ id: 'u', email: 'a@b.test', email_confirmed: true, public_id: 'PUB', date_joined: '2026-01-01T00:00:00Z', subscription: null, subscription_ended_at: null, op_passes: [], live_locations: false, ...over }) as User;
const pass = (id: string) => ({ id, plan: 'squad' as const, source: 'test_store' as const, created_at: '2026-11-30T00:00:00Z', seats: 9, mission: null, expires_at: null });

it('free: FREE, and opens Plans', async () => {
  await renderWithProviders(<PlanChip user={user()} />);
  expect(screen.getByText('Free')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Plan: free. Opens Plans' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/plans');
});

it('a plan: its tier and players, and any passes not used yet', async () => {
  const sub = { plan: 'squad' as const, source: 'test_store' as const, expires_at: '2099-01-01T00:00:00Z', seats: 9, period: 'monthly' as const };
  await renderWithProviders(<PlanChip user={user({ subscription: sub, op_passes: [pass('a'), pass('b')] })} />);
  expect(screen.getByText('Squad · 9')).toBeTruthy();
  expect(screen.getByText('2 passes')).toBeTruthy();
  expect(screen.getByLabelText('Plan: Squad, 9 members, 2 passes not used yet. Opens Plans')).toBeTruthy();
});

it('free with a pass not used yet: says so', async () => {
  await renderWithProviders(<PlanChip user={user({ op_passes: [pass('a')] })} />);
  expect(screen.getByText('Free')).toBeTruthy();
  expect(screen.getByText('1 pass')).toBeTruthy();
  expect(screen.getByLabelText('Plan: free, 1 pass not used yet. Opens Plans')).toBeTruthy();
});
