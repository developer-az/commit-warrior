/**
 * Commit Warrior API bridge.
 * Browser: plain fetch to the Node server.
 * Tauri desktop: Rust commands via IPC, returning the same JSON/SVG shapes.
 */
(() => {
  const INTERNALS = window.__TAURI_INTERNALS__;
  const GLOBAL = window.__TAURI__;
  const isTauri = Boolean(
    INTERNALS || (GLOBAL && (GLOBAL.core || GLOBAL.invoke))
  );
  const isMacWidget = window.__CW_MAC_WIDGET__ === true;

  function invoke(command, args = {}) {
    if (INTERNALS && typeof INTERNALS.invoke === "function") {
      return INTERNALS.invoke(command, args);
    }
    if (GLOBAL && GLOBAL.core && typeof GLOBAL.core.invoke === "function") {
      return GLOBAL.core.invoke(command, args);
    }
    if (GLOBAL && typeof GLOBAL.invoke === "function") {
      return GLOBAL.invoke(command, args);
    }
    return Promise.reject(new Error("Tauri IPC is unavailable"));
  }

  let basePromise = null;

  window.__CW_BRIDGE__ = {
    isTauri,
    isMacWidget,

    async getJson(username) {
      if (!isTauri) {
        const res = await fetch(
          `/api/json?username=${encodeURIComponent(username)}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Request failed");
        return data;
      }
      return invoke("api_json", { username });
    },

    async cardSrc(kind, username, options) {
      if (!isTauri) return null;
      const svg = await invoke("api_svg", { kind, username, options });
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    },

    publicBase() {
      if (!isTauri) return Promise.resolve(window.location.origin);
      if (!basePromise) {
        basePromise = invoke("public_base_url").catch(
          () => "https://commit-warrior.vercel.app"
        );
      }
      return basePromise;
    },

    openExternal(url) {
      if (!isTauri) {
        window.open(url, "_blank", "noopener");
        return Promise.resolve();
      }
      return invoke("open_external", { url });
    },

    checkUpdate() {
      return isTauri
        ? invoke("check_update")
        : Promise.resolve({ available: false, current: "" });
    },

    installUpdate() {
      return isTauri ? invoke("install_update") : Promise.resolve();
    },

    fitWidget(width, height) {
      return isTauri
        ? invoke("fit_widget", { width, height })
        : Promise.resolve();
    },

    resizeWidget(width, height) {
      return isTauri
        ? invoke("resize_widget", { width, height })
        : Promise.resolve();
    },

    polishWidget() {
      return isTauri ? invoke("polish_widget") : Promise.resolve();
    },

    setWidgetAppearance(appearance) {
      return isMacWidget
        ? invoke("set_widget_appearance", { appearance })
        : Promise.resolve(false);
    },

    setAlwaysOnTop(on) {
      return isTauri
        ? invoke("set_widget_always_on_top", { on })
        : Promise.resolve();
    },

    startDrag() {
      return isTauri ? invoke("start_widget_drag") : Promise.resolve();
    },

    petPrimaryButtonDown() {
      return invoke("pet_primary_button_down");
    },

    toggleWidget() {
      return isTauri ? invoke("toggle_widget") : Promise.resolve();
    },

    closeWidget() {
      if (!isTauri) {
        window.close();
        return Promise.resolve();
      }
      return invoke("close_widget");
    },

    togglePet() {
      return isTauri ? invoke("toggle_pet") : Promise.resolve();
    },

    showPet() {
      return isTauri ? invoke("show_pet") : Promise.resolve();
    },

    hidePet() {
      return isTauri ? invoke("hide_pet") : Promise.resolve();
    },

    // On the Mac no page is behind the pet, so the app keeps his settings itself.
    // Pages tell it what is stored, and learn whether he was switched on or off.
    async syncPet() {
      if (!isTauri || !/Mac/.test(navigator.platform)) return;
      const read = (key) => localStorage.getItem(key) || "";
      const on = await invoke("pet_sync", {
        on: read("cw:pet") !== "off",
        roam: read("cw:pet-roam") !== "off",
        id: read("cw:pet-id"),
        username: read("cw:username"),
      });
      const value = on ? "on" : "off";
      if ((read("cw:pet") || "on") === value) return;
      localStorage.setItem("cw:pet", value);
      window.dispatchEvent(new StorageEvent("storage", { key: "cw:pet", newValue: value }));
    },

    revealPet() {
      return isTauri ? invoke("reveal_pet") : Promise.resolve();
    },

    openWidgetFromPet() {
      return isTauri ? invoke("open_widget_from_pet") : Promise.resolve();
    },

    movePet(dx, dy) {
      return isTauri
        ? invoke("move_pet", { dx, dy })
        : Promise.resolve({ moved: false, x: 0, y: 0, w: 160, h: 228 });
    },

    petShelves() {
      return isTauri
        ? invoke("pet_shelves")
        : Promise.resolve({ shelves: [], work: [0, 0, 1280, 720] });
    },
  };

  if (isTauri) {
    window.addEventListener("load", () => window.__CW_BRIDGE__.syncPet().catch(() => {}));
    document.addEventListener("click", (event) => {
      const link = event.target.closest("a[href]");
      if (!link || link.target !== "_blank") return;
      const url = link.getAttribute("href");
      if (!url || !/^https?:\/\//.test(url)) return;
      event.preventDefault();
      window.__CW_BRIDGE__.openExternal(url).catch(() => {});
    });
  }
})();
