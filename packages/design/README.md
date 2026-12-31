# @momots/design

React 19.2+ interface primitives built with Base UI, Motion, and Tailwind CSS v4.

Current release: `0.1.0-alpha.4` (`alpha` tag). APIs may change between
prereleases.

## Install

React 19.2+ is the API baseline: hooks use native `useEffectEvent`. The current
release requires both `react` and `react-dom` to satisfy `^19.2.7`
(`>=19.2.7 <20.0.0`). Use matching versions of React and React DOM.

```sh
bun add @momots/design@alpha @momots/core@alpha @momots/host@beta
bun add @base-ui/react@^1.10.0 @hugeicons/core-free-icons @hugeicons/react
bun add react@^19.2.7 react-dom@^19.2.7
bun add cn cva@1.0.0-beta.12 date-fns motion remeda@2 tailwindcss type-fest@6.0.3
```

`@ncdai/react-wheel-picker`, `morphicons`, and `motion-plus` are installed by
`@momots/design`. The other runtime packages above are peers so the application
owns their versions.

## Tailwind CSS

Import Tailwind, register the package's built class names, and choose a theme
in the application's main stylesheet:

```css
@import "tailwindcss";
@import "@momots/design/tailwind.css";
@import "@momots/design/themes/neutral.css";
```

The `tailwind.css` entry contains only a Tailwind `@source` directive. It does
not add component styles by itself. Apply the selected theme class around the
application:

```tsx
import { Button } from '@momots/design/components/button';

export function App() {
  return (
    <main className='theme-neutral'>
      <Button>Continue</Button>
    </main>
  );
}
```

Import the picker stylesheet when using `PickerCore`, `PickerDate`, or
`PickerTime`:

```css
@import "@momots/design/picker.css";
```

## Motion themes

The Motion UI theme source (`@motion/ui-theme`) is included in the
`@momots/design/motion` entry. It uses the existing `motion` peer dependency;
there is no additional npm package to install. Components share its defaults
even without a provider. To tune the application, define a theme once and pass
it through React context:

```tsx
import { defineTheme, MotionUIThemeProvider } from '@momots/design/motion';

const motionTheme = defineTheme({
  transitions: { ui: { stiffness: 350, damping: 35 } },
  reducedMotion: 'calm',
});

export function App() {
  return (
    <MotionUIThemeProvider theme={motionTheme}>
      <YourApp />
    </MotionUIThemeProvider>
  );
}
```

`defineTheme` merges partial configuration over the bundled defaults. The
presets are `snap` (feedback), `ui` (controls), `gentle` (large surfaces),
`lively` (expressive effects), and `ambient` (loops). Motion-driven momo
components and imperative animations consume these tokens. Explicit
component animation props override the defaults during full motion.

When the visitor prefers reduced motion, `calm` keeps opacity fades and makes
spatial changes immediate; `off` makes all managed changes immediate. These
policies take precedence over transition overrides for momo's managed targets.
Custom `animate`, `variants`, and `render` content remain the caller's
responsibility. Decorative loops stop in both modes. Providers replace the
whole resolved theme; use
`defineTheme` to construct it before rendering.

Visual CSS themes remain independent. Base UI's Drawer/Sheet and CSS-only
feedback keep their existing transitions. The exported `themeToCssVars` helper
can generate CSS variables for an application's own CSS; the provider does not
inject global styles or rewrite CSS animations.

The source was obtained from the official Motion+ MCP and adapted to momo's
module layout. See the [Motion UI setup guide](https://motion.dev/ui/install).

## Entry points

Use `Icon` for stroke-based icon data. Changing `icon` morphs the existing SVG
with the motion theme's `snap` spring; the first render is static and reduced
motion switches immediately. No additional provider or animation setup is
required. Loading indicators use `Spinner`; pass `icon={loading ? undefined : ResultIcon}`
to morph from the current loading arc to a result. Both components share the
themed morph driver and default `strokeWidth={1.8}`. Removing `icon` starts a new
loading cycle; `morph={false}` skips shape transitions.

```tsx
import { CheckmarkCircle02Icon, Copy01Icon } from '@hugeicons/core-free-icons';
import { Icon } from '@momots/design/components/icon';

<Icon icon={copied ? CheckmarkCircle02Icon : Copy01Icon} />;
```

`Icon` accepts SVG node data or a path string, with `size`, `strokeWidth`,
`color`, native SVG props/ref, and an optional accessible `label`. Use
`morph={false}` to disable transitions. Filled, multicolor, and transformed
artwork should keep its original renderer.

`Skeleton` reserves the final layout of content that has not arrived yet:
`variant` is `shimmer`, `pulse` or `solid`, `shape` picks a themed corner
radius, and `SkeletonText` renders `lines` rows at the host's line height with
an optional short final line. Both are `aria-hidden` by default and fall back
to a static frame under reduced motion; put `aria-busy` on the element that
owns the data.

```tsx
import {
  Skeleton,
  SkeletonReveal,
  SkeletonText,
} from '@momots/design/components/skeleton';

<Skeleton shape='circle' className='size-14' />;
<SkeletonText lines={2} lastLineRatio={0.5} className='text-momo-body-sm' />;
```

The root entry exports the supported components, hooks, shared types,
and Tailwind helpers. Focused entry points are also available:

```ts
import { Drawer } from '@momots/design/components/drawer';
import { Section } from '@momots/design/components/section';
import { Combobox } from '@momots/design/components/combobox';
import { ContextMenu } from '@momots/design/components/context-menu';
import { Menu, MenuItem } from '@momots/design/components/menu';
import { Highlight } from '@momots/design/components/highlight';
import { Ripples } from '@momots/design/components/ripples';
import {
  Skeleton,
  SkeletonReveal,
  SkeletonText,
} from '@momots/design/components/skeleton';
import { Tooltip, TooltipProvider } from '@momots/design/components/tooltip';
import {
  useAutoSize,
  useControllableValue,
  useHighlightLayer,
  useIsBreakpoint,
  useMergedRefs,
  usePrevious,
  useResize,
} from '@momots/design/hooks';
import type { ControlOption } from '@momots/design/shared';
import { cx } from '@momots/design/tailwind';
```

JavaScript entry points are ESM React Client Components. Type declarations are
validated with TypeScript's `Bundler` and `NodeNext` module resolution modes.

Measurement and interaction hooks live in `hooks`; visual effect components
such as `Highlight` and `Ripples` live in `components`. Import `useAutoSize`,
`useHighlightLayer`, `useHighlightRegistrar`, and `useHighlightTrigger` from
`@momots/design/hooks`.

`useIsBreakpoint` subscribes to viewport widths (`min` and `max` both include
the breakpoint, like native CSS), with a shared `serverMatches` fallback for
SSR and initial hydration. `useMergedRefs` composes object and callback refs
while preserving callback cleanup functions. Both also have individual entry points at
`@momots/design/hooks/use-is-breakpoint` and
`@momots/design/hooks/use-merged-refs`.

`useResize` observes an element's layout border box; `usePrevious` reads the
value recorded by the most recent completed effect. See their hook pages for
measurement constraints and render timing.

`useStoragefy` subscribes to a synchronous `Storagefy` item and returns its
deeply readonly value or `null`, plus an event-handler-safe setter. Functional
updates read the latest deeply readonly stored value; `null` removes the item.
The former `initial` option is removed:
apply display defaults with `value ?? fallback`. SSR and initial hydration use
an isolated empty `MemoryStorage`, then the client reads the configured storage.
It also supports `@momots/design/hooks/use-storagefy` as an individual entry.

Full component and theme documentation lives in the
[Momo documentation](https://github.com/momojs/momo/tree/main/website/content/docs/design).

## Development checks

```sh
# All checks: types, independent logic/SSR, then browser component tests.
bun run --filter './packages/design' test

# Run one layer independently.
bun run --filter './packages/design' test:unit
bun run --filter './packages/design' typecheck:spec
bun run --filter './packages/design' test:browser
```

Browser tests use Playwright Test and live beside the corresponding source as
`*.spec.ts`. The root `playwright.config.ts` runs Chromium and WebKit with a
fresh BrowserContext and Page for each case. Install the browsers once from
the repository root:

```sh
bunx playwright install chromium webkit
```

Playwright runs tests in Node.js and starts `packages/design/playwright.server.ts`
with Bun. That server builds the browser entries, compiles Tailwind and theme
styles, and prepares SSR markup. `playwright.fixture.ts` supplies the shared
page setup; browser entry files named `*.fixture.tsx` live beside the source.
Component and hook tests exercise real React commits and browser DOM, including
transitions, layout effects, Suspense, and StrictMode.

Independent logic and server-rendering checks use `bun:test` in source-adjacent
`*.test.ts` files. Bun's test configuration excludes `*.spec.ts`; Playwright
collects those files. There is no separate test directory. Hook type contracts
are compile-only and checked by `typecheck:spec`; they do not invoke hooks
outside React. `prepack` runs the full test command after building.
