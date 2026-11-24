import { NO_CONNECTION } from '@/lib/api/errors';

import { AccountFileError, ACCOUNT_FILE_FAILED } from './phone-switch';
import { finish, NOT_SAVED, request } from './request';

const answer = (status: number, body?: unknown) => ({
  data: (status >= 400 ? undefined : body) as never,
  error: status >= 400 ? body : undefined,
  response: new Response(status === 204 ? null : JSON.stringify(body), { status }),
});

describe('request', () => {
  it('gives back the data of a 200', async () => {
    expect(await request(async () => answer(200, { ok: 1 }))).toEqual({ data: { ok: 1 } });
  });

  it('counts a 2xx with no body (204) as success', async () => {
    const result = await request<undefined>(async () => ({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) }));
    expect('data' in result).toBe(true);
  });

  it('turns an error body into a failure', async () => {
    const result = await request(async () => answer(400, { code: 'invalid', detail: 'Nope.' }));
    expect(result).toMatchObject({ failure: { kind: 'api', status: 400, code: 'invalid' } });
  });

  it('turns a thrown network error into an offline failure', async () => {
    const result = await request(async () => {
      throw new TypeError('Network request failed');
    });
    expect(result).toEqual({ failure: { kind: 'offline' } });
    expect(NO_CONNECTION).toBeTruthy();
  });
});

describe('finish', () => {
  it('shows the account file message for an AccountFileError', async () => {
    const showError = jest.fn();
    await finish(async () => {
      throw new AccountFileError(new Error("can't open"));
    }, showError);
    expect(showError).toHaveBeenCalledWith(ACCOUNT_FILE_FAILED);
    expect(ACCOUNT_FILE_FAILED).toBe("Couldn't open this account's missions on this device. Try again.");
  });

  it('shows the not-saved message for anything else', async () => {
    const showError = jest.fn();
    await finish(async () => {
      throw new Error('secure storage');
    }, showError);
    expect(showError).toHaveBeenCalledWith(NOT_SAVED);
  });
});
