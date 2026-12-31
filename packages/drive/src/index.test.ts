import { expect, expectTypeOf, test } from 'bun:test';

import { DriveAbortError as ErrorEntry } from './error.js';
import type {
  DriveOpts,
  DriveParams,
  DrivePayload,
  DrivePrepare,
  DriveRepeatPolicy,
  DriveRequest,
  DriveTransport,
  SendFetcher,
} from './index.js';
import { Drive, DriveAbortError, repeat, sender } from './index.js';
import { sender as transportSender } from './transports/index.js';

test('exposes prepare on clients and requests without stage overrides', () => {
  expectTypeOf<DriveParams['prepare']>().toEqualTypeOf<
    DrivePrepare | undefined
  >();
  expectTypeOf<DriveOpts<string>['prepare']>().toEqualTypeOf<
    DrivePrepare | undefined
  >();
  expectTypeOf<'stages'>().not.toExtend<keyof DriveParams>();
  expectTypeOf<'stages'>().not.toExtend<keyof DriveOpts<string>>();
});

test('accepts a repeat policy independently of the parsed body type', () => {
  const policy: DriveRepeatPolicy = {
    eligible: (attempt, { res }) => attempt < 2 && res.status === 503,
  };

  expectTypeOf(repeat(policy)).toEqualTypeOf<DriveTransport>();
  // @ts-expect-error Repeat runs before the parser and takes no body type.
  repeat({} satisfies DriveRepeatPolicy<{ id: number }>);
});

test('exposes the host request body and typed snapshots through the root entry', async () => {
  expect(sender).toBe(transportSender);
  expect(DriveAbortError).toBe(ErrorEntry);
  expectTypeOf<Pick<RequestInit, 'body'>>().toExtend<DrivePayload>();

  const fetcher: SendFetcher = async (_, { body }) => Response.json({ body });
  const drive = new Drive({ transport: sender(fetcher) });
  const context = await drive.request<{ body: string }>({
    api: 'https://api.test/users',
    body: 'Ada',
  });
  const { req, res } = context.toSnap();

  expectTypeOf(req).toEqualTypeOf<DriveRequest>();
  expectTypeOf(res.body).toEqualTypeOf<{ body: string } | undefined>();
  expect(req.body).toBe('Ada');
  expect(res.body).toEqual({ body: 'Ada' });
});
