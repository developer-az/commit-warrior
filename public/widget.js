(() => {
  const form = document.getElementById("widget-form");
  const input = document.getElementById("widget-user");
  const userButton = document.getElementById("widget-user-btn");
  const statusLine = document.getElementById("widget-status");
  const menu = document.getElementById("widget-menu");
  const menuButton = document.getElementById("widget-menu-btn");
  const sizeSlider = document.getElementById("size-slider");
  const sizeValue = document.getElementById("size-value");
  const bridge = window.__CW_BRIDGE__;
  const root = document.documentElement;
  const appleStyle = bridge.isMacWidget || !bridge.isTauri;
  if (appleStyle) root.dataset.widgetStyle = "apple";
  if (bridge.isMacWidget) root.toggleAttribute("data-native-window", true);
  const finishes = appleStyle ? ["tinted", "clear", "color"] : ["tinted", "clear"];
  document.querySelector('button[data-appearance="color"]').hidden = !appleStyle;

  // Menu open/close with a short exit animation (closeMenu is used by the
  // toggle button, outside clicks, and appearance changes).
  function openMenu() {
    menu.classList.remove("closing");
    menu.hidden = false;
    menuButton.setAttribute("aria-expanded", "true");
  }
  function closeMenu() {
    if (menu.hidden || menu.classList.contains("closing")) return;
    menu.classList.add("closing");
    setTimeout(() => {
      menu.hidden = true;
      menu.classList.remove("closing");
      menuButton.setAttribute("aria-expanded", "false");
    }, 130);
  }

  const params = new URLSearchParams(window.location.search);
  let username = (
    params.get("username") ||
    (() => {
      try {
        return localStorage.getItem("cw:username") || "";
      } catch {
        return "";
      }
    })()
  ).trim();

  const SIZES = {
    mini: [220, 260],
    compact: [340, 360],
    standard: [380, 380],
    large: [440, 460],
  };
  const MIN_SIZE = 200;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // AppKit accepts points, so moving to another backing scale doesn't resize the card.
  const dpr = bridge.isMacWidget ? 1 : window.devicePixelRatio || 1;
  let widgetSize = (() => {
    const requested = new URLSearchParams(window.location.search).get("size");
    if (requested && SIZES[requested]) return requested;
    try {
      const saved = localStorage.getItem("cw:size");
      return saved && SIZES[saved] ? saved : "standard";
    } catch {
      return "standard";
    }
  })();
  let refreshIndicator = (() => {
    try {
      return localStorage.getItem("cw:indicator") !== "off";
    } catch {
      return true;
    }
  })();
  let customDimensions = (() => {
    try {
      const raw = localStorage.getItem("cw:dimensions");
      if (!raw) return null;
      const parts = raw.split("x");
      const [w, h] = parts.length === 2 ? parts.map(Number) : [NaN, NaN];
      if (!Number.isFinite(w) || !Number.isFinite(h)) {
        // Drop the corrupt value so it does not linger in storage forever.
        try { localStorage.removeItem("cw:dimensions"); } catch { /* ignore */ }
        return null;
      }
      // Clamp into the same range the grip/slider can produce, so a corrupt
      // stored value cannot strand the widget at a glitched startup size.
      const clampDim = (v) => Math.min(760, Math.max(MIN_SIZE, Math.round(v)));
      return [clampDim(w), clampDim(h)];
    } catch {
      return null;
    }
  })();
  // A stored custom size means the size setting IS "custom". Previously the
  // preset initializer fell back to "standard" (SIZES has no "custom") and
  // applySize() then overwrote cw:size with "standard" on every launch,
  // leaving cw:dimensions and cw:size permanently disagreeing. (An explicit
  // ?size= URL param still sets widgetSize; dimensions() precedence is
  // unchanged.)
  if (
    customDimensions &&
    !new URLSearchParams(window.location.search).get("size")
  ) {
    widgetSize = "custom";
  }
  let pinned = (() => {
    try {
      return localStorage.getItem("cw:pinned") !== "off";
    } catch {
      return true;
    }
  })();
  const query = new URLSearchParams(window.location.search);
  let showGrade = query.get("grade") !== "0";
  let showScore = query.get("score") !== "0";
  if (!query.has("grade")) {
    try {
      showGrade = localStorage.getItem("cw:grade") !== "off";
    } catch {
      showGrade = true;
    }
  }
  if (!query.has("score")) {
    try {
      showScore = localStorage.getItem("cw:score") !== "off";
    } catch {
      showScore = true;
    }
  }

  function formatNumber(value) {
    return new Intl.NumberFormat("en-US").format(Number(value) || 0);
  }

  function animateValue(el, to, format) {
    if (to == null) {
      el.dataset.value = "0";
      el.textContent = "—"; // not known, which is not the same as 0
      return;
    }
    const target = Number(to) || 0;
    const from = Number(el.dataset.value || 0);
    el.dataset.value = String(target);
    if (reducedMotion || from === target) {
      el.textContent = format(target);
      return;
    }
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - start) / 500);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(from + (target - from) * eased);
      if (t < 1 && Number(el.dataset.value) === target) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function setStatus(message, isError = false) {
    statusLine.textContent = message;
    statusLine.className = `status${isError ? " error" : ""}`;
  }

  function setUserLabel(login) {
    userButton.textContent = login ? `@${login}` : "Set username";
  }

  function setAppearance(value) {
    root.dataset.appearance = value;
    bridge.setWidgetAppearance(value).then((native) => {
      if (root.dataset.appearance === value) root.toggleAttribute("data-native-glass", native);
    }).catch(() => {});
    // Keep the Finish buttons' selected state in sync (they previously
    // showed no indication of the current finish, unlike every other
    // setting in the menu).
    document.querySelectorAll("button[data-appearance]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.appearance === value));
    });
    try {
      localStorage.setItem("cw:appearance", value);
    } catch {
      /* ignore */
    }
    closeMenu();
  }

  const ACCENTS = ["mint", "peach", "grape", "sunset", "lagoon", "mono"];
  function hexRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixHex(a, b, t) {
    const ca = hexRgb(a), cb = hexRgb(b);
    return "#" + ca.map((v, i) => Math.round(v + (cb[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }
  function setAccent(name, customHex) {
    const style = root.style;
    ["--a-from", "--a-to", "--accent"]
      .forEach((prop) => style.removeProperty(prop));
    if (name === "custom" && customHex) {
      const to = mixHex(customHex, "#58a6ff", 0.45);
      root.dataset.accent = "custom";
      style.setProperty("--a-from", customHex);
      style.setProperty("--a-to", to);
      style.setProperty("--accent", customHex);
    } else {
      root.dataset.accent = ACCENTS.includes(name) ? name : "mint";
    }
    document.querySelectorAll(".accent-sw").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.accent === root.dataset.accent));
    });
    try {
      localStorage.setItem("cw:accent", root.dataset.accent);
      if (customHex) localStorage.setItem("cw:accent-custom", customHex);
    } catch {
      /* ignore */
    }
  }
  function initialAccent() {
    const requested = new URLSearchParams(window.location.search).get("accent");
    const stored = (() => {
      try { return localStorage.getItem("cw:accent"); } catch { return null; }
    })();
    const name = requested || stored || "mint";
    if (name === "custom") {
      let hex = "#45e06a";
      try {
        const stored = localStorage.getItem("cw:accent-custom") || hex;
        // Validate: a malformed stored hex makes the color math produce
        // NaN channels and leaves the accent variables unset (glitched
        // startup colors) instead of falling back to the default.
        hex = /^#[0-9a-fA-F]{6}$/.test(stored) ? stored : hex;
      } catch { /* ignore */ }
      return [name, hex];
    }
    return [ACCENTS.includes(name) ? name : "mint", null];
  }

  function dimensions() {
    return customDimensions || SIZES[widgetSize] || SIZES.standard;
  }

  function applySize() {
    const [width, height] = dimensions();
    window.__CW_BRIDGE__.fitWidget(
      Math.round(width * dpr),
      Math.round(height * dpr)
    ).catch(() => {});
    if (sizeSlider) {
      sizeSlider.value = String(Math.min(720, Math.max(MIN_SIZE, Math.round(width / 20) * 20)));
      sizeValue.textContent = `${width} × ${height}`;
      syncSliderFill();
    }
    try {
      localStorage.setItem("cw:size", widgetSize);
    } catch {
      /* ignore */
    }
  }

  function applyPin() {
    document.getElementById("pin-check").hidden = !pinned;
    window.__CW_BRIDGE__.setAlwaysOnTop(pinned).catch(() => {});
    try {
      localStorage.setItem("cw:pinned", pinned ? "on" : "off");
    } catch {
      /* ignore */
    }
  }

  function applyVisibility() {
    document.querySelector(".grade").hidden = !showGrade;
    document.querySelector(".score-block").hidden = !showScore;
    document.querySelector(".hero").hidden = !showGrade && !showScore;
    document.getElementById("grade-check").hidden = !showGrade;
    document.getElementById("score-check").hidden = !showScore;
    try {
      localStorage.setItem("cw:grade", showGrade ? "on" : "off");
      localStorage.setItem("cw:score", showScore ? "on" : "off");
    } catch {
      /* ignore */
    }
  }

  function applyIndicator() {
    document.querySelector(".shell").classList.toggle("ring-off", !refreshIndicator);
    document.getElementById("refresh-check").hidden = !refreshIndicator;
    try {
      localStorage.setItem("cw:indicator", refreshIndicator ? "on" : "off");
    } catch {
      /* ignore */
    }
  }

  function restartIndicator() {
    if (!refreshIndicator) return;
    const shell = document.querySelector(".shell");
    shell.classList.remove("run");
    void shell.offsetWidth;
    shell.classList.add("run");
  }

  function initialAppearance() {
    const requested = params.get("appearance");
    if (requested === "color" && !appleStyle) return "tinted";
    if (finishes.includes(requested)) return requested;
    try {
      const saved = localStorage.getItem("cw:appearance") || "tinted";
      return finishes.includes(saved) ? saved : "tinted";
    } catch {
      return "tinted";
    }
  }

  menuButton.addEventListener("click", () => {
    if (menu.hidden || menu.classList.contains("closing")) openMenu();
    else closeMenu();
  });

  menu.querySelectorAll("[data-appearance]").forEach((button) => {
    button.addEventListener("click", () => setAppearance(button.dataset.appearance));
  });

  menu.querySelectorAll(".accent-sw").forEach((button) => {
    button.addEventListener("click", () => setAccent(button.dataset.accent));
  });
  const customInput = document.getElementById("accent-custom");
  customInput.addEventListener("input", () => setAccent("custom", customInput.value));

  let petOn = (() => {
    try { return localStorage.getItem("cw:pet") !== "off"; } catch { return true; }
  })();
  function applyPetCheck() {
    document.getElementById("pet-check").hidden = !petOn;
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== "cw:pet") return;
    try { petOn = localStorage.getItem("cw:pet") !== "off"; } catch { return; }
    applyPetCheck();
  });
  document.getElementById("pet-toggle").addEventListener("click", () => {
    petOn = !petOn;
    applyPetCheck();
    try { localStorage.setItem("cw:pet", petOn ? "on" : "off"); } catch { /* ignore */ }
    // The window can also be toggled from the tray, so send the intended state.
    const bridge = window.__CW_BRIDGE__;
    if (petOn) {
      if (bridge.showPet) bridge.showPet().catch(() => {});
    } else if (bridge.hidePet) {
      bridge.hidePet().catch(() => {});
    }
  });

  const petChoice = document.getElementById("pet-choice");
  import("/pet3d/manifest.mjs").then(async ({ loadManifest, pickPet, PET_KEY }) => {
    const manifest = await loadManifest();
    for (const pet of manifest.pets) petChoice.add(new Option(pet.name, pet.id));
    try { petChoice.value = pickPet(manifest, localStorage.getItem(PET_KEY)).id; } catch { /* ignore */ }
    petChoice.parentElement.hidden = false;
    petChoice.addEventListener("change", () => {
      try { localStorage.setItem(PET_KEY, petChoice.value); } catch { /* ignore */ }
      window.__CW_BRIDGE__.syncPet().catch(() => {});
    });
    window.addEventListener("storage", (event) => {
      if (event.key === PET_KEY) petChoice.value = pickPet(manifest, event.newValue).id;
    });
  }).catch(() => {}); // The other settings work even when the catalogue is unavailable.

  let petRoamOn = (() => {
    try { return localStorage.getItem("cw:pet-roam") !== "off"; } catch { return true; }
  })();
  function applyPetRoamCheck() {
    document.getElementById("pet-roam-check").hidden = !petRoamOn;
  }
  document.getElementById("pet-roam-toggle").addEventListener("click", () => {
    petRoamOn = !petRoamOn;
    applyPetRoamCheck();
    try { localStorage.setItem("cw:pet-roam", petRoamOn ? "on" : "off"); } catch { /* ignore */ }
    window.__CW_BRIDGE__.syncPet().catch(() => {});
  });

  function settleWidgetShell() {
    window.__CW_BRIDGE__.polishWidget().catch(() => {});
    setTimeout(() => {
      window.__CW_BRIDGE__.polishWidget().catch(() => {});
    }, 140);
  }

  function syncSliderFill() {
    const pct = ((Number(sizeSlider.value) - 200) / (720 - 200)) * 100;
    sizeSlider.style.setProperty("--fill", `${pct.toFixed(1)}%`);
  }
  sizeSlider.addEventListener("input", () => {
    const value = Number(sizeSlider.value);
    sizeValue.textContent = `${value} × ${value}`;
    syncSliderFill();
  });
  syncSliderFill();

  sizeSlider.addEventListener("change", () => {
    const value = Number(sizeSlider.value);
    customDimensions = [value, value];
    widgetSize = "custom";
    window.__CW_BRIDGE__.resizeWidget(
      Math.round(value * dpr),
      Math.round(value * dpr)
    ).catch(() => {});
    settleWidgetShell();
    try {
      localStorage.setItem("cw:dimensions", `${value}x${value}`);
      localStorage.setItem("cw:size", "custom");
    } catch {
      /* ignore */
    }
    setStatus(`Resized ${value} × ${value}`);
  });

  document.getElementById("refresh-toggle").addEventListener("click", () => {
    refreshIndicator = !refreshIndicator;
    applyIndicator();
    if (refreshIndicator) restartIndicator();
  });

  document.getElementById("pin-toggle").addEventListener("click", () => {
    pinned = !pinned;
    applyPin();
  });

  document.getElementById("grade-toggle").addEventListener("click", () => {
    showGrade = !showGrade;
    applyVisibility();
  });

  document.getElementById("score-toggle").addEventListener("click", () => {
    showScore = !showScore;
    applyVisibility();
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".form, #widget-user-btn")) closeForm();
    if (menu.hidden) return;
    if (event.target.closest(".menu, #widget-menu-btn")) return;
    closeMenu();
  });

  let lastCalendarDays = [];
  let pulseShape = { cols: 26, rows: 7 };

  function cellForShape(w, h, cols, rows) {
    const gap = Math.max(2, Math.min(4, Math.floor(Math.min(w / cols, h / rows) / 5)));
    const cell = Math.floor(
      Math.min((w - (cols - 1) * gap) / cols, (h - (rows - 1) * gap) / rows)
    );
    return { gap, cell };
  }

  // Space for the cells. The rest is padding that keeps today's ring from being cut off.
  function pulseRoom(host) {
    const edge = 2 * parseFloat(getComputedStyle(host).paddingTop);
    return [Math.max(0, host.clientWidth - edge), Math.max(0, host.clientHeight - edge)];
  }

  // Shrink weeks until cells stay readable squares; only then drop rows.
  function chooseShape(w, h) {
    if (!w || !h) return { cols: 26, rows: 7, gap: 3, cell: 0 };
    let cols = 26;
    let rows = 7;
    let { gap, cell } = cellForShape(w, h, cols, rows);
    while (cell < 8 && cols > 7) {
      cols -= 1;
      ({ gap, cell } = cellForShape(w, h, cols, rows));
    }
    if (cell < 8) {
      rows = 2;
      ({ gap, cell } = cellForShape(w, h, cols, rows));
    }
    if (cell < 6) {
      rows = 1;
      ({ gap, cell } = cellForShape(w, h, cols, rows));
    }
    return { cols, rows, gap, cell };
  }

  function renderPulse(days) {
    const host = document.getElementById("widget-pulse");
    const title = document.getElementById("widget-pulse-title");
    lastCalendarDays = days || lastCalendarDays;
    const byDate = new Map();
    for (const day of lastCalendarDays || []) {
      if (day && day.date) byDate.set(day.date, day);
    }

    const today = cwDays.lastDay(lastCalendarDays, cwDays.localToday());
    const [w, h] = pulseRoom(host);
    const shape = chooseShape(w || window.innerWidth, h || window.innerHeight);
    pulseShape = { cols: shape.cols, rows: shape.rows };
    host.classList.toggle("compact", shape.rows !== 7);
    if (title) {
      title.textContent =
        shape.cols === 26 && shape.rows === 7
          ? "Last 26 weeks"
          : `Last ${shape.cols * shape.rows} days`;
    }

    const cellFor = (iso) => {
      const entry = byDate.get(iso);
      const count = entry ? Number(entry.count) || 0 : 0;
      const cls = `l${heatLevel(entry)}${iso === today ? " is-today" : ""}`;
      return `<i class="${cls}" title="${iso}: ${count} contribution${count === 1 ? "" : "s"}"></i>`;
    };

    const cells = [];
    let total = 0; // of the days shown, to match the title beside it
    const totalDays = shape.cols * shape.rows;
    for (let offset = totalDays - 1; offset >= 0; offset -= 1) {
      const iso = cwDays.addDays(today, -offset);
      cells.push(cellFor(iso));
      total += Number(byDate.get(iso)?.count) || 0;
    }
    document.getElementById("widget-total").textContent = lastCalendarDays.length
      ? `${formatNumber(total)} contribution${total === 1 ? "" : "s"}`
      : "—";
    host.innerHTML = cells.join("");
    requestAnimationFrame(() => layoutPulse());
  }

  // Square cells only: explicit px tracks from the measured host box.
  function layoutPulse() {
    const host = document.getElementById("widget-pulse");
    if (!host) return;
    const [w, h] = pulseRoom(host);
    if (!w || !h) return;
    const { cols, rows } = pulseShape;
    const { gap, cell } = cellForShape(w, h, cols, rows);
    const size = Math.max(1, cell);
    host.style.gridTemplateColumns = `repeat(${cols}, ${size}px)`;
    host.style.gridTemplateRows = `repeat(${rows}, ${size}px)`;
    host.style.gap = `${gap}px`;
  }

  let pulseQueued = false;
  function queuePulseRelayout() {
    if (pulseQueued) return;
    pulseQueued = true;
    requestAnimationFrame(() => {
      pulseQueued = false;
      const host = document.getElementById("widget-pulse");
      if (!host || !host.clientWidth || !host.clientHeight) return;
      const shape = chooseShape(...pulseRoom(host));
      if (shape.cols !== pulseShape.cols || shape.rows !== pulseShape.rows) {
        renderPulse(lastCalendarDays);
      } else {
        layoutPulse();
      }
    });
  }

  if (window.ResizeObserver) {
    new ResizeObserver(queuePulseRelayout).observe(
      document.getElementById("widget-pulse")
    );
  }

  let updateTimer = 0;
  async function refresh() {
    const clean = username.trim().replace(/^@/, "");
    if (!clean) {
      setStatus("Set a username to load a profile.");
      return;
    }
    setStatus("Refreshing…");
    try {
      const data = await window.__CW_BRIDGE__.getJson(clean);
      const rank = data.rank || {};
      const streak = data.streak || {};
      const recent = data.recent || {};
      const calendar = data.calendar || [];
      const score = Number(rank.score) || 0;

      document.getElementById("widget-level").textContent = rank.level || "—";
      const scoreEl = document.getElementById("widget-score");
      if (score) {
        animateValue(scoreEl, score, (v) => `${v.toFixed(2)} / 100`);
      } else {
        scoreEl.dataset.value = "0";
        scoreEl.textContent = "— / 100";
      }
      document.getElementById("widget-bar").style.width =
        `${Math.max(0, Math.min(100, score))}%`;
      animateValue(document.getElementById("widget-streak"), streak.currentStreak, (v) =>
        `${formatNumber(Math.round(v))}d`
      );
      document.getElementById("streak-flame").hidden = !(Number(streak.currentStreak) > 0);
      animateValue(document.getElementById("widget-today"), recent.todayCount, (v) =>
        formatNumber(Math.round(v))
      );
      const deltaEl = document.getElementById("widget-delta");
      const delta = Number(recent.delta) || 0;
      if (delta > 0) {
        deltaEl.textContent = `▲ ${delta} vs yesterday`;
        deltaEl.hidden = false;
      } else if (delta < 0) {
        deltaEl.textContent = `▼ ${Math.abs(delta)} vs yesterday`;
        deltaEl.hidden = false;
      } else {
        deltaEl.hidden = true;
      }
      animateValue(document.getElementById("widget-commits"), data.totalCommits, (v) =>
        formatNumber(Math.round(v))
      );
      lastCalendarDays = calendar;
      renderPulse(calendar);

      username = data.login;
      setUserLabel(data.login);
      try {
        localStorage.setItem("cw:username", data.login);
        window.__CW_BRIDGE__.syncPet().catch(() => {});
      } catch {
        /* ignore */
      }
      // The age of the figures, not of this look at them.
      const when = new Date(recent.generatedAt || Date.now());
      const today = when.toDateString() === new Date().toDateString();
      const updated =
        data.updating && !rank.level
          ? "GitHub is busy. Rank follows shortly."
          : `Updated ${when.toLocaleString([], {
              ...(!today && { month: "short", day: "numeric" }),
              hour: "numeric",
              minute: "2-digit",
            })}`;
      setStatus(updated);
      clearTimeout(updateTimer);
      if (data.updating) updateTimer = setTimeout(refresh, Math.max(5000, (data.retryInMs || 0) + 1000));
      statusLine.title = updated;
      restartIndicator();
    } catch (err) {
      const message =
        typeof err === "string" ? err : err?.message || "Could not load profile.";
      setStatus(message, true);
    }
  }

  function openForm() {
    closeMenu();
    form.hidden = false;
    input.value = username;
    input.focus();
    input.select();
  }

  function closeForm() {
    form.hidden = true;
  }

  userButton.addEventListener("click", openForm);
  form.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeForm();
  });
  document.getElementById("widget-form-cancel").addEventListener("click", closeForm);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    username = input.value;
    closeForm();
    refresh();
  });

  document.getElementById("close-widget").addEventListener("click", () => {
    window.__CW_BRIDGE__.closeWidget().catch(() => {});
  });

  // Drag from anywhere on the card except real controls. Using the window API
  // instead of data-tauri-drag-region means buttons keep receiving clicks.
  let dragOrigin;
  document.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (event.target.closest("button, input, form, a, .menu")) return;
    if (bridge.isMacWidget) {
      // AppKit's drag consumes the mouse-up; wait for movement so double-click
      // still reaches the username editor.
      dragOrigin = [event.screenX, event.screenY];
    } else {
      bridge.startDrag().catch(() => {});
    }
  });
  if (bridge.isMacWidget) {
    document.addEventListener("pointermove", (event) => {
      if (!dragOrigin || !(event.buttons & 1)) return;
      if (Math.hypot(event.screenX - dragOrigin[0], event.screenY - dragOrigin[1]) < 4) return;
      dragOrigin = null;
      bridge.startDrag().catch(() => {});
    });
    document.addEventListener("pointerup", () => { dragOrigin = null; });
    document.addEventListener("pointercancel", () => { dragOrigin = null; });
  }

  // Double-click anywhere on the card also opens the username editor.
  document.querySelector(".shell").addEventListener("dblclick", (event) => {
    if (event.target.closest("button, input, form")) return;
    openForm();
  });

  // Resize grip: continuous drag with 10px ticks, then persist the custom size.
  const grip = document.getElementById("resize-grip");
  let resizeStart = null;
  let resizeW = 0;
  let resizeH = 0;
  let resizeQueued = false;

  function queueResize(width, height) {
    resizeW = width;
    resizeH = height;
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      window.__CW_BRIDGE__.resizeWidget(
        Math.round(resizeW * dpr),
        Math.round(resizeH * dpr)
      ).catch(() => {});
    });
  }

  function finishResize(event) {
    if (!resizeStart) return;
    resizeStart = null;
    try {
      grip.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    customDimensions = [resizeW, resizeH];
    widgetSize = "custom";
    sizeSlider.value = String(
      Math.min(720, Math.max(MIN_SIZE, Math.round(resizeW / 20) * 20))
    );
    sizeValue.textContent = `${resizeW} × ${resizeH}`;
    syncSliderFill();
    try {
      localStorage.setItem("cw:dimensions", `${resizeW}x${resizeH}`);
      localStorage.setItem("cw:size", "custom");
    } catch {
      /* ignore */
    }
    settleWidgetShell();
    setStatus(`Resized ${resizeW} × ${resizeH}`);
  }

  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    resizeStart = {
      x: event.screenX,
      y: event.screenY,
      w: window.innerWidth,
      h: window.innerHeight,
    };
    resizeW = resizeStart.w;
    resizeH = resizeStart.h;
    grip.setPointerCapture(event.pointerId);
  });

  grip.addEventListener("pointermove", (event) => {
    if (!resizeStart) return;
    const width = Math.min(
      720,
      Math.max(MIN_SIZE, Math.round((resizeStart.w + event.screenX - resizeStart.x) / 10) * 10)
    );
    const height = Math.min(
      760,
      Math.max(MIN_SIZE, Math.round((resizeStart.h + event.screenY - resizeStart.y) / 10) * 10)
    );
    if (width !== resizeW || height !== resizeH) {
      queueResize(width, height);
      setStatus(`${width} × ${height} · release to keep`);
    }
  });

  grip.addEventListener("pointerup", finishResize);
  grip.addEventListener("pointercancel", finishResize);

  applySize();
  applyIndicator();
  applyPin();
  applyVisibility();
  applyPetCheck();
  applyPetRoamCheck();
  setAppearance(initialAppearance());
  {
    const [accentName, accentHex] = initialAccent();
    if (accentHex) customInput.value = accentHex;
    setAccent(accentName, accentHex);
  }

  if (new URLSearchParams(window.location.search).get("menu") === "1") {
    menu.hidden = false;
    menuButton.setAttribute("aria-expanded", "true");
  }

  setUserLabel(username);
  if (username) refresh();
  let missed = false;
  setInterval(() => {
    if (document.hidden) missed = true; // nobody is looking; catch up when shown
    else refresh();
  }, 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !missed || !username) return;
    missed = false;
    refresh();
  });

  if (params.get("debug") === "1") {
    const host = document.createElement("pre");
    host.style.cssText =
      "position:fixed;left:0;bottom:0;margin:0;padding:5px 7px;font:11px/1.35 monospace;color:#fff;background:rgba(0,0,0,.78);z-index:99;white-space:pre";
    document.body.appendChild(host);
    const tick = () => {
      const box = document.querySelector(".shell").getBoundingClientRect();
      host.textContent =
        `vw ${window.innerWidth} vh ${window.innerHeight} dpr ${window.devicePixelRatio}\n` +
        `shell ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}`;
    };
    tick();
    setTimeout(tick, 1500);
  }
})();
