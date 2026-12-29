import { expect, expectTypeOf, test } from 'bun:test';

import { DriveAbortError as ErrorEntry } from './error.js';
import type { DrivePayload, DriveRequest, SendFetcher } from './index.js';
import { Drive, DriveAbortError, sender } from './index.js';
import { sender as transportSender } from './transports/index.js';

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
