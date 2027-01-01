/*
 * Property-based checks: random inputs against a model written from the README,
 * never from the implementation. A failure prints a seed and a path; pass both
 * to `fc.assert` to replay it.
 *
 * `fc.assert` returns a promise even for synchronous properties. Without the
 * `await`, a failing property passes.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import * as fc from "fast-check";
import { autoUpdate, reposition, repositionAt } from "../src/floating.js";

const numRuns = Number(process.env.FC_RUNS) || 500;

/* ---------- Geometry ---------- */

const VIEWPORT = { x: 0, y: 0, width: 400, height: 300 };
const SCOPE = { x: 20, y: 10, width: 360, height: 280 };
/* Pinch-zoomed: a smaller window, offset inside the layout viewport. */
const ZOOMED = { x: 30, y: 40, width: 300, height: 200 };

const toRect = ({ x, y, width, height }) => ({
  ...{ x, y, width, height },
  ...{ left: x, top: y, right: x + width, bottom: y + height },
});

function createDocument(dir = "ltr", visual = undefined) {
  const { width, height } = VIEWPORT;
  const defaultView = {
    Element: class {},
    DOMRect: class {
      constructor(x, y, w, h) {
        Object.assign(this, toRect({ x, y, width: w, height: h }));
      }
    },
    getComputedStyle: () => ({ direction: dir }),
    innerWidth: width,
    innerHeight: height,
    visualViewport: visual && {
      offsetLeft: visual.x,
      offsetTop: visual.y,
      width: visual.width,
      height: visual.height,
    },
  };
  const documentElement = { clientWidth: width, clientHeight: height, offsetWidth: width };
  return { defaultView, documentElement };
}

/* With a `cap`, sized by the README recipe: min(cap, var(--available-height, cap)). */
function createFloating(ownerDocument, { width, height, cap }) {
  const vars = new Map();
  const style = {
    getPropertyValue: (name) => vars.get(name) ?? "",
    setProperty: (name, value) => vars.set(name, value),
  };
  const limit = () => Math.min(cap, Number.parseFloat(vars.get("--available-height") ?? cap));
  return {
    ownerDocument,
    style,
    dataset: {},
    checkVisibility: () => true,
    offsetWidth: width,
    get offsetHeight() {
      return cap === undefined ? height : Math.min(height, limit());
    },
    /* Only read for a side that rounds to zero. */
    getBoundingClientRect() {
      return toRect({ x: 0, y: 0, width, height: this.offsetHeight });
    },
  };
}

const isVertical = (side) => side === "top" || side === "bottom";
const end = (box, axis) => (axis === "x" ? box.x + box.width : box.y + box.height);

/* `lines` are the client rects of the reference: one per line of an inline one. */
function expectedPosition(lines, floating, boundary, options, rtl) {
  const { distance, shiftPadding: padding, shift, flip } = options;
  const [preferred, preferredAlign] = options.placement.split("-");
  const length = { x: floating.width, y: floating.height };
  const lineFor = (side) => (side === "bottom" ? lines[lines.length - 1] : lines[0]);

  const at = (side, align) => {
    const reference = lineFor(side);
    const left = reference.x;
    const right = end(reference, "x");
    const top = reference.y;
    const bottom = end(reference, "y");
    if (isVertical(side)) {
      const y = side === "top" ? top - distance - length.y : bottom + distance;
      if (!align) return { x: (left + right - length.x) / 2, y };
      return { x: (align === "start") !== rtl ? left : right - length.x, y };
    }
    const x = side === "left" ? left - distance - length.x : right + distance;
    if (!align) return { x, y: (top + bottom - length.y) / 2 };
    return { x, y: align === "start" ? top : bottom - length.y };
  };

  const overflow = (position, axis) =>
    Math.max(0, boundary[axis] + padding - position) +
    Math.max(0, position + length[axis] - end(boundary, axis) + padding);

  const shifted = (position, axis) => {
    if (!shift) return position;
    const size = length[axis];
    const room = end(boundary, axis) - boundary[axis];
    const kept = size <= room - 2 * padding ? padding : 0;
    const low = boundary[axis] + kept;
    if (size >= room || position < low) return low;
    const high = end(boundary, axis) - kept - size;
    return position > high ? high : position;
  };

  const cost = (side) => {
    const position = at(side, preferredAlign);
    const [main, cross] = isVertical(side) ? ["y", "x"] : ["x", "y"];
    const mainOverflow = overflow(position[main], main);
    return {
      main: mainOverflow,
      total: mainOverflow + overflow(shifted(position[cross], cross), cross),
    };
  };

  const candidates = [preferred];
  if (flip && cost(preferred).main > 0) {
    candidates.push({ top: "bottom", bottom: "top", left: "right", right: "left" }[preferred]);
    if (!isVertical(preferred) && candidates.every((side) => cost(side).main > 0)) {
      candidates.push("top", "bottom");
    }
  }
  const side = candidates.reduce((a, b) => (cost(b).total < cost(a).total ? b : a));

  let align = preferredAlign;
  let position = at(side, align);
  if (isVertical(side) && align && shift) {
    const other = align === "start" ? "end" : "start";
    if (overflow(at(side, other).x, "x") < overflow(position.x, "x")) {
      align = other;
      position = at(side, other);
    }
  }
  const cross = isVertical(side) ? "x" : "y";
  position = { ...position, [cross]: shifted(position[cross], cross) };

  const reference = lineFor(side);
  const room = {
    top: reference.y - boundary.y - distance - padding,
    bottom: end(boundary, "y") - end(reference, "y") - distance - padding,
  };
  const percent = (axis, size) =>
    Math.min(
      100,
      Math.max(0, ((reference[axis] + reference[size] / 2 - position[axis]) / length[axis]) * 100),
    );
  return {
    placement: align ? `${side}-${align}` : side,
    ...position,
    availableHeight: Math.max(0, room[side] ?? boundary.height - 2 * padding),
    arrowX: percent("x", "width"),
    arrowY: percent("y", "height"),
  };
}

function assertPosition(floating, expected) {
  const actual = {
    placement: floating.dataset.placement,
    x: Number.parseFloat(floating.style.left),
    y: Number.parseFloat(floating.style.top),
    availableHeight: Number.parseFloat(floating.style.getPropertyValue("--available-height")),
    arrowX: Number.parseFloat(floating.style.getPropertyValue("--arrow-x")),
    arrowY: Number.parseFloat(floating.style.getPropertyValue("--arrow-y")),
  };
  assert.equal(actual.placement, expected.placement);
  for (const key of ["x", "y", "availableHeight", "arrowX", "arrowY"]) {
    /* Arrows are percentages: noise weighs more on a tiny box. */
    assert.ok(
      Math.abs(actual[key] - expected[key]) < (key.startsWith("arrow") ? 0.05 : 0.001),
      `${key}: ${actual[key]} instead of ${expected[key]}`,
    );
  }
}

const integer = (min, max) => fc.integer({ min, max });
/* Layout snaps to 1/64px at the finest. These sums are exact, so ties are real. */
const length = (min, max) =>
  fc.oneof(
    integer(min, max),
    integer(min * 64, max * 64).map((value) => value / 64),
  );
const center = (rect) => ({
  ...rect,
  x: (VIEWPORT.width - rect.width) / 2,
  y: (VIEWPORT.height - rect.height) / 2,
});
const offCenter = fc.record({
  x: length(-60, 460),
  y: length(-60, 360),
  width: length(0, 200),
  height: length(0, 120),
});
/* A centered reference leaves equal room on opposite sides. */
const anyReference = fc.oneof(offCenter, offCenter.map(center));
/* What a transform adds to a rect, which must not change any decision. */
const anyNoise = fc.oneof(fc.constant(0), fc.double({ min: -1e-4, max: 1e-4, noNaN: true }));
const withNoise = (rect, noise) => ({
  x: rect.x + noise,
  y: rect.y + noise,
  width: rect.width + Math.abs(noise),
  height: rect.height + Math.abs(noise),
});
const anySize = fc.record({ width: integer(1, 500), height: integer(1, 400) });
const anyOptions = fc.record({
  placement: fc.constantFrom(
    ...["top", "right", "bottom", "left"].flatMap((side) => [side, `${side}-start`, `${side}-end`]),
  ),
  distance: integer(-5, 30),
  shiftPadding: integer(0, 20),
  flip: fc.boolean(),
  shift: fc.boolean(),
});
const touches = (rect, boundary) =>
  end(rect, "x") >= boundary.x &&
  rect.x <= end(boundary, "x") &&
  end(rect, "y") >= boundary.y &&
  rect.y <= end(boundary, "y");

test("property: reposition follows the documented placement rules", async () => {
  await fc.assert(
    fc.property(
      fc.array(anyReference, { minLength: 1, maxLength: 3 }),
      anyNoise,
      anySize,
      anyOptions,
      fc.boolean(),
      fc.constantFrom(VIEWPORT, ZOOMED, SCOPE),
      (lines, noise, size, options, rtl, boundary) => {
        const measured = lines.map((line) => withNoise(line, noise));
        const visible = measured.some((line) => touches(line, boundary));
        /* Noise may decide whether a reference still touches the very edge. */
        if (visible !== lines.some((line) => touches(line, boundary))) return;

        const ownerDocument = createDocument("ltr", boundary === ZOOMED ? ZOOMED : undefined);
        const floating = createFloating(ownerDocument, size);
        const reference = {
          ownerDocument,
          dir: rtl ? "rtl" : "ltr",
          getClientRects: () => measured.map(toRect),
        };
        const scope =
          boundary === SCOPE ? { getBoundingClientRect: () => toRect(SCOPE) } : undefined;

        assert.equal(reposition(reference, floating, { ...options, scope }), visible);
        if (visible) {
          assertPosition(floating, expectedPosition(lines, size, boundary, options, rtl));
        } else {
          assert.deepEqual(floating.dataset, {});
        }
      },
    ),
    { numRuns },
  );
});

test("property: repositionAt follows the same rules from a point", async () => {
  await fc.assert(
    fc.property(
      integer(-5, 405),
      integer(-5, 305),
      anySize,
      anyOptions,
      fc.boolean(),
      (x, y, size, options, rtl) => {
        const floating = createFloating(createDocument(rtl ? "rtl" : "ltr"), size);
        const point = { x, y, width: 0, height: 0 };
        const visible = touches(point, VIEWPORT);
        assert.equal(repositionAt(x, y, floating, options), visible);
        if (visible) {
          assertPosition(floating, expectedPosition([point], size, VIEWPORT, options, rtl));
        }
      },
    ),
    { numRuns },
  );
});

test("property: one call settles a surface sized by --available-height", async () => {
  await fc.assert(
    fc.property(
      anyReference,
      fc.record({ width: integer(1, 300), height: integer(20, 500), cap: integer(40, 500) }),
      anyOptions,
      (rect, size, options) => {
        const ownerDocument = createDocument();
        const floating = createFloating(ownerDocument, size);
        const reference = { ownerDocument, getClientRects: () => [toRect(rect)] };
        if (!reposition(reference, floating, options)) return;

        /* Whatever side won, the final box sits at `distance` from the reference. */
        const x = Number.parseFloat(floating.style.left);
        const y = Number.parseFloat(floating.style.top);
        const gaps = {
          top: rect.y - (y + floating.offsetHeight),
          bottom: y - end(rect, "y"),
          left: rect.x - (x + size.width),
          right: x - end(rect, "x"),
        };
        assert.equal(gaps[floating.dataset.placement.split("-")[0]], options.distance);
      },
    ),
    { numRuns },
  );
});

/* ---------- Tracking ---------- */

/* As in the DOM, removing a listener takes the same `capture` it was added with. */
function createTarget() {
  const listeners = new Map();
  const keyOf = (type, options) => `${type}:${Boolean(options?.capture)}`;
  return {
    addEventListener: (type, listener, options) => listeners.set(keyOf(type, options), listener),
    removeEventListener: (type, listener, options) => {
      const key = keyOf(type, options);
      if (listeners.get(key) === listener) listeners.delete(key);
    },
    fire(type) {
      for (const [key, listener] of [...listeners]) {
        if (key.startsWith(`${type}:`)) listener({ type });
      }
    },
    get size() {
      return listeners.size;
    },
  };
}

/* A document whose frames run like a browser's: animation callbacks first, then
 * ResizeObserver deliveries for every size that differs from the last reported. */
function createWorld() {
  const win = createTarget();
  const visualViewport = createTarget();
  const doc = createTarget();
  const observers = new Set();
  const errors = [];
  let frames = [];

  class ResizeObserver {
    targets = new Map();
    constructor(callback) {
      this.callback = callback;
      observers.add(this);
    }
    observe(element) {
      this.targets.set(element, null);
    }
    disconnect() {
      this.targets.clear();
      observers.delete(this);
    }
  }

  Object.assign(win, {
    ResizeObserver,
    visualViewport,
    requestAnimationFrame: (callback) => frames.push(callback),
    reportError: (error) => errors.push(error),
  });
  doc.defaultView = win;

  return {
    doc,
    win,
    visualViewport,
    observers,
    errors,
    listenerCount: () => win.size + visualViewport.size + doc.size,
    frame() {
      const due = frames;
      frames = [];
      for (const callback of due) callback();
      for (const observer of [...observers]) {
        const entries = [];
        for (const [target, reported] of observer.targets) {
          if (reported === target.height) continue;
          observer.targets.set(target, target.height);
          entries.push({ target });
        }
        if (entries.length) observer.callback(entries);
      }
    },
  };
}

const PRIORITY = { scroll: 0, resize: 1, "element-resize": 2 };
const CALLBACK_FAILURE = new Error("callback failure");
const ELEMENTS = 3;
const anyElement = fc.nat(ELEMENTS - 1);
/* Thirds: several heights share one rounded `offsetHeight`. */
const anyHeight = integer(0, 9).map((value) => value / 3);
const anyAction = fc.oneof(
  fc.record({
    type: fc.constant("subscribe"),
    reference: fc.option(anyElement),
    floating: anyElement,
    behavior: fc.constantFrom("none", "none", "throw", "stop-self", "stop-others", "grow"),
  }),
  fc.record({ type: fc.constant("stop"), index: fc.nat(4) }),
  fc.record({ type: fc.constant("size"), element: anyElement, height: anyHeight }),
  fc.record({ type: fc.constant("detach"), element: anyElement }),
  fc.record({
    type: fc.constantFrom("scroll", "viewport-scroll", "resize", "viewport-resize"),
  }),
  fc.record({ type: fc.constant("frame") }),
  fc.record({ type: fc.constant("frame") }),
);

test("property: autoUpdate loses no change and invents none", async () => {
  await fc.assert(
    fc.property(fc.array(anyAction, { maxLength: 30 }), (actions) => {
      const world = createWorld();
      const elements = Array.from({ length: ELEMENTS }, () => ({
        ownerDocument: world.doc,
        isConnected: true,
        offsetWidth: 10,
        height: 1,
        get offsetHeight() {
          return Math.round(this.height);
        },
        getBoundingClientRect() {
          return { width: this.offsetWidth, height: this.height };
        },
      }));
      const subscriptions = [];
      let frame = 0;
      let grown = 100;

      const resize = (element, height) => {
        if (element.height === height) return;
        element.height = height;
        for (const sub of subscriptions) {
          if (sub.reference === element || sub.floating === element) sub.resizedAt = frame;
        }
      };
      const notify = (target, type) => {
        for (const sub of subscriptions) sub.expected = Math.max(sub.expected, PRIORITY[type]);
        target.fire(type);
      };

      const subscribe = ({ reference, floating, behavior }) => {
        const sub = {
          reference: reference === null ? null : elements[reference],
          floating: elements[floating],
          active: true,
          expected: -1,
          resizedAt: Number.NEGATIVE_INFINITY,
          calledAt: -1,
          /* Positioning reads the exact reference and the layout size of the surface. */
          heights: () => [sub.reference?.height, sub.floating.offsetHeight],
        };
        sub.seen = sub.heights();
        const cleanup = autoUpdate(sub.reference, sub.floating, ({ type }) => {
          assert.ok(sub.active, "called after cleanup");
          assert.ok(sub.floating.isConnected, "called for a disconnected surface");
          assert.notEqual(sub.calledAt, frame, "called twice in a frame");
          /* A resize is observed at the end of the next frame and reported in the
           * one after, even if another cause already had it repositioned. */
          if (type === "element-resize") assert.ok(frame - sub.resizedAt <= 2, "no size changed");
          else assert.equal(PRIORITY[type], sub.expected, `unexpected ${type}`);
          sub.calledAt = frame;
          sub.expected = -1;
          sub.seen = sub.heights();

          if (behavior === "throw") throw CALLBACK_FAILURE;
          if (behavior === "stop-self") sub.stop();
          if (behavior === "stop-others") {
            for (const other of subscriptions) if (other !== sub) other.stop();
          }
          /* Always a new height: going back to the last one ResizeObserver
           * reported within a frame is invisible to it, hence to autoUpdate. */
          if (behavior === "grow" && grown < 103) resize(sub.floating, ++grown);
        });
        sub.stop = () => {
          sub.active = false;
          cleanup();
        };
        subscriptions.push(sub);
      };

      const run = {
        subscribe,
        stop: ({ index }) => subscriptions[index]?.stop(),
        size: ({ element, height }) => resize(elements[element], height),
        detach: ({ element }) => {
          elements[element].isConnected = false;
        },
        scroll: () => notify(world.doc, "scroll"),
        "viewport-scroll": () => notify(world.visualViewport, "scroll"),
        resize: () => notify(world.win, "resize"),
        "viewport-resize": () => notify(world.visualViewport, "resize"),
        frame: () => {
          frame += 1;
          world.frame();
        },
      };
      for (const action of actions) run[action.type](action);
      for (let i = 0; i < 8; i += 1) run.frame();

      /* autoUpdate isolates its callbacks, including the assertions in them. */
      for (const error of world.errors) if (error !== CALLBACK_FAILURE) throw error;

      const active = subscriptions.filter((sub) => sub.active);
      for (const sub of active) {
        if (!sub.floating.isConnected) continue;
        assert.equal(sub.expected, -1, "lost a scroll or a resize");
        assert.deepEqual(sub.seen, sub.heights(), "lost an element resize");
      }
      assert.equal(world.listenerCount(), active.length ? 4 : 0);
      assert.equal(world.observers.size, active.length);
    }),
    { numRuns },
  );
});
