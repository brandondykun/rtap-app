import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Development, preview and the store app install side by side: each variant gets its own bundle id, name and link
 * scheme. `APP_VARIANT` comes from the EAS environment (development / preview / production), so builds and
 * `eas update --environment …` resolve the same config and runtime version. Unset means the store app.
 */
const VARIANTS = {
  development: { id: 'com.eratas.rtap.dev', name: 'RTAP (D)', scheme: 'map-dev' },
  preview: { id: 'com.eratas.rtap.preview', name: 'RTAP (P)', scheme: 'map-preview' },
  production: { id: 'com.eratas.rtap', name: 'RTAP', scheme: 'map' },
} as const;

type Variant = keyof typeof VARIANTS;

function variant(): Variant {
  const v = process.env.APP_VARIANT;
  return v === 'development' || v === 'preview' ? v : 'production';
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const v = variant();
  const { id, name, scheme } = VARIANTS[v];
  // Only the development build talks to a local API over plain http (the Mac's LAN address); preview and
  // production stay https-only.
  const dev = v === 'development';
  return {
    ...config,
    name,
    slug: config.slug ?? 'map',
    scheme,
    ios: {
      ...config.ios,
      bundleIdentifier: id,
      // Passwords belong to the website (its /.well-known/apple-app-site-association lists every variant's bundle id):
      // iOS AutoFill, saving and strong-password suggestions work for the account screens.
      associatedDomains: ['webcredentials:www.rtap.app'],
      infoPlist: {
        ...config.ios?.infoPlist,
        ...(dev && { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } }),
      },
    },
    android: { ...config.android, package: id },
    plugins: dev ? withCleartext(config.plugins) : config.plugins,
  };
};

/** Turns on Android `usesCleartextTraffic` through the expo-build-properties plugin app.json already lists. */
function withCleartext(plugins: ExpoConfig['plugins']): ExpoConfig['plugins'] {
  return (plugins ?? []).map((plugin) => {
    if (!Array.isArray(plugin) || plugin[0] !== 'expo-build-properties') return plugin;
    const options = (plugin[1] ?? {}) as { android?: Record<string, unknown> };
    return [plugin[0], { ...options, android: { ...options.android, usesCleartextTraffic: true } }];
  });
}
