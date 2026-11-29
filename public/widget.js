(() => {
  const form = document.getElementById("widget-form");
  const input = document.getElementById("widget-user");
  const userButton = document.getElementById("widget-user-btn");
  const statusLine = document.getElementById("widget-status");
  const menu = document.getElementById("widget-menu");
  const menuButton = document.getElementById("widget-menu-btn");
  const sizeSlider = document.getElementById("size-slider");
  const sizeValue = document.getElementById("size-value");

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
    compact: [340, 360],
    standard: [380, 380],
    large: [440, 460],
  };
  const dpr = window.devicePixelRatio || 1;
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
      const [w, h] = raw.split("x").map(Number);
      return w >= 260 && h >= 260 ? [w, h] : null;
    } catch {
      return null;
    }
  })();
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

  function setStatus(message, isError = false) {
    statusLine.textContent = message;
    statusLine.className = `status${isError ? " error" : ""}`;
  }

  function setUserLabel(login) {
    userButton.textContent = login ? `@${login}` : "Set username";
  }

  function setAppearance(value) {
    document.documentElement.dataset.appearance = value;
    try {
      localStorage.setItem("cw:appearance", value);
    } catch {
      /* ignore */
    }
    menu.hidden = true;
    menuButton.setAttribute("aria-expanded", "false");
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
      sizeSlider.value = String(Math.min(720, Math.max(260, Math.round(width / 20) * 20)));
      sizeValue.textContent = `${width} × ${height}`;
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
    document.getElementById("refresh-track").hidden = !refreshIndicator;
    document.getElementById("refresh-check").hidden = !refreshIndicator;
    try {
      localStorage.setItem("cw:indicator", refreshIndicator ? "on" : "off");
    } catch {
      /* ignore */
    }
  }

  function restartIndicator() {
    if (!refreshIndicator) return;
    const track = document.getElementById("refresh-track");
    track.classList.remove("run");
    void track.offsetWidth;
    track.classList.add("run");
  }

  function initialAppearance() {
    const requested = new URLSearchParams(window.location.search).get("appearance");
    if (requested && ["tinted", "clear", "color"].includes(requested)) {
      return requested;
    }
    try {
      return localStorage.getItem("cw:appearance") || "tinted";
    } catch {
      return "tinted";
    }
  }

  menuButton.addEventListener("click", () => {
    const open = menu.hidden;
    menu.hidden = !open;
    menuButton.setAttribute("aria-expanded", String(open));
  });

  menu.querySelectorAll("[data-appearance]").forEach((button) => {
    button.addEventListener("click", () => setAppearance(button.dataset.appearance));
  });

  function settleWidgetShell() {
    window.__CW_BRIDGE__.polishWidget().catch(() => {});
    setTimeout(() => {
      window.__CW_BRIDGE__.polishWidget().catch(() => {});
    }, 140);
  }

  sizeSlider.addEventListener("input", () => {
    const value = Number(sizeSlider.value);
    sizeValue.textContent = `${value} × ${value}`;
  });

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
    if (menu.hidden) return;
    if (event.target.closest(".menu, #widget-menu-btn")) return;
    menu.hidden = true;
    menuButton.setAttribute("aria-expanded", "false");
  });

  function renderPulse(days) {
    const host = document.getElementById("widget-pulse");
    const byDate = new Map();
    for (const day of days || []) {
      if (day && day.date) byDate.set(day.date, day);
    }

    const now = new Date();
    const today = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    );
    const end = new Date(today);
    end.setUTCDate(end.getUTCDate() + (6 - today.getUTCDay()));
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - (26 * 7 - 1));

    const cells = [];
    for (let week = 0; week < 26; week += 1) {
      for (let day = 0; day < 7; day += 1) {
        const cursor = new Date(start);
        cursor.setUTCDate(cursor.getUTCDate() + week * 7 + day);
        const iso = cursor.toISOString().slice(0, 10);
        const entry = byDate.get(iso);
        const count = entry ? Number(entry.count) || 0 : 0;
        let level = entry ? Number(entry.level) || 0 : 0;
        if (!level && count > 0) level = count > 9 ? 4 : count > 5 ? 3 : count > 1 ? 2 : 1;
        cells.push(
          `<i class="l${Math.min(4, level)}" title="${iso}: ${count} contribution${count === 1 ? "" : "s"}"></i>`
        );
      }
    }
    host.innerHTML = cells.join("");
  }

  async function refresh() {
    const clean = username.trim().replace(/^@/, "");
    if (!clean) {
      setStatus("Click @username to load a profile.");
      return;
    }
    setStatus("Refreshing…");
    try {
      const data = await window.__CW_BRIDGE__.getJson(clean);
      const rank = data.rank || {};
      const streak = data.streak || {};
      const recent = data.recent || {};
      const calendar = data.calendar || [];
      const total = calendar.reduce((sum, day) => sum + (Number(day.count) || 0), 0);
      const score = Number(rank.score) || 0;

      document.getElementById("widget-level").textContent = rank.level || "—";
      document.getElementById("widget-score").textContent =
        `${score ? score.toFixed(2) : "—"} / 100`;
      document.getElementById("widget-bar").style.width =
        `${Math.max(0, Math.min(100, score))}%`;
      document.getElementById("widget-streak").textContent =
        `${formatNumber(streak.currentStreak)}d`;
      document.getElementById("widget-today").textContent = formatNumber(
        recent.todayCount
      );
      document.getElementById("widget-commits").textContent = formatNumber(
        data.totalCommits
      );
      document.getElementById("widget-total").textContent =
        `${formatNumber(total)} contributions`;
      renderPulse(calendar);

      username = data.login;
      setUserLabel(data.login);
      try {
        localStorage.setItem("cw:username", data.login);
      } catch {
        /* ignore */
      }
      setStatus(
        `Updated ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
      );
      restartIndicator();
    } catch (err) {
      setStatus(err.message || "Could not load profile.", true);
    }
  }

  function openForm() {
    form.hidden = false;
    input.value = username;
    input.focus();
    input.select();
  }

  function closeForm() {
    form.hidden = true;
  }

  userButton.addEventListener("click", openForm);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeForm();
  });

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
  document.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (event.target.closest("button, input, form, a, .menu")) return;
    const tauriWindow = window.__TAURI__?.window?.getCurrentWindow?.();
    tauriWindow?.startDragging?.().catch?.(() => {});
  });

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
      Math.min(720, Math.max(260, Math.round(resizeW / 20) * 20))
    );
    sizeValue.textContent = `${resizeW} × ${resizeH}`;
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
      Math.max(260, Math.round((resizeStart.w + event.screenX - resizeStart.x) / 10) * 10)
    );
    const height = Math.min(
      760,
      Math.max(260, Math.round((resizeStart.h + event.screenY - resizeStart.y) / 10) * 10)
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
  setAppearance(initialAppearance());

  if (new URLSearchParams(window.location.search).get("menu") === "1") {
    menu.hidden = false;
    menuButton.setAttribute("aria-expanded", "true");
  }

  // The desktop shell hides the card while it corrects the WebView2 surface on
  // open, then asks us to fade it in already in the right place.
  window.__CW_WIDGET_HIDE__ = () => {
    const shell = document.querySelector(".shell");
    if (shell) shell.style.transition = "none";
    document.documentElement.classList.add("is-hiding");
  };
  window.__CW_WIDGET_REVEAL__ = () => {
    const shell = document.querySelector(".shell");
    // Restore the fade before un-hiding so the card eases in rather than
    // popping, but never animate the hide.
    if (shell) shell.style.transition = "";
    document.documentElement.classList.remove("is-hiding");
  };
  if (!window.__CW_BRIDGE__.isTauri) {
    window.__CW_WIDGET_REVEAL__();
  } else {
    // The shell reveals us once the WebView2 surface has been corrected.
    window.__CW_WIDGET_HIDE__();
    setTimeout(window.__CW_WIDGET_REVEAL__, 2500);
  }

  setUserLabel(username);
  if (username) refresh();
  setInterval(refresh, 60 * 1000);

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
