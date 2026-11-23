import { logout } from '@/lib/api/client';
import type { components } from '@/lib/api/schema';
import { switchAppDatabase } from '@/lib/db/app-database';
import { DEFAULT_ACCOUNT, useAccount } from '@/stores/account';
import { INITIAL_DRAFT, useDraft } from '@/stores/draft';
import { INITIAL_INTERACTION, useInteraction } from '@/stores/interaction';
import { INITIAL_MENU, useMenu } from '@/stores/menu';
import { DEFAULT_PHONE_ACCOUNTS, usePhoneAccounts } from '@/stores/phone-accounts';
import { DEFAULT_PROFILE, useProfile } from '@/stores/profile';

import { AccountFileError, keepSignIn, openAccountOnPhone, startCallsignFollowsAccount } from './phone-switch';

// The open file, and files that won't open. Each switch takes a tick, as opening a real database would.
const mockDb = { open: 'rtap.db', broken: new Set<string>() };
jest.mock('@/lib/db/app-database', () => ({
  getOpenDatabaseFile: () => mockDb.open,
  switchAppDatabase: jest.fn(async (file: string) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (mockDb.broken.has(file)) throw new Error(`can't open ${file}`);
    mockDb.open = file;
  }),
}));
jest.mock('@/lib/api/client', () => ({ ...jest.requireActual('@/lib/api/client'), logout: jest.fn() }));

type AuthResponse = components['schemas']['AuthResponse'];
type User = components['schemas']['User'];

const user = (id: string, email: string, callsign: string): User => ({
  id,
  email,
  email_confirmed: true,
  public_id: id.slice(0, 6).toUpperCase(),
  preferred_callsign: callsign,
  date_joined: '2026-11-19T00:00:00Z',
});
const signIn = (u: User): AuthResponse => ({
  user: u,
  tokens: {
    access: `access-${u.id}`,
    refresh: `refresh-${u.id}`,
    access_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    refresh_expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
  },
});

const GHOST = user('aaaa1111-0000-4000-8000-000000000001', 'ghost@ridgeline.team', 'GHOST');
const RABBIT = user('bbbb2222-0000-4000-8000-000000000002', 'rabbit@ridgeline.team', 'WHITE RABBIT');
const NO_CALLSIGN = user('cccc3333-0000-4000-8000-000000000003', 'viper1@ridgeline.team', '');

const secureStore = jest.requireMock('expo-secure-store') as { __store: Map<string, string> };

beforeEach(() => {
  mockDb.open = 'rtap.db';
  mockDb.broken.clear();
  jest.mocked(switchAppDatabase).mockClear();
  jest.mocked(logout).mockClear();
  secureStore.__store.clear();
  useAccount.setState(DEFAULT_ACCOUNT);
  usePhoneAccounts.setState(DEFAULT_PHONE_ACCOUNTS);
  useInteraction.setState(INITIAL_INTERACTION);
  useDraft.setState(INITIAL_DRAFT);
  useMenu.setState(INITIAL_MENU);
  useProfile.setState({ ...DEFAULT_PROFILE, callsign: 'GHOST', callsignPrompted: true });
});

/** GHOST signed in first and then out: rtap.db is GHOST's and open. */
async function ghostOnPhone() {
  await keepSignIn(signIn(GHOST));
  await useAccount.getState().signOut();
  jest.mocked(switchAppDatabase).mockClear();
}

describe('keepSignIn', () => {
  it('the first sign-in keeps rtap.db open: no switch, no note', async () => {
    expect(await keepSignIn(signIn(GHOST))).toEqual({ switched: false });

    expect(switchAppDatabase).not.toHaveBeenCalled();
    expect(mockDb.open).toBe('rtap.db');
    const phone = usePhoneAccounts.getState();
    expect(phone.accounts.map((a) => [a.userId, a.file])).toEqual([[GHOST.id, 'rtap.db']]);
    expect(phone.openUserId).toBe(GHOST.id);
    expect(phone.switchNote).toBeNull();
    expect(useAccount.getState().user?.id).toBe(GHOST.id);
  });

  it('a second account switches to its own file and leaves a note naming both', async () => {
    await ghostOnPhone();

    expect(await keepSignIn(signIn(RABBIT))).toEqual({ switched: true });

    expect(switchAppDatabase).toHaveBeenCalledWith(`rtap-${RABBIT.id}.db`);
    expect(mockDb.open).toBe(`rtap-${RABBIT.id}.db`);
    expect(usePhoneAccounts.getState().openUserId).toBe(RABBIT.id);
    expect(usePhoneAccounts.getState().switchNote).toEqual({ shown: 'WHITE RABBIT', kept: 'GHOST' });
    expect(useAccount.getState().user?.id).toBe(RABBIT.id);

    // And back: GHOST's own file opens again.
    await useAccount.getState().signOut();
    expect(await keepSignIn(signIn(GHOST))).toEqual({ switched: true });
    expect(mockDb.open).toBe('rtap.db');
    expect(usePhoneAccounts.getState().switchNote).toEqual({ shown: 'GHOST', kept: 'WHITE RABBIT' });
  });

  it("signing back in as the open account doesn't switch", async () => {
    await ghostOnPhone();

    expect(await keepSignIn(signIn(GHOST))).toEqual({ switched: false });

    expect(switchAppDatabase).not.toHaveBeenCalled();
    expect(usePhoneAccounts.getState().switchNote).toBeNull();
    expect(useAccount.getState().user?.id).toBe(GHOST.id);
  });

  it('a file that won\'t open: not signed in, the server told to log out, the old account still open', async () => {
    await ghostOnPhone();
    mockDb.broken.add(`rtap-${RABBIT.id}.db`);

    await expect(keepSignIn(signIn(RABBIT))).rejects.toBeInstanceOf(AccountFileError);

    expect(useAccount.getState().user).toBeNull();
    expect(logout).toHaveBeenCalledWith(`access-${RABBIT.id}`);
    expect(mockDb.open).toBe('rtap.db');
    expect(usePhoneAccounts.getState().openUserId).toBe(GHOST.id);
    expect(usePhoneAccounts.getState().switchNote).toBeNull();
    expect(secureStore.__store.size).toBe(0);
  });

  it('a switch clears the map\'s in-memory state', async () => {
    await ghostOnPhone();
    useInteraction.getState().setFollowMode(true);
    useInteraction.getState().setCamera({ center: { lat: 1, lon: 2 }, zoom: 12, bearing: 30 });
    useDraft.getState().startAdd({ coord: { lat: 1, lon: 2 }, source: 'crosshair', category: 'unit' });
    useMenu.getState().openMenu('unit.edit', { itemId: 'a' });

    await keepSignIn(signIn(RABBIT));

    expect(useInteraction.getState()).toMatchObject(INITIAL_INTERACTION);
    expect(useDraft.getState().mode).toBe(INITIAL_DRAFT.mode);
    expect(useDraft.getState().itemId).toBeNull();
    expect(useMenu.getState().stack).toEqual([]);
  });

  it('an account without a callsign is named by its email in the note', async () => {
    await ghostOnPhone();

    await keepSignIn(signIn(NO_CALLSIGN));

    expect(usePhoneAccounts.getState().switchNote).toEqual({ shown: 'viper1@ridgeline.team', kept: 'GHOST' });
  });
});

describe('openAccountOnPhone', () => {
  it('two opens at once run one after the other: the last one asked for ends open', async () => {
    await ghostOnPhone();
    usePhoneAccounts.getState().remember(RABBIT);

    // The picker taps RABBIT, then GHOST before RABBIT's file is open.
    const first = openAccountOnPhone(RABBIT.id);
    const second = openAccountOnPhone(GHOST.id);
    expect(await first).toEqual({ switched: true });
    expect(await second).toEqual({ switched: true });

    expect(mockDb.open).toBe('rtap.db');
    expect(usePhoneAccounts.getState().openUserId).toBe(GHOST.id);
    expect(usePhoneAccounts.getState().switchNote).toEqual({ shown: 'GHOST', kept: 'WHITE RABBIT' });
  });

  it("a picker open asked for during a sign-in waits until the sign-in is kept, and doesn't open another account's file under it", async () => {
    await ghostOnPhone();
    usePhoneAccounts.getState().remember(NO_CALLSIGN);
    const events: string[] = [];
    const switchImpl = jest.mocked(switchAppDatabase).getMockImplementation()!;
    jest.mocked(switchAppDatabase).mockImplementation(async (file: string) => {
      events.push(`open ${file}`);
      await switchImpl(file);
    });
    const signedIn = useAccount.getState().signedIn;
    useAccount.setState({
      signedIn: async (res) => {
        await signedIn(res);
        events.push(`signed in ${res.user.preferred_callsign}`);
      },
    });
    try {
      const viperFile = usePhoneAccounts.getState().accounts.find((a) => a.userId === NO_CALLSIGN.id)!.file;

      // RABBIT signs in; before that settles, the picker (still showing, signed out) taps the third account.
      const signingIn = keepSignIn(signIn(RABBIT));
      const picked = openAccountOnPhone(NO_CALLSIGN.id);
      await Promise.allSettled([signingIn, picked]);

      const rabbitFile = usePhoneAccounts.getState().accounts.find((a) => a.userId === RABBIT.id)!.file;
      // RABBIT's file opened and RABBIT kept before anything else ran; the stale tap then left RABBIT's missions open.
      expect(events).toEqual([`open ${rabbitFile}`, 'signed in WHITE RABBIT']);
      expect(events).not.toContain(`open ${viperFile}`);
      expect(await signingIn).toEqual({ switched: true });
      expect(await picked).toEqual({ switched: false });
      expect(useAccount.getState().user?.id).toBe(RABBIT.id);
      expect(mockDb.open).toBe(rabbitFile);
      expect(usePhoneAccounts.getState().openUserId).toBe(RABBIT.id);
    } finally {
      jest.mocked(switchAppDatabase).mockImplementation(switchImpl);
      useAccount.setState({ signedIn });
    }
  });

  it('an account that is not on the phone is refused', async () => {
    await expect(openAccountOnPhone('nobody')).rejects.toThrow();
    expect(switchAppDatabase).not.toHaveBeenCalled();
  });
});

describe("the phone's callsign is the open account's", () => {
  const entry = (id: string) => usePhoneAccounts.getState().accounts.find((a) => a.userId === id);

  it("switching sets the phone's callsign to the incoming account's", async () => {
    await ghostOnPhone();
    await keepSignIn(signIn(RABBIT));
    expect(useProfile.getState().callsign).toBe('WHITE RABBIT');

    // From the picker, signed out: at once, before any sign-in.
    await useAccount.getState().signOut();
    await openAccountOnPhone(GHOST.id);
    expect(useProfile.getState().callsign).toBe('GHOST');
  });

  it("switching to an account with no callsign clears the phone's", async () => {
    await ghostOnPhone();
    await keepSignIn(signIn(NO_CALLSIGN));
    // No callsign, and the first-launch callsign card stays answered.
    expect(useProfile.getState()).toMatchObject({ callsign: null, callsignPrompted: true });
  });

  it("the first sign-in keeps the phone's callsign", async () => {
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    expect(await keepSignIn(signIn(GHOST))).toEqual({ switched: false });
    expect(useProfile.getState().callsign).toBe('VIPER 1');

    // Signing back in as the open account changes nothing either.
    await useAccount.getState().signOut();
    await keepSignIn(signIn(GHOST));
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it("the first sign-in with no server callsign puts the phone's callsign on the entry, so a switch away and back keeps it", async () => {
    // The PATCH sending it to the account never lands (offline): the entry is all that remembers it.
    useProfile.setState({ callsign: 'VIPER 1', callsignPrompted: true });
    await keepSignIn(signIn(NO_CALLSIGN));
    expect(entry(NO_CALLSIGN.id)?.callsign).toBe('VIPER 1');

    await useAccount.getState().signOut();
    await keepSignIn(signIn(RABBIT));
    expect(useProfile.getState().callsign).toBe('WHITE RABBIT');
    await useAccount.getState().signOut();
    await keepSignIn(signIn(NO_CALLSIGN));
    expect(useProfile.getState().callsign).toBe('VIPER 1');
  });

  it("editing the callsign updates the open account's entry", async () => {
    const stop = startCallsignFollowsAccount();
    try {
      // Starting twice is harmless.
      const again = startCallsignFollowsAccount();
      await ghostOnPhone();
      usePhoneAccounts.getState().remember(RABBIT);

      useProfile.getState().setCallsign('eagle 2');
      expect(entry(GHOST.id)?.callsign).toBe('EAGLE 2');
      expect(entry(RABBIT.id)?.callsign).toBe('WHITE RABBIT');

      // A switch writes nothing into the account it left.
      await openAccountOnPhone(RABBIT.id);
      expect(useProfile.getState().callsign).toBe('WHITE RABBIT');
      expect(entry(GHOST.id)?.callsign).toBe('EAGLE 2');
      useProfile.getState().setCallsign('');
      expect(entry(RABBIT.id)?.callsign).toBe('');
      expect(entry(GHOST.id)?.callsign).toBe('EAGLE 2');

      again();
      useProfile.getState().setCallsign('hare');
      expect(entry(RABBIT.id)?.callsign).toBe('');
    } finally {
      stop();
    }
  });

  it('with no account on the phone, editing the callsign touches no list', () => {
    const stop = startCallsignFollowsAccount();
    try {
      useProfile.getState().setCallsign('eagle 2');
      expect(usePhoneAccounts.getState().accounts).toEqual([]);
    } finally {
      stop();
    }
  });
});
