import * as Sentry from '@sentry/react-native';
import type { Breadcrumb, ErrorEvent, TransactionEvent } from '@sentry/react-native';
import { Paths } from 'expo-file-system';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { redactLocation, redactUrlIds } from './redact';

/**
 * Crash and error reporting. Off in development; release builds report to the `rtap` project with the update channel as
 * the environment. Nothing that identifies the user or says where they are leaves the device: no PII, no replay, no console
 * breadcrumbs, grids or coordinates in messages are redacted, and ids and query strings are stripped from the addresses in
 * performance data and request breadcrumbs. Performance data is sampled (10% of sessions; its quota is separate from errors').
 * Off on the iOS Simulator too: only test runs use it, and Maestro holds the main thread while it reads the screen, which
 * Sentry's native side reports as app hangs (native events never reach `beforeSend`, so it's off rather than filtered).
 */
export function initMonitoring() {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  Sentry.init({
    dsn,
    enabled: !__DEV__ && !!dsn && !onSimulator(Platform.OS, Paths.document.uri),
    environment: Updates.channel || 'development',
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    integrations: [Sentry.expoRouterIntegration()],
    beforeBreadcrumb: redactBreadcrumb,
    beforeSend: redactEvent,
    beforeSendTransaction: redactTransaction,
  });
  Sentry.setTag('expo-channel', Updates.channel || 'none');
  Sentry.setTag('expo-update-id', Updates.updateId ?? 'none');
  Sentry.setTag('expo-is-embedded-update', Updates.isEmbeddedLaunch);
}

/** Whether this is the iOS Simulator: it keeps an app's files in the Mac's CoreSimulator folder. */
export function onSimulator(os: string, documentUri: string): boolean {
  return os === 'ios' && documentUri.includes('/CoreSimulator/Devices/');
}

/** Whether a breadcrumb or event is about Maestro's sign-in link (`e2e-sign-in`), whose parameters carry a session. */
const aboutE2eSignIn = (value: unknown): boolean => {
  try {
    return JSON.stringify(value)?.includes('e2e-sign-in') ?? false;
  } catch {
    return true;
  }
};

/**
 * Console breadcrumbs are dropped, and any about Maestro's sign-in link; request breadcrumbs lose ids and query strings
 * from their address.
 */
export function redactBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === 'console') return null;
  if (aboutE2eSignIn(crumb)) return null;
  if (crumb.message) crumb.message = redactLocation(crumb.message);
  if (typeof crumb.data?.url === 'string') crumb.data.url = redactUrlIds(crumb.data.url);
  return crumb;
}

/**
 * Performance data: ids and query strings out of the screen name, the request address and every span. Dropped whole
 * for Maestro's sign-in link.
 */
export function redactTransaction(event: TransactionEvent): TransactionEvent | null {
  if (aboutE2eSignIn(event)) return null;
  if (event.transaction) event.transaction = redactUrlIds(event.transaction);
  if (event.request?.url) event.request.url = redactUrlIds(event.request.url);
  // The screen's own span (its data can hold `route.href`, the path with ids) and every child span.
  redactSpanData(event.contexts?.trace?.data);
  for (const span of event.spans ?? []) {
    if (span.description) span.description = redactUrlIds(span.description);
    redactSpanData(span.data);
  }
  return event;
}

function redactSpanData(data: Record<string, unknown> | undefined) {
  if (!data) return;
  delete data['http.query'];
  delete data['http.fragment'];
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') data[key] = redactUrlIds(value);
  }
}

function redactEvent(event: ErrorEvent): ErrorEvent {
  if (event.message) event.message = redactLocation(event.message);
  for (const ex of event.exception?.values ?? []) {
    if (ex.value) ex.value = redactLocation(ex.value);
  }
  for (const crumb of event.breadcrumbs ?? []) {
    if (crumb.message) crumb.message = redactLocation(crumb.message);
  }
  return event;
}

/**
 * Something that looks like a bug being chased, not an error: a warning in the Metro log while developing (Sentry is off
 * then), a Sentry message in release builds. `data` must not say where the user is (it is not redacted).
 */
export function reportSuspect(message: string, data: Record<string, number | string>) {
  if (__DEV__) console.warn(message, data);
  else Sentry.captureMessage(message, { level: 'warning', extra: data });
}

export const wrapRoot = Sentry.wrap;
