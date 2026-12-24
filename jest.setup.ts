// Global Jest setup. Native module mocks live here so every test sees the same fakes.

// The API client reads its URL when it loads. Tests stub fetch, so nothing is ever sent here.
process.env.EXPO_PUBLIC_API_URL = 'http://api.test';

jest.mock('expo-crypto', () => ({
  randomUUID: () => require('node:crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA384: 'SHA-384', SHA512: 'SHA-512', MD5: 'MD5' },
  // Node's hash of the same bytes: `SHA-1` → `sha1`.
  digest: async (algorithm: string, data: ArrayBufferView | ArrayBuffer) => {
    const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
    const hash: Uint8Array = require('node:crypto').createHash(algorithm.replace('-', '').toLowerCase()).update(bytes).digest();
    return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
  },
}));

jest.mock('expo-sqlite/kv-store', () => {
  const store = new Map<string, string>();
  const api = {
    getItemSync: (key: string) => store.get(key) ?? null,
    setItemSync: (key: string, value: string) => void store.set(key, value),
    removeItemSync: (key: string) => void store.delete(key),
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => void store.set(key, value),
    removeItem: async (key: string) => void store.delete(key),
    clearSync: () => store.clear(),
  };
  return { __esModule: true, default: api, Storage: api };
});

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.mock('react-native-keyboard-controller', () => {
  const mock = require('react-native-keyboard-controller/jest');
  // Plain functions, not the mock's jest.fn: Jest 29's restoreAllMocks strips a jest.fn's return value. Tests spy on them.
  return {
    ...mock,
    KeyboardEvents: { addListener: () => ({ remove: () => {} }) },
    FocusedInputEvents: { addListener: () => ({ remove: () => {} }) },
    KeyboardController: { ...mock.KeyboardController, isVisible: () => false, setFocusTo: () => {}, dismiss: async () => {} },
    // A field focused, as the mock's own; a test spies on it for none.
    useReanimatedFocusedInput: () => ({ input: { value: { target: 1, parentScrollViewTarget: -1, layout: { x: 0, y: 0, width: 200, height: 40, absoluteX: 0, absoluteY: 100 } } }, update: async () => {} }),
  };
});

jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6, High: 4 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', granted: false })),
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', granted: false })),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
  watchHeadingAsync: jest.fn(async () => ({ remove: jest.fn() })),
  getBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', granted: false })),
  requestBackgroundPermissionsAsync: jest.fn(async () => ({ status: 'denied', granted: false })),
  startLocationUpdatesAsync: jest.fn(async () => {}),
  stopLocationUpdatesAsync: jest.fn(async () => {}),
  hasStartedLocationUpdatesAsync: jest.fn(async () => false),
}));

// Tasks are kept by name; a test runs one with `__run(name, body)`.
jest.mock('expo-task-manager', () => {
  const mockTasks = new Map<string, (mockBody: unknown) => Promise<unknown>>();
  return {
    defineTask: jest.fn((name: string, mockExecutor: (mockBody: unknown) => Promise<unknown>) => void mockTasks.set(name, mockExecutor)),
    isTaskDefined: (name: string) => mockTasks.has(name),
    isTaskRegisteredAsync: jest.fn(async () => false),
    unregisterTaskAsync: jest.fn(async () => {}),
    __run: (name: string, mockBody: unknown) => mockTasks.get(name)?.(mockBody),
  };
});

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => {}),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}));

jest.mock('expo-screen-orientation', () => {
  const listeners = new Set<(mockEvent: unknown) => void>();
  const Orientation = { UNKNOWN: 0, PORTRAIT_UP: 1, PORTRAIT_DOWN: 2, LANDSCAPE_LEFT: 3, LANDSCAPE_RIGHT: 4 };
  return {
    Orientation,
    getOrientationAsync: jest.fn(async () => Orientation.PORTRAIT_UP),
    addOrientationChangeListener: jest.fn((cb: (mockEvent: unknown) => void) => {
      listeners.add(cb);
      return { remove: () => listeners.delete(cb) };
    }),
    /** Test helper: simulate the screen turning. */
    __emit: (orientation: number) => listeners.forEach((cb) => cb({ orientationInfo: { orientation }, orientationLock: 0 })),
  };
});

jest.mock('expo-sensors', () => {
  let listener: ((m: { x: number; y: number; z: number }) => void) | null = null;
  return {
    Accelerometer: {
      addListener: jest.fn((cb: (m: { x: number; y: number; z: number }) => void) => {
        listener = cb;
        return {
          remove: () => {
            if (listener === cb) listener = null;
          },
        };
      }),
      setUpdateInterval: jest.fn(),
      isAvailableAsync: async () => true,
    },
    /** Test helper: deliver an accelerometer reading to the subscribed listener (no-op when none). */
    __emit: (reading: { x: number; y: number; z: number }) => listener?.(reading),
  };
});

jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
// Reanimated's mock, plus the reduced-motion hook it leaves out (motion is on in tests).
jest.mock('react-native-reanimated', () => ({ ...require('react-native-reanimated/mock'), useReducedMotion: () => false }));
require('react-native-gesture-handler/jestSetup');
// FlashList lists measured at a fixed size (Jest has no layout). From FlashList's jestSetup, without its remapping of
// FlashList to RecyclerView, which 2.0 no longer exports (FlashList is the recycler view).
jest.mock('@shopify/flash-list/dist/recyclerview/utils/measureLayout', () => ({
  ...jest.requireActual('@shopify/flash-list/dist/recyclerview/utils/measureLayout'),
  measureParentSize: jest.fn(() => ({ x: 0, y: 0, width: 400, height: 900 })),
  measureFirstChildLayout: jest.fn(() => ({ x: 0, y: 0, width: 400, height: 900 })),
  measureItemLayout: jest.fn(() => ({ x: 0, y: 0, width: 100, height: 100 })),
}));
jest.mock('expo-file-system', () => jest.requireActual('./__mocks__/expo-file-system'));
jest.mock('expo-image-manipulator', () => jest.requireActual('./__mocks__/expo-image-manipulator'));
// The drawing components render as plain views carrying their props (the landing screen's contours and measure line).
jest.mock('@shopify/react-native-skia', () => {
  const { View } = require('react-native');
  const stub = (name: string) => (props: Record<string, unknown>) => require('react').createElement(View, { ...props, testID: props.testID ?? `skia-${name}` });
  return { Skia: {}, ImageFormat: { PNG: 4 }, Canvas: stub('canvas'), Path: stub('path'), Group: stub('group'), DashPathEffect: stub('dash') };
});
jest.mock('@/features/symbology/render/get-symbol-image', () => ({ getSymbolImage: jest.fn(async () => null) }));

jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  setTag: jest.fn(),
  captureException: jest.fn(),
  wrap: <T>(component: T) => component,
}));

// The keychain/keystore as an in-memory map. `__store` lets tests inspect or seed it.
jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  // iOS: a set on an existing key only updates its value, keeping the accessibility it was created with.
  const accessible = new Map<string, string>();
  return {
    __store: store,
    __accessible: accessible,
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    WHEN_UNLOCKED: 'WHEN_UNLOCKED',
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string, options?: { keychainAccessible?: string }) => {
      if (!store.has(key)) accessible.set(key, options?.keychainAccessible ?? 'WHEN_UNLOCKED');
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
      accessible.delete(key);
    }),
  };
});

// PowerSync's native module can't load under Jest. Tests get their database from `makeTestContext`; the sign-in flow
// only asks which file is open, which never opens one. A test that switches files mocks `@/lib/db/app-database`.
jest.mock('@/lib/db/powersync-db', () => ({
  createPowerSyncAppDb: () => {
    throw new Error('PowerSync is not available in tests: use makeTestContext, or mock @/lib/db/app-database');
  },
}));

// RevenueCat's native SDK: a fake store. Tests set what it answers (`__store`), and every call is a jest.fn to assert on.
jest.mock('react-native-purchases', () => {
  const store = {
    packages: [] as unknown[],
    info: { activeSubscriptions: [] as string[], allPurchasedProductIdentifiers: [] as string[], nonSubscriptionTransactions: [] as unknown[], latestExpirationDate: null },
    listeners: new Set<object>(),
  };
  const Purchases = {
    __store: store,
    configure: jest.fn(),
    logIn: jest.fn(async () => ({ customerInfo: store.info, created: false })),
    getOfferings: jest.fn(async () => ({ current: { identifier: 'default', availablePackages: store.packages }, all: {} })),
    getCustomerInfo: jest.fn(async () => store.info),
    purchasePackage: jest.fn(async () => ({ customerInfo: store.info, productIdentifier: '' })),
    restorePurchases: jest.fn(async () => store.info),
    addCustomerInfoUpdateListener: jest.fn((listener: object) => void store.listeners.add(listener)),
    removeCustomerInfoUpdateListener: jest.fn((listener: object) => store.listeners.delete(listener)),
  };
  return { __esModule: true, default: Purchases };
});
