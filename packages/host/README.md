# @momots/host

`@momots/host` provides utilities for storage, binary data, Fetch, CSS, and DOM
APIs.

Version `0.1.0-beta.7` uses the `beta` tag.

## Install

```sh
bun add @momots/host@beta @momots/core@alpha remeda@2 type-fest@6.0.3
```

`@momots/core`, `remeda`, and `type-fest` are peer dependencies.

## Beta migration

Import `toSearchParams` from `@momots/host/fetch` or `@momots/host`. If you
use it with Drive, update the import from `@momots/drive` to one of these
entries. Passing a plain object or `URLSearchParams` from another realm,
such as an iframe or `node:vm`, throws a `TypeError`.

`Storagefy` now stores one `{ version, value, ttl, utime }` record at
`Storagefy:<key>`. The previous `Storagefy:v/t/u/s:*` layout and
`{ value, expired }` envelope are neither read nor migrated.

`nearestScrollable` and the `@momots/host/nearest` entry were removed without
a replacement.

## Runtime compatibility

Compatibility is defined per module, along two independent dimensions:

- **Import safety**: importing the entry does not require browser globals.
- **Behavior**: the API is either **Full**, **Fallback**, **Unavailable**, or has
  **Host semantics** in the current runtime.

All public entries are import-safe in browsers and Bun. Import safety does not
mean that DOM-only behavior is available. Bun services should prefer subpath
imports so their runtime dependencies remain explicit.

Storage uses memory only when `localStorage` is absent. If the browser denies
access to `localStorage`, `Storagefy` and `StoragefyCodec` propagate the error;
pass `MemoryStorage` explicitly when memory storage is intended.

Synchronous `Storagefy` items expose `get()` for cached immutable reads and
`subscribe(listener)` for changes to the same key and backing storage. Local
subscriptions work with `MemoryStorage` without browser event APIs; browser
subscriptions also handle other documents' storage events, including
`clear()`. Expired reads return `null` without deleting the record; call
`prune()` to remove expired or malformed records. No expiration timer is
scheduled.

| Entry | Browser | Bun service | Bun behavior |
| --- | --- | --- | --- |
| `buffer` | Full | Full | Uses Web Platform `Blob`, Base64, and typed arrays |
| `fetch` | Full | Full | Uses the native Fetch API |
| `storage` | Full | Fallback | Defaults to process-local `MemoryStorage`; no `StorageEvent` |
| `persistent` | Full | Full | Requires an injected `SequenceStorage<string>`; durability and ordered reads follow that backend |
| `css/to-rgb` | Full | Full | Pure string parsing |
| `css/to-css-variable` | Full | Unavailable | Returns `initial` or `undefined` without a DOM |
| `canvas` | Full | Unavailable | `measureText` returns `undefined` without Canvas |
| `fingerprint` | Browser semantics | Host semantics | Identifies the Bun host/process, not the requesting visitor |
| Web API guards | Full | Full | Covers `Blob`, streams, `FormData`, buffers, and similar APIs |
| DOM guards | Full | Unavailable | Return `false` without a DOM |
| UA guards | Full | Full with explicit input | Pass the request UA; Bun's default UA describes the server runtime |

Browser production code should back `PersistentOutbox` with IndexedDB. This
release defines the `SequenceStorage` contract but does not include an
IndexedDB adapter.

## Usage

```ts
import {
  Storagefy,
  bytesToHex,
  isCSSStyleRule,
  isMobile,
  measureText,
  projection,
} from "@momots/host";

isMobile();
isCSSStyleRule(document.styleSheets[0]?.cssRules.item(0));
bytesToHex(new Uint8Array([0xca, 0xfe]));
measureText("Momo", { fontSize: "16px", fontFamily: "sans-serif" });

const token = new Storagefy<string>("token");
token.set("hello", 60);
token.expire(120); // Refresh the TTL without changing the value.

const fingerprint = await projection();
```

## Subpath Imports

```ts
import { AESCBCCodec, AESCodec, bytesToHex } from "@momots/host/buffer";
import { measureText } from "@momots/host/canvas";
import { toRGB } from "@momots/host/css/to-rgb";
import { toCurl, toSearchParams } from "@momots/host/fetch";
import { projection } from "@momots/host/fingerprint";
import { isCSSStyleRule } from "@momots/host/guard/is-css-style-rule";
import { isMobile } from "@momots/host/guard/is-mobile";
import { PersistentOutbox } from "@momots/host/persistent";
import { Storagefy } from "@momots/host/storage";
```

`toCurl` emits FormData text with `--form-string` and file parts with `-F`.
Binary bodies use `--data-binary` with a local file reference: `File` uses its
name, while unnamed Blob, ArrayBuffer, views, and text containing NUL use
`./body.bin`. Save the corresponding bytes before running the command;
`toCurl` does not write files. For a view, save only its byte offset/length
range. Shared buffers and streams are rejected.

## Design

`@momots/host` contains browser, DOM, Canvas, Fetch, storage, CSS, and
runtime helpers. Environment-agnostic primitives belong in `@momots/core`;
request orchestration belongs in `@momots/drive`.
