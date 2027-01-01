# @lekoala/floating

Small positioning engine for menus, tooltips, and other floating surfaces.
Single file, zero runtime dependencies, ES2022 ESM, SSR-safe import.

Consumers own sizing, visibility, positioning mode, and lifecycle.

## Install

```sh
npm install @lekoala/floating
```

## Usage

```js
import { autoUpdate, reposition } from "@lekoala/floating";

const anchor = document.querySelector("#anchor");
const popup = document.querySelector("#popup");
popup.style.position = "fixed";

function update() {
  reposition(anchor, popup, { placement: "bottom-start", distance: 4 });
}

// Open the surface before measuring it.
update();
const stop = autoUpdate(anchor, popup, update);

// On close:
stop();
```

For native popovers, reset the default positioning styles:

```css
[popover] {
  position: fixed;
  inset: auto;
  margin: 0;
}
```

See [the Popover demo](demo/popover.html) for opening and cleanup.

Coming from `@floating-ui/dom`? See
[Migrating from Floating UI](docs/migrating-from-floating-ui.md).

## API

### `reposition(reference, floating, options?)`

Writes `left` and `top` in viewport coordinates by default. Returns `false` if the surface is
not rendered, the reference has no rect or every one of its rects is outside the
boundary, or the document has no browsing context. Otherwise returns `true`.

Throws a `TypeError`, before writing anything, for an unknown `placement` or
`coordinateSpace`. Only an absent or `undefined` option takes the default; an empty
string is rejected like any other unknown value. Validate values read at runtime,
such as data attributes, where they are read.

| Option            | Default          | Behavior                                                               |
|-------------------|------------------|------------------------------------------------------------------------|
| `placement`       | `"bottom-start"` | `top`, `right`, `bottom`, `left`, optionally with `-start` or `-end`.  |
| `distance`        | `0`              | Gap from the reference in CSS pixels.                                  |
| `flip`            | `true`           | Use the opposite side if it overflows less.                            |
| `shift`           | `true`           | Clamp on the cross axis: x for top/bottom, y for left/right.           |
| `shiftPadding`    | `4`              | Boundary padding in CSS pixels for side selection and shifting.        |
| `scope`           | Visual viewport  | Optional element whose border rect replaces the viewport boundary.     |
| `coordinateSpace` | `"viewport"`     | Space the written `left`/`top` use. `"document"` adds the page scroll. |

Physical `left`/`right` stay physical in RTL. Horizontal `start`/`end` alignment
follows the reference's computed `direction`, so `dir` attributes, `dir="auto"`,
and a CSS `direction` all count. A virtual reference supplies `dir` itself.

If neither lateral side fits, the engine tries top/bottom and switches only if
that reduces overflow after shifting. Ties keep the current side.
`data-placement` reports the resolved placement, including any realignment.

Clamping drops padding when needed to fit. Oversized surfaces align to the boundary
start on the cross axis. Remaining overflow is accepted; consumers control sizing.

With the default `coordinateSpace: "viewport"`, use `position: fixed` in the top
layer or outside ancestors that establish a fixed
containing block (`transform`, `filter`, `perspective`, containment, or related
`will-change`). The engine does not set `position` or convert coordinates for these
ancestors.

### Coordinate space

Everything is measured in viewport coordinates. `coordinateSpace` only changes
what gets written.

|                      | `"viewport"` (default)          | `"document"`                                              |
|----------------------|---------------------------------|-----------------------------------------------------------|
| Written `left`/`top` | `getBoundingClientRect()` space | plus `scrollX`/`scrollY`                                  |
| Expects              | `position: fixed`               | `position: absolute` against the initial containing block |
| Page scroll          | corrected by `autoUpdate()`     | carried by the browser                                    |

Browsers scroll asynchronously: the page can move before any JavaScript runs.
A `fixed` surface waits for `autoUpdate()` and can visibly trail its reference
during touch scrolling. A surface written in document coordinates is scrolled by
the browser along with the page and stays attached without a correction.

This trades one case for another, so it is opt-in:

| Reference                        | With `"document"`                                     |
|----------------------------------|-------------------------------------------------------|
| Moves with the page              | Better: stays attached with no correction             |
| Inside a nested scroll container | Unchanged: that scroll is still `autoUpdate()` work   |
| `fixed`, or `sticky` while stuck | Worse: the surface scrolls away until the next update |

`"document"` requires the containing block to be the initial one. An open
popover qualifies: in the top layer, an absolutely positioned box resolves
against the initial containing block rather than a positioned ancestor. The
engine never looks for an offset parent and never compensates for one, so an
ordinary absolute element inside `position: relative` lands off by that
ancestor's position.

```css
.tooltip[popover] {
  position: absolute;
  inset: auto;
  margin: 0;
}
```

```js
reposition(anchor, tooltip, { placement: "top", distance: 6, coordinateSpace: "document" });
```

`autoUpdate()` is still required: flip, shift, and the available height are
re-evaluated on scroll whatever the space.

Which space suits a surface is the consumer's call. It cannot be derived from the
reference's ancestry: a `fixed` element under a `transform`ed ancestor scrolls
with the page, `sticky` is relative to its scrollport rather than the viewport,
the top layer decouples the layout chain from the DOM chain, and a closed shadow
root hides part of the flattened tree without saying so. Keep the default
`"viewport"` and opt into `"document"` for a layout you know.

[docs/coordinate-space.md](docs/coordinate-space.md) is the contract for
components built on this package: the two recipes, the four measured failures of
an automatic resolver, and what a component should expose instead. Point at it
rather than restating it.

### Sizing and arrows

The engine also writes three CSS properties:

- `--arrow-x`, `--arrow-y`: reference center within the floating box, clamped to
  `0%`–`100%` and rounded to three decimals.
- `--available-height`: space on the resolved side, excluding distance and padding.
  For left/right, this is the boundary height minus twice the padding.

A simple height cap is often enough. To limit a menu to the available space:

```css
.menu {
  overflow-y: auto;
  max-block-size: min(80vh, var(--available-height, 80vh));
}
```

If a changed height variable resizes the surface, `reposition()` corrects once,
keeping the chosen side for that call. Arbitrary CSS sizing feedback is not resolved.

The surface is measured under the limit left by the previous call. Clear it on each
opening, before positioning. Otherwise a reused surface can keep a cramped side while
the opposite one has room:

```js
menu.style.removeProperty("--available-height");
reposition(anchor, menu);
```

The engine does not clear it itself: lifting the limit to measure would reset the
scroll position inside an open surface.

For an arrow on a bottom placement:

```css
.popup[data-placement^="bottom"]::after {
  left: clamp(.7rem, var(--arrow-x, 50%), calc(100% - .7rem));
  translate: -50% -50%;
}
```

To match the reference width, set it before positioning:

```js
popup.style.inlineSize = `${anchor.getBoundingClientRect().width}px`;
reposition(anchor, popup);
```

### `repositionAt(x, y, floating, options?)`

Positions from a viewport point, with the same options and return value:

```js
repositionAt(event.clientX, event.clientY, menu, {
  placement: "right-start",
  distance: 4,
});
```

Inputs remain viewport coordinates (`clientX`/`clientY`), even with
`coordinateSpace: "document"`.

### `autoUpdate(reference, floating, callback)`

Tracks document scroll, viewport resize, visual viewport scroll/resize, and both
element sizes. Pass `null` as the reference for point positioning.

- No initial callback: position once before subscribing.
- At most one callback per subscription per frame.
- Returns an idempotent cleanup function; call it when the surface closes.
- Viewport listeners are shared per document and removed after the last cleanup.
- Each subscription owns its ResizeObserver, which watches border boxes. Its initial
  delivery is ignored unless a size changed since the subscription.

The callback receives `{ type: "scroll" | "resize" | "element-resize" }`.
Multiple causes use this priority: `element-resize` > `resize` > `scroll`.
Listen directly for events that require their own action, such as closing on scroll.

A callback that throws is reported through `reportError()` and does not prevent
the other subscriptions of the same frame from being called.

Movement without scroll or resize is not tracked. Call `reposition()` after other
layout changes your code causes. ResizeObserver does not report non-replaced inline
elements, so a reference such as a link whose lines rewrap inside a resized
container, without a viewport resize, is not detected either.

Scrolling a container inside a shadow root is not tracked, since its scroll events do
not reach the document. Listen to that scroller and call `reposition()`.

## Visibility

Open or unhide the surface before positioning. To hide an out-of-boundary surface
while keeping it measurable:

```js
popup.style.visibility = reposition(anchor, popup, { scope }) ? "visible" : "hidden";
```

## Compatibility and scope

Browser floor: Chromium 99+, Firefox 98+, Safari 15.4+. Source is not transpiled;
no polyfills are included. Without ResizeObserver, scroll and viewport tracking
still work. Popover support is separate from the engine's browser floor.

The boundary follows `visualViewport` when available, including its offsets.
Layout dimensions ignore transforms on the floating element itself.

Unsupported: CSS `zoom`, `scrollbar-gutter: stable both-edges`, and scrollbars on the
inline start edge.

Opening, dismissal, focus, animations, and Popover wiring belong to consumers.
CSS Anchor Positioning and framework adapters are outside this package's scope.

## Development

```sh
bun install
bun run check
```

JSDoc generates the TypeScript declarations. Unit tests run under Bun and Node.
`bun run test:browser` runs the real-browser checks in Chromium, Firefox, and WebKit
through Playwright. Install the browsers once with `bunx playwright install`.

Serve the repository to open the demos in a real browser:

```sh
bun run serve
```

- [Basic](demo/basic.html)
- [Popover](demo/popover.html)
- [All features](demo/index.html)
- [Scroll tracking vs Tippy](demo/vs-tippy.html)
- [Actual tooltip vs Tippy](demo/actual-vs-tippy.html)

Compare the last two demos using native touch scrolling on a mobile device.
JavaScript-driven auto-scroll may not reproduce the lag seen during touch scrolling.
