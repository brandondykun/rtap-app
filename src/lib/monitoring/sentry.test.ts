import * as Sentry from '@sentry/react-native';

import type { TransactionEvent } from '@sentry/react-native';

import { redactBreadcrumb, redactTransaction, reportSuspect } from './sentry';

jest.mock('@sentry/react-native', () => ({ captureMessage: jest.fn(), wrap: (c: unknown) => c }));
jest.mock('expo-updates', () => ({}));

describe('reportSuspect', () => {
  it('warns in the Metro log while developing, where Sentry is off', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    reportSuspect('Menu closed', { sinceItemPressMs: 650 });
    expect(warn).toHaveBeenCalledWith('Menu closed', { sinceItemPressMs: 650 });
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

const MISSION = '0b1c2d3e-4f50-4617-8899-aabbccddeeff';

describe('redactTransaction', () => {
  it('strips ids and query strings from the name, request and every span', () => {
    const event = {
      type: 'transaction',
      transaction: `/mission/${MISSION}`,
      contexts: {
        trace: {
          trace_id: '2',
          span_id: '1',
          data: {
            'route.href': `/mission/${MISSION}?tab=team`,
            'route.name': 'mission/[id]',
          },
        },
      },
      request: {
        url: `https://api.rtap.app/api/v1/missions/${MISSION}/start/?x=1`,
      },
      spans: [
        {
          description: `POST https://api.rtap.app/api/v1/missions/${MISSION}/members/ABCDEFGH/remove/`,
          data: {
            url: `https://api.rtap.app/api/v1/users/lookup/ABCDEFGH/`,
            'http.query': 'token=abc',
            'http.method': 'POST',
          },
          span_id: '1',
          trace_id: '2',
          start_timestamp: 0,
        },
      ],
    } as unknown as TransactionEvent;
    const out = redactTransaction(event)!;
    expect(out.transaction).toBe('/mission/[id]');
    expect(out.contexts!.trace!.data).toEqual({
      'route.href': '/mission/[id]',
      'route.name': 'mission/[id]',
    });
    expect(out.request!.url).toBe('https://api.rtap.app/api/v1/missions/[id]/start/');
    expect(out.spans![0].description).toBe('POST https://api.rtap.app/api/v1/missions/[id]/members/[id]/remove/');
    expect(out.spans![0].data).toEqual({
      url: 'https://api.rtap.app/api/v1/users/lookup/[id]/',
      'http.method': 'POST',
    });
  });
});

describe('redactBreadcrumb', () => {
  it('drops console breadcrumbs', () => {
    expect(redactBreadcrumb({ category: 'console', message: 'x' })).toBeNull();
  });

  it('strips ids from the address of a request breadcrumb, which error reports carry', () => {
    const crumb = redactBreadcrumb({
      category: 'fetch',
      data: {
        url: `https://api.rtap.app/api/v1/missions/${MISSION}/leave/?a=1`,
        method: 'POST',
      },
    });
    expect(crumb!.data).toEqual({
      url: 'https://api.rtap.app/api/v1/missions/[id]/leave/',
      method: 'POST',
    });
  });

  it('still redacts grids in breadcrumb messages', () => {
    expect(redactBreadcrumb({ category: 'ui', message: 'at 18SUJ2348306479' })!.message).toBe('at [grid]');
  });
});
