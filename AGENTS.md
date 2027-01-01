# AGENTS.md

## Scope

This repository contains a small, generic floating-element positioning engine.
Keep it focused on geometry and update tracking.

Do not add component behavior such as dismissal, focus management, Popover API
wiring, sheets, backdrops, animations, or framework adapters unless the public scope
is explicitly reconsidered first.

The line that keeps this workable: the package answers how to write coordinates in
a given space, never which space an application's layout needs. Deriving that from
the reference is a heuristic the platform cannot support, and it was measured wrong
in four configurations. If a change starts needing containing-block resolution,
scrollport resolution, a top-layer test, or `:popover-open` / `closest("dialog")` /
`offsetParent`, it belongs in the consumer.

`docs/coordinate-space.md` is the normative version of that rule and the document
consumers are pointed at. Keep it in sync with any change to `coordinateSpace`,
and keep the guidance there rather than duplicating it into consumers.

## Language and compatibility

- Code, comments, documentation, tests, and commit messages are written in English.
- Source targets ES2022 and is published without transpilation.
- Do not introduce newer syntax or standard-library APIs for novelty or terseness.
- DOM/platform features are evaluated separately from the ES language target.
- Importing the package must remain SSR-safe and free of DOM/global side effects.

## API

The public API is intentionally tiny:

- `reposition(reference, floating, options?)`
- `repositionAt(x, y, floating, options?)`
- `autoUpdate(reference, floating, callback)`

Prefer improving these primitives over introducing middleware/plugin abstractions.
New public API needs a concrete use case in more than one consumer.

## Architecture invariants

- Runtime dependencies: zero.
- Positioning policy is physical side + logical alignment.
- `left` and `right` stay physical in RTL; `start`/`end` alignments follow direction.
- Consumers own width, visibility, positioning mode, lifecycle, focus, and dismissal.
- `autoUpdate()` observes both reference and floating element when ResizeObserver exists.
- Scroll/resize work is shared and frame-batched per document; size observation is per
  subscription.
- `autoUpdate()` calls back at most once per subscription per frame.
- Side selection compares overflow: the preferred side is kept unless another one
  overflows less. Nothing moves the element along the main axis of its placement.
- `reposition()` settles a size its own `--available-height` drove, in at most one
  corrective pass, pinned to the side already resolved. Adding a write that can resize
  the element means revisiting it.
- Closed surfaces should stop tracking; the package does not decide when that happens.

## Tests

Any geometry change must cover the relevant edge cases:

- preferred placement;
- flip, including the cases where flipping would overflow more and must not happen;
- shift/clamping, including boundaries the element cannot fit inside;
- arrow percentages;
- RTL;
- visual viewport;
- scoped boundary;
- point positioning;
- transformed floating elements measured by layout size;
- a size driven by `--available-height`, settled by a single call;
- reference resize and floating resize;
- cleanup, listener sharing, and listener detachment;
- the initial `ResizeObserver` delivery, which is not a resize unless the size changed
  since the subscription.

`test/properties.test.js` checks placement and tracking against a model written from the
README. Keep that model independent from the implementation, and `await` every
`fc.assert`. Use `FC_RUNS=100000` after touching either part. It runs under Bun only:
fast-check 5 does not load on Node 20, which the package supports.

Geometry that depends on a real engine belongs in `test/browser/floating.spec.js`, which
Playwright runs in Chromium, Firefox, and WebKit (`bunx playwright install` once):
the top layer and popover UA styles, `--available-height` constraining a real box,
layout size versus a painted transform, computed `direction`, size observation, the
scrollbar gutter, and tracking a real scroll.

Run `npm run check` before publishing.
