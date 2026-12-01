import { createMission } from '@/features/missions/commands';
import { makeTestContext } from '@/lib/db/test-database';
import { usePhoneAccounts } from '@/stores/phone-accounts';

import { combineMessage, missionsJoiningAccount } from './combine-missions';

beforeEach(() => {
  usePhoneAccounts.setState({ accounts: [], openUserId: null });
});

describe('missionsJoiningAccount', () => {
  it("counts the device's missions when this account would take them over", async () => {
    const ctx = makeTestContext();
    await createMission(ctx, { name: 'Op Iron' });
    await createMission(ctx, { name: 'Op Steel' });
    expect(await missionsJoiningAccount(ctx.db, 'aaaa')).toBe(2);
  });

  it('is 0 when the device has no missions', async () => {
    expect(await missionsJoiningAccount(makeTestContext().db, 'aaaa')).toBe(0);
  });

  it('is 0 once an account has the missions: later accounts start with their own empty list', async () => {
    const ctx = makeTestContext();
    await createMission(ctx, { name: 'Op Iron' });
    usePhoneAccounts.setState({ accounts: [{ userId: 'aaaa', publicId: 'P', callsign: '', email: 'a@example.com', file: 'rtap.db' }] });
    expect(await missionsJoiningAccount(ctx.db, 'aaaa')).toBe(0);
    expect(await missionsJoiningAccount(ctx.db, 'bbbb')).toBe(0);
  });
});

describe('combineMessage', () => {
  it('names the count and the account, says the lists combine, and how to keep them apart', () => {
    expect(combineMessage(3, 'viper1@ridgeline.team')).toBe(
      'This device has 3 missions. Signing in adds them to viper1@ridgeline.team. If the account has synced missions ' +
        'from another device, the two lists will combine.\n\nTo keep them separate, cancel and create a new account instead.',
    );
  });

  it('says "1 mission" for one', () => {
    expect(combineMessage(1, 'a@example.com')).toMatch(/^This device has 1 mission\. Signing in adds it to a@example\.com\./);
  });
});
