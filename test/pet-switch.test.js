const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "public", "pet-switch.js"), "utf8");
const settle = () => new Promise((resolve) => setImmediate(resolve));

// A page with a window that hides itself through the bridge, like the app.
function page({ stored, hidden }) {
  const listeners = {};
  const listen = (type, fn) => (listeners[type] ??= []).push(fn);
  const fire = (type, event) => (listeners[type] || []).forEach((fn) => fn(event));
  const store = new Map(stored ? [["cw:pet", stored]] : []);
  const document = { hidden, addEventListener: listen };
  const window = { addEventListener: listen };
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  vm.runInNewContext(source, { window, document, localStorage });
  const show = (visible) => {
    if (document.hidden === !visible) return;
    document.hidden = !visible;
    fire("visibilitychange");
  };
  const changes = [];
  let finishHide = null;
  const start = () =>
    window.__CW_PET_SWITCH__({
      hide: () => new Promise((resolve) => (finishHide = () => (show(false), resolve()))),
      onChange: (on) => changes.push(on),
    });
  const widget = (value) => {
    store.set("cw:pet", value);
    fire("storage", { key: "cw:pet", newValue: value });
  };
  return { start, show, widget, changes, store, finishHide: () => finishHide() };
}

describe("pet on/off switch", () => {
  it("treats a tray show as switched on after a restart with the pet off", async () => {
    for (const hidden of [true, false]) {
      const p = page({ stored: "off", hidden });
      const power = p.start();
      assert.equal(power.isOff(), true);
      p.finishHide();
      await settle();
      p.show(true);
      assert.deepEqual(p.changes, [true]);
      assert.equal(p.store.get("cw:pet"), "on");
      assert.equal(power.isOff(), false);
    }
  });

  it("ignores the window flickering visible before the hide has landed", async () => {
    const p = page({ stored: "off", hidden: true });
    p.start();
    p.show(true);
    p.finishHide();
    await settle();
    assert.deepEqual(p.changes, []);
    assert.equal(p.store.get("cw:pet"), "off");
  });

  it("resumes when the tray shows a pet the widget switched off", async () => {
    const p = page({ hidden: false });
    const power = p.start();
    p.widget("off");
    p.finishHide();
    await settle();
    p.show(true);
    p.show(false);
    p.show(true);
    assert.deepEqual(p.changes, [false, true]);
    assert.equal(p.store.get("cw:pet"), "on");
    assert.equal(power.isOff(), false);
  });

  it("follows the widget once per change and ignores visibility while on", async () => {
    const p = page({ hidden: false });
    p.start();
    p.show(false);
    p.show(true);
    p.widget("off");
    p.finishHide();
    await settle();
    p.widget("on");
    p.show(true);
    assert.deepEqual(p.changes, [false, true]);
  });
});
