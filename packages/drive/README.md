# @momots/drive

`@momots/drive` is an HTTP client that keeps the Fetch API visible while
letting related requests share authentication, logging, error handling, and
other transport policy through middleware.

Version `0.1.3` uses the `beta` tag.

Use Drive when a service has several endpoints that should follow the same
rules. For a few unrelated requests, native `fetch` is usually clearer.

## Install

```sh
bun add --exact @momots/drive@0.1.3 @momots/core@0.1.1-alpha.8 remeda@2 type-fest@6.0.3
```

Drive requires `@momots/core` and `remeda` as peers. This version of Core also
requires `type-fest@6.0.3`. Drive bundles the `@momots/host` helpers it uses.

**Timeouts and manual cancellation** require `AbortController`, `AbortSignal`,
and `AbortSignal.any()`. The Fetch implementation must honor `signal`. If the
runtime lacks any of these APIs, the application must provide a polyfill
before using cancellation.

## Quick start

Create one client for a service boundary, then expose domain functions to the
rest of the application:

```ts
import { Drive } from "@momots/drive";

const API_ORIGIN = "https://example.com";

const drive = new Drive().use("/api/**", async (context, next) => {
  context.req.headers.set("Authorization", `Bearer ${getToken()}`);
  await next();
});

type User = { id: string; name: string };

export const UserApi = {
  detail: (id: string) =>
    drive.get<User>({ api: `${API_ORIGIN}/api/users/${id}` }),
  create: (name: string) =>
    drive.post<User>({
      api: `${API_ORIGIN}/api/users`,
      json: { name },
    }),
};
```

Drive does not add a base URL. Relative URLs work only when the host Fetch has
a base, usually in a browser page; Bun, Node.js, and Expo Native callers should
normally use absolute URLs. `getToken()` above represents application code.

Expo Native applications can explicitly select `expo/fetch` with a transport:

```ts
import { fetch as expoFetch } from 'expo/fetch';
import { Drive, sender } from '@momots/drive';

const drive = new Drive({ transport: sender(expoFetch) });
```

## API model

Choose the data field that states the request's intent:

- `query`: merge `URLSearchParams` into the URL;
- `json`: serialize a value as JSON;
- `body`: pass a native Fetch `BodyInit` through unchanged;
- `data`: select one of those channels from a supported object type.

HTTP methods support both `get({ api, query })` and the positional
`get(api, data, init)` style. The second positional argument is the same `data`
field, not a legacy API or a separate encoding rule.

Choose the return surface independently:

| API | Use it when | Returns |
| --- | --- | --- |
| `get`, `post`, and other HTTP helpers | Only the parsed body is needed | `Promise<T>` |
| `exec` | A custom method is needed, but only the body matters | `Promise<T>` |
| `request` | Status, headers, raw `Response`, or a stream is needed | `Promise<DriveFetchedContext<T>>` |

`T` is a caller assertion and does not control runtime parsing. Use `void` for
a known empty response and `T | undefined` when a body is optional. The default
parser preserves JSON `null`. Use `T | null` when the API can return it.

## Important boundaries

- Drive does not turn `4xx` or `5xx` into errors automatically.
- `request()` always exposes `res.raw`, `res.status`, and `res.headers` after it
  resolves; `res.body` remains optional.
- Drive generates `req.id` only when the instance configures a `stamp`
  generator; otherwise the initial request omits it.
- Use `request()` to consume `res.stream`. Helpers and `exec()` do not accept
  `receiver`. While the stream is locked,
  cancel through the active reader or the request's `AbortController`.
- Drive awaits `prepare(context)` once after encoding, before the first send.
  A per-request callback replaces the instance callback. The timeout covers
  preparation, transport, and parsing. A failed preparation stops the request.
- Middleware that skips `next()` must set `res.raw`, `res.status`, and
  `res.headers`. Set `res.body` to serve a cached value to a body-only helper.
- `repeat` is an opt-in transport decorator for decisions made after a Response exists.
  The application must provide a stopping rule and ensure the request is safe
  to replay.

## Release notes for 0.1.3

Breaking changes:

- The `stages` option now throws `TypeError` on clients and individual requests.
  Move setup to `prepare(context)`, sending to `transport(context)` returning a
  `Promise<Response>`, and body parsing to `parser`. Use middleware for logic
  that wraps the entire request with `await next()`.
- Replace `DriveStagePrepare`, `DriveStageSend`, and `DriveStageReceive` with
  `DrivePrepare`, `DriveTransport`, and `DriveParser` respectively.
- Replace `DriveRepeatPolicy<T>` with `DriveRepeatPolicy`. Retry decisions run
  before the parser reads the response body.

## Release notes for 0.1.2

- Replace `stages: { send: sender(fetcher) }` with `transport: sender(fetcher)`.
  Both `repeat` and `csrf` wrap a transport, so use
  `csrf(options, sender(fetcher))` for a custom Fetch implementation.
- The `@momots/drive/stages` and `@momots/drive/stages/repeat` subpaths are
  renamed to `@momots/drive/transports` and `@momots/drive/transports/repeat`.
- `parser` and `stringifier` take the function directly instead of a factory,
  e.g. `parser: customParse` and `stringifier: (value) => ...`.
- `toSearchParams` moves to `@momots/host/fetch`; Drive no longer exports it.
- HTTP helpers and `exec()` reject with `TypeError` when the parser leaves the
  body unread without setting `res.body`; use `request()` for such responses.
- Matched middlewares run in registration order regardless of pattern
  specificity.
- Unsupported `data` objects such as `Date`, `Map`, or class instances reject
  with `TypeError` instead of being dropped.
- Drive encodes the request after middleware and before `prepare`.
  `DriveContext.encode()` is no longer public.
- `json: undefined` now skips serialization. With no method or other body,
  Drive infers `GET`. Use `json: null` to send a JSON null.
- `DriveAbortError` is exported from the root entry.

`@momots/drive` and `@momots/drive/parser` no longer export `isRawTextBody`
or `RawTextBodyType`. Custom parsers can use `response.headers.get('Content-Type')`
to decide how to read the body.

The default parser leaves unrecognized media types and event streams unread.
Use `request()` to read `res.raw` directly. Missing `Content-Type` still
defaults to text. Attachment detection now matches the disposition token
case-insensitively and ignores filenames.

Drive now uses Core's `clone()` for snapshots of arrays and plain objects in
`data`, `json`, and `res.body`. Circular references are unsupported. Pass only
the fields you need in an acyclic object, even if `toJSON()` or a custom
stringifier can serialize the original value.

`repeat({ eligible })` checks for cancellation after receiving the response,
then takes a snapshot before calling `eligible`. If a cycle causes this step to
throw, the server may already have applied the change. Check the outcome
before retrying a write.

## Documentation

The [CSRF recipe](https://github.com/momojs/momo/blob/main/website/content/docs/drive/recipes.mdx#csrf)
provides an optional transport decorator for cookie-session APIs. Its `origin`
and `header` options accept `Realizable<string>`, and its token getter may
return a Promise. Import `csrf`, `CsrfTokenMissingError`, and the `CsrfOptions`
type from `@momots/drive/recipes/csrf`. With `repeat(policy, csrf(options))`,
each attempt checks the destination. Only protected requests read the token.

Read the [Drive documentation](https://github.com/momojs/momo/tree/main/website/content/docs/drive)
for the design rationale, tutorial, task-focused examples, and exact API
contracts.
