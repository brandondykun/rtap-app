import Storage from 'expo-sqlite/kv-store';

import type { components } from '@/lib/api/schema';

import { accountName, adoptSignedIn, fileOnLaunch, openAccount, takesPhoneMissions, usePhoneAccounts, type PhoneAccount } from './phone-accounts';

type User = components['schemas']['User'];

const userOf = (id: string, over: Partial<User> = {}): User => ({
  id,
  email: `${id}@example.com`,
  email_confirmed: true,
  needs_terms: false,
  public_id: `PUB-${id}`,
  preferred_callsign: `CALL ${id}`,
  date_joined: '2026-11-01T00:00:00Z',
  subscription: null,
  subscription_ended_at: null, op_passes: [], live_locations: false, max_hosted_missions: 100,
  ...over,
});
const A = userOf('aaaa');
const B = userOf('bbbb');

beforeEach(() => {
  usePhoneAccounts.setState({ accounts: [], openUserId: null });
});

describe('device accounts store', () => {
  it('the first account takes rtap.db, later ones get a file named from their id', () => {
    expect(usePhoneAccounts.getState().remember(A).file).toBe('rtap.db');
    expect(usePhoneAccounts.getState().remember(B).file).toBe('rtap-bbbb.db');
    expect(usePhoneAccounts.getState().accounts).toHaveLength(2);
  });

  it('only an account new to the device, while no account has rtap.db, takes over the missions already on it', () => {
    expect(takesPhoneMissions(usePhoneAccounts.getState(), 'aaaa')).toBe(true);
    usePhoneAccounts.getState().remember(A);
    expect(takesPhoneMissions(usePhoneAccounts.getState(), 'aaaa')).toBe(false);
    expect(takesPhoneMissions(usePhoneAccounts.getState(), 'bbbb')).toBe(false);
  });

  it('remembering an account again refreshes its name and keeps its file', () => {
    usePhoneAccounts.getState().remember(A);
    usePhoneAccounts.getState().remember(B);
    const again = usePhoneAccounts.getState().remember(userOf('bbbb', { preferred_callsign: 'NEW', email: 'new@example.com', public_id: 'NEWPUB' }));
    expect(again).toEqual({ userId: 'bbbb', publicId: 'NEWPUB', callsign: 'NEW', email: 'new@example.com', file: 'rtap-bbbb.db' });
    expect(usePhoneAccounts.getState().accounts).toHaveLength(2);
  });

  it("the file to open on launch: the open account's, else rtap.db", () => {
    expect(fileOnLaunch(usePhoneAccounts.getState())).toBe('rtap.db');
    usePhoneAccounts.getState().remember(A);
    usePhoneAccounts.getState().remember(B);
    expect(fileOnLaunch(usePhoneAccounts.getState())).toBe('rtap.db');
    usePhoneAccounts.getState().setOpen('bbbb');
    expect(fileOnLaunch(usePhoneAccounts.getState())).toBe('rtap-bbbb.db');
    expect(openAccount(usePhoneAccounts.getState())?.userId).toBe('bbbb');
  });

  it("an account's name is its callsign, or its email without one", () => {
    const a: PhoneAccount = { userId: 'x', publicId: 'P', callsign: 'VIPER', email: 'v@example.com', file: 'rtap.db' };
    expect(accountName(a)).toBe('VIPER');
    expect(accountName({ ...a, callsign: '' })).toBe('v@example.com');
  });

  it("sets one account's callsign, leaving the others", () => {
    usePhoneAccounts.getState().remember(A);
    usePhoneAccounts.getState().remember(B);
    usePhoneAccounts.getState().setAccountCallsign('bbbb', 'EAGLE 2');
    expect(usePhoneAccounts.getState().accounts.map((a) => a.callsign)).toEqual(['CALL aaaa', 'EAGLE 2']);
    usePhoneAccounts.getState().setAccountCallsign('bbbb', '');
    expect(usePhoneAccounts.getState().accounts.map((a) => a.callsign)).toEqual(['CALL aaaa', '']);
    usePhoneAccounts.getState().setAccountCallsign('nobody', 'X');
    expect(usePhoneAccounts.getState().accounts).toHaveLength(2);
  });

  it("remembering with a callsign (an unsent edit) uses it in place of the user's", () => {
    usePhoneAccounts.getState().remember(A);
    const again = usePhoneAccounts.getState().remember(userOf('aaaa', { email: 'new@example.com' }), { callsign: 'EAGLE 2' });
    expect(again).toMatchObject({ callsign: 'EAGLE 2', email: 'new@example.com', file: 'rtap.db' });
    expect(usePhoneAccounts.getState().remember(B, { callsign: '' }).callsign).toBe('');
    expect(usePhoneAccounts.getState().remember(B, { callsign: undefined }).callsign).toBe('CALL bbbb');
  });

  it("remembers a user without a callsign with an empty callsign", () => {
    expect(usePhoneAccounts.getState().remember(userOf('cccc', { preferred_callsign: undefined })).callsign).toBe('');
  });

  it("adopts the signed-in account as rtap.db's owner on upgrade, only when the list is empty", () => {
    adoptSignedIn(null);
    expect(usePhoneAccounts.getState().accounts).toEqual([]);
    adoptSignedIn(A);
    expect(usePhoneAccounts.getState()).toMatchObject({ openUserId: 'aaaa', accounts: [{ userId: 'aaaa', file: 'rtap.db' }] });
    adoptSignedIn(B);
    expect(usePhoneAccounts.getState().accounts).toHaveLength(1);
    expect(usePhoneAccounts.getState().openUserId).toBe('aaaa');
  });

  it('persists, and drops invalid persisted entries', async () => {
    usePhoneAccounts.getState().remember(A);
    usePhoneAccounts.getState().setOpen('aaaa');
    expect(JSON.parse(Storage.getItemSync('phone-accounts') ?? '{}').state).toMatchObject({ openUserId: 'aaaa' });

    usePhoneAccounts.setState({ accounts: [], openUserId: null });
    const good: PhoneAccount = { userId: 'g', publicId: 'P', callsign: 'C', email: 'e', file: 'rtap.db' };
    Storage.setItemSync(
      'phone-accounts',
      JSON.stringify({ state: { accounts: [good, { userId: 5 }, null, { ...good, file: 3 }], openUserId: 7, switchNote: { shown: 'a', kept: 'b' } }, version: 1 }),
    );
    await usePhoneAccounts.persist.rehydrate();
    expect(usePhoneAccounts.getState().accounts).toEqual([good]);
    expect(usePhoneAccounts.getState().openUserId).toBeNull();
    expect(usePhoneAccounts.getState()).not.toHaveProperty('switchNote');
  });

  it('loads data saved by a version that still stored a switch note, ignoring the note', async () => {
    const good: PhoneAccount = { userId: 'g', publicId: 'P', callsign: 'C', email: 'e', file: 'rtap.db' };
    Storage.setItemSync(
      'phone-accounts',
      JSON.stringify({ state: { accounts: [good], openUserId: 'g', switchNote: { shown: 'a', kept: 'b' } }, version: 1 }),
    );
    await usePhoneAccounts.persist.rehydrate();
    expect(usePhoneAccounts.getState().accounts).toEqual([good]);
    expect(usePhoneAccounts.getState().openUserId).toBe('g');
    expect(usePhoneAccounts.getState()).not.toHaveProperty('switchNote');
  });
});
