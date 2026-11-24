import { toFailure, type ApiFailure } from '@/lib/api/errors';

import { AccountFileError, ACCOUNT_FILE_FAILED } from './phone-switch';

/** The app's wording for `invalid_credentials`. */
export const WRONG_CREDENTIALS = 'Wrong email or password.';

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** Sends one request: its data (undefined for a 204), or what went wrong as one failure (a refusal, no connection, no API in this build). */
export async function request<T>(send: () => Promise<Answer<T>>): Promise<{ data: T } | { failure: ApiFailure }> {
  try {
    const { data, error, response } = await send();
    if (data !== undefined) return { data };
    // A 2xx with no body (204) is a success that has nothing to give back.
    if (error === undefined && response.ok) return { data: undefined as T };
    return { failure: toFailure(error, response) };
  } catch (e) {
    return { failure: toFailure(e) };
  }
}

/** The session couldn't be kept on this phone (secure storage failed): nothing to do with the connection. */
export const NOT_SAVED = "Couldn't keep the sign-in on this device. Try again.";

/**
 * Runs `afterSignIn`; if it fails, says so instead of leaving the button doing nothing: the account's missions file
 * wouldn't open, or (anything else) the session couldn't be kept in secure storage.
 */
export async function finish(after: () => Promise<void>, showError: (message: string) => void): Promise<void> {
  try {
    await after();
  } catch (error) {
    showError(error instanceof AccountFileError ? ACCOUNT_FILE_FAILED : NOT_SAVED);
  }
}
