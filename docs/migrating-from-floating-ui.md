# Migrating from Floating UI

[@lekoala/floating](https://github.com/lekoala/floating) is a small, dependency-free positioning engine for menus, tooltips, comboboxes and other floating surfaces.

[Floating UI](https://floating-ui.com/) is a general-purpose positioning engine. Lekoala Floating targets applications that control their positioning environment: the consumer owns the floating element's CSS, visibility, sizing and lifecycle, while the engine handles its placement.

This guide covers common migrations from `@floating-ui/dom` to `@lekoala/floating`. It is not a drop-in replacement for Floating UI's middleware or framework packages.

## Install

```sh
npm install @lekoala/floating
```

The package is ESM (ES2022), has no runtime dependencies and is safe to import during SSR. Positioning itself requires a browser layout.

## Basic migration

A typical anchored dropdown using Floating UI:

```js
import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
} from "@floating-ui/dom";

const stop = autoUpdate(anchor, popup, async () => {
  const { x, y } = await computePosition(anchor, popup, {
    placement: "bottom-start",
    strategy: "fixed",
    middleware: [
      offset(8),
      flip({ padding: 4 }),
      shift({ padding: 4 }),
    ],
  });

  Object.assign(popup.style, {
    left: `${x}px`,
    top: `${y}px`,
  });
});

// On close:
stop();
```

With Lekoala Floating:

```js
import { autoUpdate, reposition } from "@lekoala/floating";

const update = () => reposition(anchor, popup, {
  placement: "bottom-start",
  distance: 8,
});

// Open or unhide the popup first.
update();
const stop = autoUpdate(anchor, popup, update);

// On close:
stop();
```

Both examples assume the surface is open and has CSS such as:

```css
.popup {
  position: fixed;
  inset: auto;
  margin: 0;
}
```

The differences are intentional:

- `reposition()` is synchronous and writes directly to the floating element.
- Flip and shift are enabled by default, with 4px of boundary padding.
- There is no middleware chain or asynchronous positioning result.
- `autoUpdate()` does **not** make an initial call. Position once before subscribing.
- The resolved placement is available as `popup.dataset.placement`.

The examples target the same UI behavior, not identical coordinates in every edge case.

## API mapping

| Floating UI | Lekoala Floating | Notes |
| --- | --- | --- |
| `computePosition()` | `reposition()` | Writes DOM styles; returns a boolean, not coordinates. |
| `placement` | `placement` | Same twelve placement strings; default is `bottom-start`, not `bottom`. Unknown values throw. |
| `offset(8)` | `distance: 8` | Gap along the placement axis; custom alignment/cross-axis offsets are not supported. |
| `flip()` | `flip: true` | Enabled by default; different fallback and overflow selection policy. |
| `shift()` | `shift: true` | Enabled by default; shifts across the chosen side only. |
| `flip({ padding })`, `shift({ padding })` | `shiftPadding` | One shared boundary padding; may be dropped to make a box fit. |
| `size()` | `--available-height` | CSS-based height constraint, not a general size middleware or available-width calculation. |
| `arrow()` | `--arrow-x`, `--arrow-y` | Reference center as percentages; consumers draw and constrain the arrow. |
| `inline()` | Built-in line rect selection | Uses the last client rect for bottom placements and the first for other sides. No pointer-based line selection. |
| `hide()` | `reposition()` return value | Partial equivalent only; no clipping or escaped-state middleware data. |
| Virtual reference for a point | `repositionAt(x, y, popup)` | Input coordinates remain viewport-relative. |
| Virtual reference for geometry | `VirtualReference` | Supply `ownerDocument`, `getClientRects()` and optionally `dir`, rather than the Floating UI virtual-element interface. |
| `boundary` | `scope` | Explicit element border rect replacing the viewport, not a clipping-ancestor intersection. |
| `strategy: "fixed"` | `coordinateSpace: "viewport"` | Requires a viewport-relative fixed containing block. |
| `strategy: "absolute"` (Floating UI's default) | `coordinateSpace: "document"` | Only for absolute positioning against the initial containing block. |
| `autoUpdate()` | `autoUpdate()` | Shared viewport listeners, size observers and frame-coalesced callbacks; different observation coverage. |
| Custom middleware, `autoPlacement()`, `limitShift()`, custom platforms | No direct equivalent | Use application-specific logic or keep Floating UI. |

## Recipes

The following snippets focus on positioning. Opening, dismissal, keyboard navigation, focus management and accessibility remain the consumer's responsibility.

### Dropdowns and anchored menus

Replace the offset/flip/shift middleware chain with a single options object:

```js
reposition(anchor, menu, {
  placement: "bottom-start",
  distance: 4,
  shiftPadding: 8,
});
```

Style the resolved placement if needed:

```css
.menu[data-placement^="top"] {
  transform-origin: bottom;
}

.menu[data-placement^="bottom"] {
  transform-origin: top;
}
```

Horizontal `start` and `end` follow the reference's computed direction. Physical `left` and `right` remain physical in RTL.

Flip is not a configurable list of fallback placements. The engine considers the opposite side when the preferred side overflows along its main axis. Lateral placements can also fall back to top/bottom if that reduces overflow after shifting. Ties keep the earlier candidate. Horizontal start/end realignment may occur before shifting.

To force a side but still keep the surface inside the boundary on the cross axis:

```js
reposition(anchor, menu, {
  placement: "bottom-start",
  flip: false,
});
```

Set `shift: false` as well if no cross-axis correction is wanted.

### Tooltips with arrows

Instead of an arrow middleware and a separate coordinate write, use the reference-center CSS properties emitted by the engine:

```js
reposition(anchor, tooltip, {
  placement: "top",
  distance: 8,
});
```

```css
.tooltip {
  position: fixed;
  inset: auto;
  margin: 0;
  background: #222;
  color: white;
  --arrow-size: 8px;
  --arrow-inset: 10px;
}

.tooltip::after {
  content: "";
  position: absolute;
  width: var(--arrow-size);
  height: var(--arrow-size);
  background: inherit;
  transform: translate(-50%, -50%) rotate(45deg);
  pointer-events: none;
}

.tooltip[data-placement^="top"]::after,
.tooltip[data-placement^="bottom"]::after {
  left: clamp(
    var(--arrow-inset),
    var(--arrow-x, 50%),
    calc(100% - var(--arrow-inset))
  );
}

.tooltip[data-placement^="top"]::after {
  top: 100%;
}

.tooltip[data-placement^="bottom"]::after {
  top: 0;
}

.tooltip[data-placement^="left"]::after,
.tooltip[data-placement^="right"]::after {
  top: clamp(
    var(--arrow-inset),
    var(--arrow-y, 50%),
    calc(100% - var(--arrow-inset))
  );
}

.tooltip[data-placement^="left"]::after {
  left: 100%;
}

.tooltip[data-placement^="right"]::after {
  left: 0;
}
```

The percentages are clamped to 0–100%. The CSS inset keeps the arrow away from the corners. This is not equivalent to Floating UI's arrow middleware: there is no `centerOffset` result or arrow-driven placement adjustment.

### Comboboxes and scrollable lists

A common use of `size()` is to constrain a dropdown to the available height and match the reference width.

```js
const update = () => {
  list.style.inlineSize = `${input.getBoundingClientRect().width}px`;

  return reposition(input, list, {
    placement: "bottom-start",
    distance: 4,
  });
};

// On each opening: drop the limit left by the previous one.
list.style.removeProperty("--available-height");
update();
const stop = autoUpdate(input, list, update);
```

```css
.combo-list {
  position: fixed;
  inset: auto;
  margin: 0;
  box-sizing: border-box;
  overflow-y: auto;
  max-block-size: min(20rem, var(--available-height, 20rem));
}
```

`reposition()` performs one corrective positioning pass when its new height limit changes the layout size of the surface, retaining the chosen side for that call.

The consumer still owns width, min/max sizes and overflow policy. There is no general sizing callback, no available-width variable and no iterative sizing middleware.

### Context menus and virtual points

Replace a virtual element implementing `getBoundingClientRect()` for a pointer position with `repositionAt()`:

```js
function positionContextMenu(clientX, clientY) {
  return repositionAt(clientX, clientY, menu, {
    placement: "bottom-start",
    distance: 4,
  });
}
```

Open the menu before calling this function. Pass actual viewport coordinates, typically `event.clientX` and `event.clientY`, not page or screen coordinates.

If the menu should stay at the same viewport point on resize:

```js
const { clientX, clientY } = event;
const update = () => positionContextMenu(clientX, clientY);

// After opening:
update();
const stop = autoUpdate(null, menu, update);
```

For contextual menus that should disappear when their original content scrolls away, close on the appropriate scroll event instead of relying on a fixed point to follow the content.

`placement: "right-start"` is another option when a lateral menu is wanted. It can fall back to a vertical side if neither lateral placement fits.

### Native popovers

A native popover is rendered in the browser's top layer. This is a useful way to escape ordinary ancestor clipping and containing blocks without portal or offset-parent logic.

```html
<button id="anchor" popovertarget="popup">Options</button>
<div id="popup" popover="auto">
  <button type="button">Action</button>
</div>
```

```css
#popup {
  position: fixed;
  inset: auto;
  margin: 0;
}
```

```js
import { autoUpdate, reposition } from "@lekoala/floating";

const anchor = document.querySelector("#anchor");
const popup = document.querySelector("#popup");
let stop;

function update() {
  const positioned = reposition(anchor, popup, {
    placement: "bottom-start",
    distance: 4,
  });

  popup.style.visibility = positioned ? "visible" : "hidden";
}

function cleanup() {
  stop?.();
  stop = undefined;
}

popup.addEventListener("toggle", () => {
  cleanup();

  if (popup.matches(":popover-open")) {
    update();
    stop = autoUpdate(anchor, popup, update);
  }
});
```

The UA stylesheet also gives popovers `overflow: auto`, which clips an arrow drawn outside the box. Set `overflow: visible` on a popover that uses the tooltip recipe above.

The popover example requires native Popover API support. The positioning engine itself does not.

Use `visibility: hidden` rather than `display: none` for a temporarily unpositionable surface that should remain measurable for a later update. A closed surface should be unsubscribed.

See the [Popover demo](../demo/popover.html) for a runnable example.

## Coordinate spaces and scrolling

Floating UI resolves the floating element's offset parent and converts its coordinates accordingly. Lekoala Floating deliberately does not.

Choose the coordinate space that matches the actual CSS containing block:

| Coordinate space | CSS | Written coordinates |
| --- | --- | --- |
| `"viewport"` (default) | `position: fixed` against the viewport | Viewport coordinates |
| `"document"` | `position: absolute` against the initial containing block | Viewport coordinates plus page scroll |

Keep `"viewport"` as the general-purpose default. A fixed element inside an ancestor with a transform, filter or another fixed containing block does not necessarily satisfy that contract. Move the surface to a suitable overlay root or the native top layer.

Document coordinates can be preferable for an absolute top-layer popover anchored to content that moves with the page:

```css
.tooltip[popover] {
  position: absolute;
  inset: auto;
  margin: 0;
}
```

```js
reposition(anchor, tooltip, {
  placement: "top",
  coordinateSpace: "document",
  distance: 6,
});
```

Page scrolling then carries the surface with the page, reducing visible lag on touch devices. Subscribe to `autoUpdate()` anyway to re-evaluate flip, shift and available height as the viewport changes.

Do not use document coordinates as a general substitute for Floating UI's absolute strategy. For example, an ordinary absolutely positioned child of a relatively positioned container needs local containing-block coordinates, which this engine does not compute. A fixed or stuck sticky reference may also be better served by viewport coordinates.

See [Coordinate space](coordinate-space.md) and [Mobile scroll wobble](mobile-scroll-wobble.md) for the rationale and integration trade-offs.

## Boundaries and hidden references

By default, the engine uses the visual viewport, including its offsets. To opt into a particular rectangular boundary:

```js
const update = () => {
  popup.style.visibility = reposition(anchor, popup, {
    scope: panel,
    placement: "bottom-start",
  }) ? "visible" : "hidden";
};
```

`scope` replaces the viewport boundary with the element's border rectangle. It is not an intersection with all possible clipping ancestors, nor a reference clipping or padding-box calculation.

The return value is `false` if positioning cannot be performed (e.g. the floating element is not rendered, the reference has no client rects, every reference rect is outside the boundary, or the document has no browsing context). A return value of `true` means positioning was performed, not that every pixel of the surface fits or remains visible.

The engine accepts remaining overflow when no better placement exists. Size constraints and dismissal policies belong to the consumer.

## Automatic updates

The familiar cleanup pattern is preserved, but the observation contract differs:

| Trigger | Lekoala Floating |
| --- | --- |
| Initial position | Call `reposition()` yourself before subscribing. |
| Document scroll | Tracked using a shared capture listener per document. |
| Window and visual viewport resize | Tracked. |
| Visual viewport scroll | Tracked. |
| Reference and floating size changes | Border boxes, tracked with ResizeObserver when available. The initial delivery counts only if the size changed since subscribing. |
| Movement without scroll or resize | Not tracked; update explicitly after layout changes. |
| Animation-frame tracking | No continuous animation-frame option. |

Callbacks are coalesced to at most one call per subscription per frame. The callback receives a cause: `element-resize`, `resize` or `scroll`, in that priority order.

Call the returned cleanup function when the surface closes or unmounts. Recreate the subscription when changing the actual reference or floating element.

Call your update function after application-controlled content changes that move the anchor without resizing it. This includes some inline text reflows, since ResizeObserver does not report non-replaced inline elements. If a scope resizes independently, arrange an update from the application as well.

Scrolling a container that lives inside a shadow root is not tracked: its scroll events do not reach the document listener. Listen to that scroller and call your update function.

## When not to migrate

Keep Floating UI (or use it selectively for particular surfaces) when you need:

- Arbitrary positioned containing blocks, offset-parent conversions or cross-document/iframe positioning.
- Automatic clipping-ancestor detection and richer overflow or hide data.
- General middleware composition, custom fallback sequences, custom platforms or automatic placement over an unrestricted set of candidates.
- Complex dynamic sizing, advanced arrow alignment or cross-axis tethering behavior.
- Automatic layout-shift detection and continuous tracking of animated references.
- Built-in framework adapters or Floating UI's interaction primitives.

CSS `zoom`, `scrollbar-gutter: stable both-edges` and scrollbars on the inline-start edge are unsupported in Lekoala Floating. CSS Anchor Positioning is outside its scope.

The browser floor is Chromium 99+, Firefox 98+ and Safari 15.4+. Native popovers have their own compatibility requirements.

## Migration checklist

- [ ] Replace the positioning call and remove the middleware chain.
- [ ] Open the surface before measuring it, and perform an initial update.
- [ ] Check the actual CSS containing block and reset conflicting insets and margins.
- [ ] Confirm placement, distance and overflow fallback behavior near viewport edges.
- [ ] Replace size/arrow middleware output with CSS properties or consumer logic.
- [ ] Handle false positioning results without making a subscribed surface unmeasurable.
- [ ] Verify RTL, multiline references, touch scrolling and layout changes where relevant.
- [ ] Stop subscriptions when surfaces close or unmount.
- [ ] Retain Floating UI for surfaces that need capabilities outside this engine's contract.

## Further reading

- [Lekoala Floating API and examples](../README.md)
- [Coordinate space](coordinate-space.md)
- [Mobile scroll wobble](mobile-scroll-wobble.md)
- [Floating UI: computePosition](https://floating-ui.com/docs/computePosition)
- [Floating UI: autoUpdate](https://floating-ui.com/docs/autoUpdate)

Lekoala Floating's core coordinate math is adapted from Floating UI (MIT); see [third-party notices](../THIRD_PARTY_NOTICES.md).
