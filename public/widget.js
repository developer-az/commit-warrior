(() => {
  const form = document.getElementById("widget-form");
  const input = document.getElementById("widget-user");
  const userButton = document.getElementById("widget-user-btn");
  const statusLine = document.getElementById("widget-status");
  const menu = document.getElementById("widget-menu");
  const menuButton = document.getElementById("widget-menu-btn");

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

  function applySize() {
    document.documentElement.dataset.size = widgetSize;
    const [width, height] = SIZES[widgetSize];
    window.__CW_BRIDGE__.fitWidget(
      Math.round(width * dpr),
      Math.round(height * dpr)
    ).catch(() => {});
    try {
      localStorage.setItem("cw:size", widgetSize);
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

  menu.querySelectorAll("[data-size]").forEach((button) => {
    button.addEventListener("click", () => {
      widgetSize = button.dataset.size;
      applySize();
      menu.hidden = true;
      menuButton.setAttribute("aria-expanded", "false");
    });
  });

  document.getElementById("refresh-toggle").addEventListener("click", () => {
    refreshIndicator = !refreshIndicator;
    applyIndicator();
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

  applySize();
  applyIndicator();
  setAppearance(initialAppearance());
  setUserLabel(username);
  if (username) refresh();
  setInterval(refresh, 60 * 1000);
})();
