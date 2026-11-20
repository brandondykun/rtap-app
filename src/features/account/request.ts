import { toFailure, type ApiFailure } from '@/lib/api/errors';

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
export const NOT_SAVED = "Couldn't keep the sign-in on this phone. Try again.";

/** Runs `afterSignIn`; if it fails (secure storage), says so instead of leaving the button doing nothing. */
export async function finish(after: () => Promise<void>, showError: (message: string) => void): Promise<void> {
  try {
    await after();
  } catch {
    showError(NOT_SAVED);
  }
}
