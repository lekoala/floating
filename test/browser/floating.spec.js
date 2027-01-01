/*
 * Real-browser checks, run in Chromium, Firefox and WebKit through Playwright.
 *
 * The happy-dom suite proves the arithmetic against synthetic rects. These
 * cases prove what only a real engine can answer: the top layer and the popover
 * UA styles, `--available-height` actually constraining a box, layout size
 * versus a painted transform, computed `direction`, size observation, the
 * scrollbar gutter, and tracking a real scroll.
 */

import { expect, test } from "@playwright/test";

const VIEWPORT = { width: 900, height: 700 };

let page;

test.beforeEach(async ({ page: testPage }) => {
  page = testPage;
  await page.goto("/test/fixtures/browser.html");
});

/* Runs `body` as an async function body inside the page and returns its value.
 * Every case starts from a fresh page. */
function run(body) {
  return page.evaluate(`(async () => {
    const { reposition, repositionAt, autoUpdate } = window.floating;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const el = (tag, css, parent = document.body) => {
      const node = document.createElement(tag);
      node.style.cssText = css;
      parent.append(node);
      return node;
    };
    // Drain the viewport events of the page load before a new subscription can
    // mistake them for changes to its own fixture.
    await frame();
    ${body}
  })()`);
}

test("a native popover is positioned by the written coordinates", async () => {
  const result = await run(`
      const anchor = el("button", "position:absolute; left:120px; top:180px; width:140px; height:34px; margin:0");
      const panel = document.createElement("div");
      panel.setAttribute("popover", "");
      // The recipe from demo/popover.html: undo the centering UA styles.
      panel.style.cssText = "position:fixed; inset:auto; margin:0; border:0; padding:0; width:220px; height:90px";
      document.body.append(panel);
      panel.showPopover();

      const ok = reposition(anchor, panel, { placement: "bottom-start", distance: 6 });
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const open = panel.matches(":popover-open");
      panel.hidePopover();
      return {
        ok,
        open,
        placement: panel.dataset.placement,
        left: p.left - a.left,
        gap: p.top - a.bottom,
        width: p.width,
      };
    `);

  expect(result.ok).toBe(true);
  expect(result.open).toBe(true);
  expect(result.placement).toBe("bottom-start");
  expect(result.left).toBeCloseTo(0, 1);
  expect(result.gap).toBeCloseTo(6, 1);
  expect(result.width).toBeCloseTo(220, 1);
});

test("an unstyled popover is centered by the UA and needs the demo reset", async () => {
  const result = await run(`
      const anchor = el("button", "position:absolute; left:120px; top:180px; width:140px; height:34px; margin:0");
      const panel = document.createElement("div");
      panel.setAttribute("popover", "");
      panel.style.cssText = "width:220px; height:90px";
      document.body.append(panel);
      panel.showPopover();

      const applied = getComputedStyle(panel);
      const styles = { inset: applied.insetBlockStart, margin: applied.marginBlockStart };
      reposition(anchor, panel, { placement: "bottom-start", distance: 6 });
      const gap = panel.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom;
      panel.hidePopover();
      return { ...styles, gap };
    `);

  // Documents why the reset exists: `inset` and `margin` outrank left/top.
  expect(result.inset).not.toBe("auto");
  expect(result.margin).not.toBe("0px");
  expect(Math.abs(result.gap - 6)).toBeGreaterThan(1);
});

test("--available-height constrains a real box once the CSS has applied", async () => {
  const result = await run(`
      // Only 188px of room above, so the available height outranks the 20rem cap.
      const anchor = el("button", "position:absolute; left:60px; top:200px; width:140px; height:32px; margin:0");
      const panel = el(
        "div",
        "position:fixed; inset:auto; margin:0; width:220px; overflow-y:auto;" +
          " max-block-size: min(20rem, var(--available-height, 20rem))",
      );
      for (let i = 0; i < 60; i += 1) {
        el("div", "height:24px", panel).textContent = "row " + i;
      }

      const options = { placement: "top", distance: 8, flip: false };
      // A single call: reposition settles the size it drove itself.
      reposition(anchor, panel, options);
      const constrained = panel.getBoundingClientRect().height;

      const p = panel.getBoundingClientRect();
      const available = Number.parseFloat(
        getComputedStyle(panel).getPropertyValue("--available-height"),
      );
      return {
        available,
        constrained,
        height: p.height,
        top: p.top,
        bottom: p.bottom,
        gap: anchor.getBoundingClientRect().top - p.bottom,
        scrollable: panel.scrollHeight > panel.clientHeight,
      };
    `);

  expect(result.constrained).toBeCloseTo(result.available, 0);
  expect(result.height).toBeCloseTo(result.available, 0);
  expect(result.scrollable).toBe(true);
  expect(result.top).toBeGreaterThanOrEqual(0);
  expect(result.bottom).toBeLessThanOrEqual(VIEWPORT.height);
  expect(result.gap).toBeCloseTo(8, 1);
});

test("the documented flow settles a CSS-constrained surface on its own", async () => {
  const result = await run(`
      const anchor = el("button", "position:absolute; left:60px; top:200px; width:140px; height:32px; margin:0");
      const panel = el(
        "div",
        "position:fixed; inset:auto; margin:0; width:220px; overflow-y:auto;" +
          " max-block-size: min(20rem, var(--available-height, 20rem))",
      );
      for (let i = 0; i < 60; i += 1) {
        el("div", "height:24px", panel).textContent = "row " + i;
      }

      const options = { placement: "top", distance: 8, flip: false };
      const updates = [];
      // Exactly what the README prescribes: position once, then track.
      reposition(anchor, panel, options);
      const stop = autoUpdate(anchor, panel, (detail) => {
        updates.push(detail.type);
        reposition(anchor, panel, options);
      });

      await frame();
      await sleep(60);
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      stop();
      return { gap: a.top - p.bottom, top: p.top, height: p.height, updates };
    `);

  // The surface is already correct before the tracker ever fires: the initial
  // ResizeObserver delivery is not a change, and there is none to catch up on.
  expect(result.gap).toBeCloseTo(8, 1);
  expect(result.top).toBeCloseTo(4, 1);
  expect(result.height).toBeCloseTo(188, 1);
  expect(result.updates).toEqual([]);
});

test("a transformed floating element is positioned by its layout box", async () => {
  const result = await run(`
      const anchor = el("button", "position:absolute; left:200px; top:200px; width:100px; height:30px; margin:0");
      const plain = el("div", "position:fixed; inset:auto; margin:0; width:200px; height:80px");
      const scaled = el("div", "position:fixed; inset:auto; margin:0; width:200px; height:80px; transform:scale(.5)");

      const options = { placement: "bottom-start", distance: 8 };
      reposition(anchor, plain, options);
      reposition(anchor, scaled, options);
      return {
        plain: { left: plain.style.left, top: plain.style.top },
        scaled: { left: scaled.style.left, top: scaled.style.top },
        painted: scaled.getBoundingClientRect().width,
      };
    `);

  expect(result.scaled).toEqual(result.plain);
  expect(result.painted).toBeCloseTo(100, 1);
});

test("start alignment follows a real :dir(rtl) subtree", async () => {
  const result = await run(`
      const wrapper = el("div", "position:absolute; left:300px; top:120px");
      wrapper.dir = "rtl";
      const anchor = el("button", "display:block; width:100px; height:30px; margin:0", wrapper);
      const panel = el("div", "position:fixed; inset:auto; margin:0; width:200px; height:60px");

      reposition(anchor, panel, { placement: "bottom-start" });
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      return {
        supported: CSS.supports("selector(:dir(rtl))"),
        matches: anchor.matches(":dir(rtl)"),
        rightDelta: p.right - a.right,
      };
    `);

  expect(result.supported).toBe(true);
  expect(result.matches).toBe(true);
  // `start` is the right edge in RTL, so both right edges line up.
  expect(result.rightDelta).toBeCloseTo(0, 1);
});

test("start alignment follows CSS direction, not only :dir(rtl)", async () => {
  const result = await run(`
      const wrapper = el("div", "position:absolute; left:300px; top:120px; direction:rtl");
      const anchor = el("button", "display:block; width:100px; height:30px; margin:0", wrapper);
      const panel = el("div", "position:fixed; inset:auto; margin:0; width:200px; height:60px");

      reposition(anchor, panel, { placement: "bottom-start" });
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      return {
        direction: getComputedStyle(anchor).direction,
        matches: anchor.matches(":dir(rtl)"),
        rightDelta: p.right - a.right,
      };
    `);

  expect(result.direction).toBe("rtl");
  // No dir attribute: :dir(rtl) stays false, yet `start` must still be the right edge.
  expect(result.matches).toBe(false);
  expect(result.rightDelta).toBeCloseTo(0, 1);
});

test("the preferred side flips against the real viewport", async () => {
  const result = await run(`
      const top = innerHeight - 60;
      const anchor = el("button", "position:absolute; left:120px; top:" + top + "px; width:140px; height:32px; margin:0");
      const panel = el("div", "position:fixed; inset:auto; margin:0; width:200px; height:200px");

      reposition(anchor, panel, { placement: "bottom-start", distance: 6 });
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      return { placement: panel.dataset.placement, gap: a.top - p.bottom, top: p.top };
    `);

  expect(result.placement).toBe("top-start");
  expect(result.gap).toBeCloseTo(6, 1);
  expect(result.top).toBeGreaterThanOrEqual(0);
});

test("autoUpdate keeps the element glued through a real scroll and resize", async () => {
  const result = await run(`
      document.body.style.height = "3000px";
      const anchor = el("button", "position:absolute; left:120px; top:900px; width:140px; height:32px; margin:0");
      const panel = el("div", "position:fixed; inset:auto; margin:0; width:200px; height:80px");
      const options = { placement: "bottom-start", distance: 6 };

      let updates = 0;
      reposition(anchor, panel, options);
      const stop = autoUpdate(anchor, panel, () => {
        updates += 1;
        reposition(anchor, panel, options);
      });

      window.scrollTo(0, 400);
      await frame();
      await sleep(60);
      const scrolledGap = panel.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom;

      // The reference is resized under the tracker as well.
      anchor.style.height = "60px";
      await frame();
      await sleep(60);
      const resizedGap = panel.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom;

      stop();
      const tracked = updates;
      window.scrollTo(0, 500);
      await frame();
      await sleep(60);
      return { scrolledGap, resizedGap, tracked, afterStop: updates - tracked };
    `);

  expect(result.tracked).toBeGreaterThan(0);
  expect(result.scrolledGap).toBeCloseTo(6, 1);
  expect(result.resizedGap).toBeCloseTo(6, 1);
  expect(result.afterStop).toBe(0);
});

test("document coordinates position an absolute top-layer popover against the page", async () => {
  const result = await run(`
      document.body.style.height = "3000px";
      // A positioned ancestor that would capture an ordinary absolute box, to
      // prove the top layer resolves against the initial containing block.
      const host = el("div", "position:relative; left:50px; top:400px; width:300px; height:2000px");
      const anchor = el("button", "position:absolute; left:20px; top:600px; width:140px; height:34px; margin:0", host);

      const panel = document.createElement("div");
      panel.setAttribute("popover", "manual");
      panel.style.cssText = "position:absolute; inset:auto; margin:0; border:0; padding:0; width:220px; height:90px";
      host.append(panel);
      panel.showPopover();

      const options = { placement: "bottom-start", distance: 6, coordinateSpace: "document" };
      window.scrollTo(0, 700);
      await frame();
      reposition(anchor, panel, options);

      const before = (() => {
        const a = anchor.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        return { left: p.left - a.left, gap: p.top - a.bottom };
      })();
      const written = { left: panel.style.left, top: panel.style.top };

      // Scroll without repositioning: the browser has to carry the panel along.
      window.scrollTo(0, 900);
      await frame();
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const after = { left: p.left - a.left, gap: p.top - a.bottom };
      const unchanged = panel.style.left === written.left && panel.style.top === written.top;

      // Control: an identical sibling that never entered the top layer. It
      // resolves against the positioned host instead, and lands off by exactly
      // where that host sits in the document.
      const plain = el("div", "position:absolute; margin:0; width:220px; height:90px", host);
      plain.style.left = written.left;
      plain.style.top = written.top;
      const hostBox = host.getBoundingClientRect();
      const panelBox = panel.getBoundingClientRect();
      const plainBox = plain.getBoundingClientRect();
      const captured = {
        x: plainBox.left - panelBox.left,
        y: plainBox.top - panelBox.top,
      };
      const hostOrigin = {
        x: hostBox.left + window.scrollX,
        y: hostBox.top + window.scrollY,
      };

      panel.hidePopover();
      return { before, after, unchanged, captured, hostOrigin, scrolled: window.scrollY };
    `);

  expect(result.scrolled).toBe(900);
  expect(result.before.left).toBeCloseTo(0, 1);
  expect(result.before.gap).toBeCloseTo(6, 1);
  // Nothing repositioned it, yet it stayed glued: that is the whole point.
  expect(result.unchanged).toBe(true);
  expect(result.after.left).toBeCloseTo(0, 1);
  expect(result.after.gap).toBeCloseTo(6, 1);
  // The same coordinates outside the top layer are captured by `host`, which
  // is what the popover escapes.
  expect(result.hostOrigin.x).toBeGreaterThan(0);
  expect(result.hostOrigin.y).toBeGreaterThan(0);
  expect(result.captured.x).toBeCloseTo(result.hostOrigin.x, 1);
  expect(result.captured.y).toBeCloseTo(result.hostOrigin.y, 1);
});

/* Subscribes, lets `change` resize the surface, and returns what tracking did. */
function resizeWhileTracked(change) {
  return run(`
    const anchor = el("button", "position:absolute; left:200px; top:300px; width:100px; height:30px; margin:0");
    const panel = el("div", "position:fixed; inset:auto; margin:0; width:100px; height:100px");
    const update = () => reposition(anchor, panel, { placement: "top" });
    const updates = [];
    update();
    const stop = autoUpdate(anchor, panel, (detail) => {
      updates.push(detail.type);
      update();
    });
    ${change}
    await frame();
    await sleep(60);
    stop();
    return { updates, gap: anchor.getBoundingClientRect().top - panel.getBoundingClientRect().bottom };
  `);
}

test("autoUpdate catches a resize right after the subscription", async () => {
  const result = await resizeWhileTracked('panel.style.height = "160px";');
  expect(result.updates).toEqual(["element-resize"]);
  expect(result.gap).toBeCloseTo(0, 1);
});

test("autoUpdate catches a fraction of a pixel added to the reference", async () => {
  const result = await run(`
    // The panel fits below exactly, until the reference grows.
    const anchor = el("button", "position:absolute; box-sizing:border-box; left:200px; top:566px; width:100px; height:30px; margin:0");
    const panel = el("div", "position:fixed; inset:auto; margin:0; width:100px; height:100px");
    const updates = [];
    reposition(anchor, panel);
    const before = panel.dataset.placement;
    const offsetHeight = anchor.offsetHeight;
    const stop = autoUpdate(anchor, panel, (detail) => {
      updates.push(detail.type);
      reposition(anchor, panel);
    });
    anchor.style.height = "30.25px";
    await frame();
    await sleep(60);
    stop();
    return { before, updates, after: panel.dataset.placement, rounded: anchor.offsetHeight === offsetHeight };
  `);
  // `offsetHeight` cannot tell the two sizes apart.
  expect(result).toEqual({
    before: "bottom-start",
    updates: ["element-resize"],
    after: "top-start",
    rounded: true,
  });
});

test("autoUpdate catches a padding change that leaves the content box alone", async () => {
  const result = await resizeWhileTracked(
    'await frame(); await sleep(60); panel.style.padding = "20px";',
  );
  expect(result.updates).toEqual(["element-resize"]);
  expect(result.gap).toBeCloseTo(0, 1);
});

test("an exact fit under a scaled ancestor does not flip", async () => {
  const placements = await run(`
    const seen = new Set();
    for (const scale of [0.7, 0.8, 0.9, 0.95, 1.1, 1.25]) {
      for (let height = 20; height < 50; height += 1) {
        document.body.replaceChildren();
        const wrapper = el("div", "position:absolute; left:0; top:0; width:900px; height:0; transform-origin:0 0; transform:scale(" + scale + ")");
        // Leaves the 100px panel, its 6.4px distance and the 4px padding exactly enough room.
        const top = (innerHeight - 110.4) / scale - height;
        const anchor = el("div", "position:absolute; left:200px; width:100px; height:" + height + "px; top:" + top + "px", wrapper);
        const panel = el("div", "position:fixed; width:100px; height:100px");
        const overflow = anchor.getBoundingClientRect().bottom + 110.4 - innerHeight;
        reposition(anchor, panel, { placement: "bottom", distance: 6.4 });
        // Layout snaps to fractions of a pixel: keep the cases that really fit.
        if (overflow < 1e-4) seen.add(panel.dataset.placement);
      }
    }
    return [...seen];
  `);

  expect(placements).toEqual(["bottom"]);
});

test("a root transform does not hide the reserved scrollbar gutter", async () => {
  const result = await run(`
    const root = document.documentElement;
    const panel = el("div", "position:fixed; width:100px; height:100px");
    const clampedLeft = () => {
      repositionAt(innerWidth - 30, 100, panel, { placement: "bottom" });
      return Number.parseFloat(panel.style.left);
    };
    root.style.scrollbarGutter = "stable";
    const gutter = innerWidth - root.getBoundingClientRect().width;
    const plain = clampedLeft();
    root.style.transform = "scale(.98)";
    return { gutter, plain, scaled: clampedLeft(), width: innerWidth };
  `);

  expect(result.plain).toBeCloseTo(result.width - result.gutter - 104, 1);
  expect(result.scaled).toBeCloseTo(result.plain, 1);
});

test("a reused surface needs its previous height limit cleared", async () => {
  const result = await run(`
    const button = "position:fixed; width:80px; margin:0; ";
    // 56px of room below this one, 76px below the other, which has plenty above.
    const cramped = el("button", button + "left:20px; top:60px; height:580px");
    const low = el("button", button + "left:300px; top:590px; height:30px");
    const panel = el(
      "div",
      "position:fixed; width:200px; overflow-y:auto; max-block-size:min(80vh, var(--available-height, 80vh))",
    );
    el("div", "height:300px", panel);
    const open = (anchor) => {
      reposition(anchor, panel, { placement: "bottom-start" });
      return { placement: panel.dataset.placement, height: panel.offsetHeight };
    };

    open(cramped);
    const reused = open(low);
    panel.style.removeProperty("--available-height");
    return { reused, cleared: open(low) };
  `);

  // Documents why the README clears it: the stale limit makes the cramped side fit.
  expect(result.reused).toEqual({ placement: "bottom-start", height: 76 });
  expect(result.cleared).toEqual({ placement: "top-start", height: 300 });
});

test("autoUpdate follows a reference inside a nested scroll container", async () => {
  const result = await run(`
    const scroller = el("div", "position:absolute; left:100px; top:100px; width:300px; height:200px; overflow:auto");
    const content = el("div", "height:800px; padding-top:120px", scroller);
    const anchor = el("button", "display:block; width:100px; height:30px; margin:0", content);
    const panel = el("div", "position:fixed; width:100px; height:60px");
    const updates = [];
    reposition(anchor, panel, { placement: "bottom" });
    const stop = autoUpdate(anchor, panel, ({ type }) => {
      updates.push(type);
      reposition(anchor, panel, { placement: "bottom" });
    });
    // Element scroll events do not bubble: only a capture listener sees them.
    scroller.scrollTop = 60;
    await frame();
    await sleep(60);
    stop();
    return { updates, gap: panel.getBoundingClientRect().top - anchor.getBoundingClientRect().bottom };
  `);

  expect(result.updates).toContain("scroll");
  expect(result.gap).toBeCloseTo(0, 1);
});

test("equal overflow around a scaled reference keeps the preferred placement", async () => {
  // Rects are single-precision: the noise grows with the coordinates.
  await page.setViewportSize({ width: 3840, height: 2160 });
  const result = await run(`
    const wrong = [];
    let ties = 0;
    // Scaled around the center of the viewport, which is the center of the anchor.
    const wrapper = el("div", "position:fixed; inset:0");
    const anchor = el("div", "position:absolute; left:1870px; top:1065px; width:100px; height:30px", wrapper);
    // Too tall for either side, then too wide for either alignment.
    const tall = el("div", "position:fixed; width:100px; height:1500px");
    const wide = el("div", "position:fixed; width:3000px; height:100px");
    const check = (panel, placement) => {
      ties += 1;
      reposition(anchor, panel, { placement });
      if (panel.dataset.placement !== placement) wrong.push([wrapper.style.transform, placement]);
    };
    for (let step = 700; step <= 1300; step += 1) {
      wrapper.style.transform = "scale(" + step / 1000 + ")";
      check(wide, "bottom-start");
      check(wide, "bottom-end");
      const rect = anchor.getBoundingClientRect();
      // Firefox moves some of them by a real 1/60px, its layout unit.
      if (Math.abs(rect.top - (innerHeight - rect.bottom)) > 0.01) continue;
      check(tall, "top");
      check(tall, "bottom");
    }
    return { ties, wrong };
  `);

  expect(result.ties).toBeGreaterThan(601 * 2);
  expect(result.wrong).toEqual([]);
});
