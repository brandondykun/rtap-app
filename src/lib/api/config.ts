/** Shown wherever an account action needs the API but this build has no API URL. */
export const ACCOUNTS_UNAVAILABLE = "Accounts aren't available in this build.";

/** The API base URL from `EXPO_PUBLIC_API_URL`: trimmed, trailing slashes dropped, null when blank or unset. */
export function getApiUrl(raw: string | undefined = process.env.EXPO_PUBLIC_API_URL): string | null {
  const url = raw?.trim().replace(/\/+$/, '');
  return url ? url : null;
}

/**
 * The live locations server URL from `EXPO_PUBLIC_LIVE_URL`, for local development, where it runs on its own port
 * (the API's dev server can't hold websockets). Null when blank or unset: production serves it on the API's host.
 */
export function getLiveUrl(raw: string | undefined = process.env.EXPO_PUBLIC_LIVE_URL): string | null {
  const url = raw?.trim().replace(/\/+$/, '');
  return url ? url : null;
}
