(() => {
  const zone = document.getElementById("pet-zone");
  const bubble = document.getElementById("pet-bubble");
  const sprite = document.getElementById("pet-sprite");
  // Showcase/test mode (CW_PET_TEST=1): cycles every state on a loop.
  const TEST_MODE =
    window.__CW_PET_TEST__ === true ||
    new URLSearchParams(location.search).get("test") === "1";
  const bridge = window.__CW_BRIDGE__;

  // Accent gradients are shared with the widget: cape follows the same pick.
  const ACCENTS = {
    mint: ["#45e06a", "#58a6ff"],
    peach: ["#ff8fab", "#ff8a5c"],
    grape: ["#a78bfa", "#58a6ff"],
    sunset: ["#ffd166", "#ff6b9d"],
    lagoon: ["#5eead4", "#2ea043"],
    mono: ["#ffffff", "#9fb0c3"],
  };
  function applyAccent() {
    let name = "mint";
    let custom = null;
    try {
      name = localStorage.getItem("cw:accent") || "mint";
      custom = localStorage.getItem("cw:accent-custom");
    } catch {
      /* ignore */
    }
    const root = document.documentElement.style;
    if (name === "custom" && custom) {
      root.setProperty("--a-from", custom);
      root.setProperty("--a-to", custom);
      return;
    }
    const [from, to] = ACCENTS[name] || ACCENTS.mint;
    root.setProperty("--a-from", from);
    root.setProperty("--a-to", to);
  }
  applyAccent();
  window.addEventListener("storage", (event) => {
    if (event.key === "cw:accent" || event.key === "cw:accent-custom") applyAccent();
    if (event.key === "cw:pet-roam") {
      roamingEnabled = event.newValue !== "off";
      if (!roamingEnabled && roaming.mode === "walk") {
        roaming.mode = "idle";
        roaming.until = 0;
        if (!sleeping) setState("idle");
      }
    }
    if (event.key === "cw:pet" && event.newValue === "off" && bridge.hidePet) {
      bridge.hidePet().catch(() => {});
    }
  });

  let petOff = false;
  try {
    petOff = localStorage.getItem("cw:pet") === "off";
  } catch {
    /* ignore */
  }
  if (petOff && bridge && bridge.hidePet) {
    bridge.hidePet().catch(() => {});
    return;
  }

  const body = document.body;

  // Generated sprite take: sprite sheets per state, preloaded up front.
  // A state whose clip is missing falls back to the idle sprite, and if
  // even idle failed to load the hand-drawn SVG underneath remains.
  const SPRITE_FOR_STATE = {
    idle: "idle",
    walk: "idle",
    wait: "wave",
    wave: "wave",
    jump: "jump",
    sleep: "sleep",
    carry: "carry",
  };
  const spriteAvailable = new Set();
  const spriteFailed = new Set();
  let spriteName = null;
  let spriteWanted = "idle";
  function applySprite(state) {
    const preferred = SPRITE_FOR_STATE[state] || "idle";
    spriteWanted = preferred;
    let name = preferred;
    if (!spriteAvailable.has(name)) name = spriteAvailable.has("idle") ? "idle" : null;
    if (!name || !sprite) {
      body.classList.remove("sprite-on");
      spriteName = null;
      return;
    }
    body.classList.add("sprite-on");
    if (name !== spriteName) {
      spriteName = name;
      sprite.style.backgroundImage = `url(/pets/sir-commits/${name}-sheet.webp)`;
      // Restart the steps() animation so each clip starts at frame 0.
      sprite.classList.remove("play");
      void sprite.offsetWidth;
      sprite.classList.add("play");
    }
  }
  for (const name of ["idle", "wave", "jump", "sleep", "carry"]) {
    const img = new Image();
    img.onload = () => {
      spriteAvailable.add(name);
      if (spriteWanted === name || (name === "idle" && !spriteName)) applySprite(body.dataset.state);
    };
    img.onerror = () => spriteFailed.add(name);
    img.src = `/pets/sir-commits/${name}-sheet.webp`;
  }

  let sleeping = false;
  let roamingEnabled = true;
  try {
    roamingEnabled = localStorage.getItem("cw:pet-roam") !== "off";
  } catch {
    /* ignore */
  }
  const roaming = { mode: "idle", dir: -1, until: Date.now() + 2500 };

  function baseState() {
    if (sleeping) return "sleep";
    if (roamingEnabled && roaming.mode === "walk") return "walk";
    return "idle";
  }
  let stateRequest = 0;
  function setState(state, revertAfterMs) {
    const stamp = ++stateRequest;
    body.dataset.state = state;
    applySprite(state);
    // Sprite clips loop over ~4s; let wave/jump play to the loop point
    // instead of cutting them off at the SVG-era sub-second durations.
    if (revertAfterMs && body.classList.contains("sprite-on") && (state === "wave" || state === "jump")) {
      revertAfterMs = Math.max(revertAfterMs, 3900);
    }
    if (revertAfterMs) {
      setTimeout(() => {
        if (stamp === stateRequest && body.dataset.state === state) {
          body.dataset.state = baseState();
        }
      }, revertAfterMs);
    }
  }
  function faceDir() {
    body.classList.toggle("face-left", roaming.dir < 0);
  }

  let bubbleTimer = null;
  function say(text, ms = 3200) {
    bubble.textContent = text;
    bubble.classList.toggle("long", text.length > 30);
    bubble.classList.add("show");
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove("show"), ms);
  }
  function hush() {
    clearTimeout(bubbleTimer);
    bubble.classList.remove("show");
  }

  // Ignore-based sleep: drifting off when unattended; attention wakes him.
  let idleTimer = null;
  function armSleepTimer() {
    if (TEST_MODE) return; // showcase drives sleep explicitly
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!dragging) {
        sleeping = true;
        roaming.mode = "idle";
        setState("sleep");
      }
    }, 75000);
  }
  function wake() {
    const wasSleeping = sleeping;
    sleeping = false;
    if (body.dataset.state === "sleep") setState("idle");
    if (wasSleeping) roaming.until = Date.now() + 3000;
    armSleepTimer();
  }
  armSleepTimer();

  // Blink on a human-ish irregular beat (only matters when eyes are open).
  (function blink() {
    setTimeout(() => {
      body.classList.add("blink");
      setTimeout(() => body.classList.remove("blink"), 150);
      blink();
    }, 2600 + Math.random() * 2000);
  })();

  // --- Roaming: patrol the bottom of the screen, rest, nap ----------------
  const PHRASES = [
    "off to patrol the desktop",
    "tiny paws, big goals",
    "I believe in your streak",
    "one more quest?",
    "commits fear me",
    "staying hydrated — you too",
    "the tabs look lovely today",
    "psst. click me for stats",
  ];
  let phraseAt = Date.now() + 30000;
  let firstRoam = true;
  function pickRoamAction(now) {
    faceDir();
    // First outing is always a walk into the screen — no nap before the
    // user has seen him move at least once.
    const r = firstRoam ? 0 : Math.random();
    firstRoam = false;
    if (r < 0.5) {
      roaming.mode = "walk";
      roaming.until = now + 4000 + Math.random() * 5000;
      if (Math.random() < 0.3) roaming.dir *= -1;
      faceDir();
      if (!sleeping) setState("walk");
    } else if (r < 0.68) {
      roaming.mode = "idle";
      roaming.until = now + 1500 + Math.random() * 2500;
      if (!sleeping) setState("wave", 1200);
    } else if (r < 0.84) {
      roaming.mode = "idle";
      roaming.until = now + 2500 + Math.random() * 3500;
      if (!sleeping) setState("idle");
    } else {
      roaming.mode = "idle";
      roaming.until = now + 9000;
      sleeping = true;
      setState("sleep");
      setTimeout(() => {
        sleeping = false;
        if (body.dataset.state === "sleep") setState("idle");
        roaming.until = 0;
      }, 9000);
    }
  }
  // Window-top shelves: he walks along the top edge of whatever window his
  // feet are on, drops to the next shelf below at an edge, and lands on the
  // work-area floor (taskbar top) when nothing is underneath.
  let petPos = null;
  let shelvesCache = { at: 0, data: null };
  let roamingBusy = false;
  // Smooth movement: the native window only accepts integer physical-pixel
  // deltas, so accumulate fractional motion at rAF rate and emit whole
  // pixels as they accrue (the old 4px-per-120ms stepping visibly lurched).
  const WALK_SPEED = 48; // physical px/s
  const CLIMB_SPEED = 90; // physical px/s vertical shelf seeking
  let moveAccX = 0;
  let moveAccY = 0;
  let lastRoamAt = performance.now();
  let lastRoamDir = 0;
  async function getShelves() {
    const now = Date.now();
    if (shelvesCache.data && now - shelvesCache.at < 500) return shelvesCache.data;
    const data = await bridge.petShelves();
    shelvesCache = { at: now, data };
    return data;
  }
  async function roamStep(rafT) {
    const stamp = typeof rafT === "number" ? rafT : performance.now();
    const dt = Math.min(0.1, Math.max(0, (stamp - lastRoamAt) / 1000));
    lastRoamAt = stamp;
    if (roamingBusy) return;
    roamingBusy = true;
    try {
      if (!roamingEnabled || sleeping || dragging || press) {
        moveAccX = 0;
        moveAccY = 0;
        return;
      }
      const now = Date.now();
      if (now >= roaming.until && !TEST_MODE) pickRoamAction(now);
      if (roaming.mode === "walk" && bridge.movePet) {
        if (roaming.dir !== lastRoamDir) {
          moveAccX = 0;
          lastRoamDir = roaming.dir;
        }
        let dyFloat = 0;
        if (petPos && bridge.petShelves) {
          try {
            const data = await getShelves();
            const feet = petPos.y + petPos.h;
            const cx = petPos.x + petPos.w / 2;
            const shelves = data.shelves || [];
            const inRange = (s) => cx >= s[0] - petPos.w / 2 && cx <= s[1] + petPos.w / 2;
            const under = shelves
              .filter(inRange)
              .sort((a, b) => Math.abs(a[2] - feet) - Math.abs(b[2] - feet))[0];
            // A window whose bottom edge rests near his feet is climbable:
            // he scrambles up its face and walks along its top.
            const climb = shelves.find(
              (s) => inRange(s) && s[3] >= feet - 140 && s[3] <= feet + 36 && s[2] < feet - 40
            );
            const floorFeet = data.work ? data.work[1] + data.work[3] : feet;
            const targetTop = climb ? climb[2] : under ? under[2] : null;
            const dyCap = CLIMB_SPEED * dt;
            if (targetTop !== null) dyFloat = Math.max(-dyCap, Math.min(dyCap, targetTop - feet));
            else if (feet < floorFeet - 2) dyFloat = dyCap; // nothing below: fall
          } catch {
            dyFloat = 0;
          }
        }
        moveAccX += roaming.dir * WALK_SPEED * dt;
        moveAccY += dyFloat;
        const intDx = Math.trunc(moveAccX);
        const intDy = Math.trunc(moveAccY);
        if (intDx !== 0 || intDy !== 0) {
          moveAccX -= intDx;
          moveAccY -= intDy;
          const prevX = petPos ? petPos.x : null;
          const res = await bridge.movePet(intDx, intDy);
          if (res && typeof res.x === "number") petPos = res;
          if (prevX !== null && res && res.x === prevX && intDy === 0) {
            roaming.dir *= -1;
            moveAccX = 0;
            faceDir();
            roaming.mode = "idle";
            roaming.until = Date.now() + 1800;
            setState("wave", 1100);
          }
        }
      } else {
        moveAccX = 0;
        moveAccY = 0;
      }
      if (now >= phraseAt) {
        phraseAt = now + 40000 + Math.random() * 30000;
        if (roaming.mode !== "walk" || Math.random() < 0.4) {
          say(PHRASES[Math.floor(Math.random() * PHRASES.length)], 2800);
        }
      }
    } finally {
      roamingBusy = false;
    }
  }
  function roamLoop(t) {
    roamStep(t);
    requestAnimationFrame(roamLoop);
  }
  requestAnimationFrame(roamLoop);
  faceDir();

  // --- Click vs drag, plus eyes that follow the cursor locally ------------
  let press = null;
  let dragging = false;
  zone.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    press = { x: event.screenX, y: event.screenY, t: Date.now() };
    dragging = false;
    wake();
    try { zone.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  });
  zone.addEventListener("pointermove", (event) => {
    // Eyes follow the cursor while it is over the pet (cheap, local only).
    const rect = zone.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const dx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
      const dy = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      document.documentElement.style.setProperty("--look-x", `${(dx * 3).toFixed(1)}px`);
      document.documentElement.style.setProperty("--look-y", `${(dy * 2).toFixed(1)}px`);
    }
    if (!press || dragging) return;
    const moved = Math.hypot(event.screenX - press.x, event.screenY - press.y);
    if (moved > 7) {
      dragging = true;
      setState("carry");
      if (bridge && bridge.startDrag) bridge.startDrag().catch(() => {});
      setTimeout(() => {
        if (dragging) {
          dragging = false;
          press = null;
          setState(baseState());
          roaming.until = Date.now() + 2000;
        }
      }, 4000);
    }
  });
  zone.addEventListener("pointerleave", () => {
    document.documentElement.style.setProperty("--look-x", "0px");
    document.documentElement.style.setProperty("--look-y", "0px");
  });
  function endPress(event) {
    if (!press) return;
    const quick = Date.now() - press.t < 450;
    const wasDragging = dragging;
    press = null;
    dragging = false;
    petPos = null; // position changed under the native drag; re-learn on next step
    if (body.dataset.state === "carry") setState(baseState());
    if (!wasDragging) roaming.until = Date.now() + 2500;
    if (!wasDragging && quick && (event.type === "pointerup" || event.type === "click")) {
      wake();
      setState("jump", 600);
      hush();
      if (bridge && bridge.openWidgetFromPet) bridge.openWidgetFromPet().catch(() => {});
    }
    armSleepTimer();
  }
  zone.addEventListener("pointerup", endPress);
  zone.addEventListener("pointercancel", endPress);
  zone.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    wake();
    setState("wave", 900);
    if (bridge && bridge.openWidgetFromPet) bridge.openWidgetFromPet().catch(() => {});
  });
  zone.addEventListener("pointerenter", () => {
    wake();
    if (body.dataset.state === "idle" || body.dataset.state === "walk") setState("wave", 1200);
  });

  // --- Reactions to real GitHub data --------------------------------------
  function username() {
    try {
      return (localStorage.getItem("cw:username") || "").trim();
    } catch {
      return "";
    }
  }
  let prev = null;
  async function refresh() {
    if (TEST_MODE) {
      // Keep prev fresh but let the showcase cycle drive states/bubbles.
      const testName = username().replace(/^@/, "");
      if (testName) {
        try {
          const data = await bridge.getJson(testName);
          prev = {
            today: Number(data.recent?.todayCount) || 0,
            level: data.rank?.level || "",
            streakDays: Number(data.streak?.currentStreak) || 0,
          };
        } catch {
          /* ignore */
        }
      }
      return;
    }
    const name = username().replace(/^@/, "");
    if (!name) {
      setState("wait", 2500);
      say("Click me to set your @name", 4000);
      return;
    }
    try {
      const data = await bridge.getJson(name);
      const rank = data.rank || {};
      const streak = data.streak || {};
      const recent = data.recent || {};
      const today = Number(recent.todayCount) || 0;
      const streakDays = Number(streak.currentStreak) || 0;
      const level = rank.level || "";
      const first = !prev;

      if (level && prev && level !== prev.level) {
        setState("jump", 700);
        say(`Level ${level}!`, 3600);
      } else if (!first && today > prev.today) {
        setState("jump", 600);
        say(`+${today - prev.today} today — nice!`, 3200);
      } else if (first && today > 0) {
        setState("wave", 1200);
        say(`${today} today — looking sharp`, 3600);
      } else if (today === 0 && streakDays > 0) {
        const hour = new Date().getHours();
        if (hour >= 18 || first) {
          setState("wave", 1200);
          say(`Your ${streakDays}d streak is one commit away`, 4000);
        }
      } else if (!first && level) {
        setState("wave", 1000);
      }
      prev = { today, level, streakDays };
    } catch {
      setState("wait", 2000);
      say("Couldn't load just now — I'll keep trying", 3600);
    }
  }

  if (username()) {
    refresh();
  } else if (!TEST_MODE) {
    setTimeout(() => say("Click me to open your stats", 4500), 900);
  }
  setInterval(refresh, 60 * 1000);

  // --- Showcase/test mode: loop every state + bubble + the real widget ---
  if (TEST_MODE) {
    const cycle = [
      () => {
        setState("wave", 4500);
        say("Your 24 day streak is one commit away", 4200);
      },
      () => {
        setState("jump", 3900);
        say("+6 today — nice!", 3000);
      },
      () => {
        setState("idle");
        say("click me — the widget opens!", 3800);
        if (bridge.openWidgetFromPet) bridge.openWidgetFromPet().catch(() => {});
        setTimeout(() => {
          if (bridge.closeWidget) bridge.closeWidget().catch(() => {});
        }, 6000);
      },
      () => {
        roaming.dir = -1;
        faceDir();
        roaming.mode = "walk";
        roaming.until = Date.now() + 7000;
        setState("walk");
        say("off to patrol the desktop", 3500);
      },
      () => {
        roaming.mode = "idle";
        setState("sleep");
      },
      () => {
        setState("carry", 4500);
        say("being carried!", 3000);
      },
      () => {
        setState("wait", 4200);
        say("click me to set your @name", 3800);
      },
    ];
    let cycleIndex = 0;
    const runCycle = () => {
      cycle[cycleIndex % cycle.length]();
      cycleIndex += 1;
    };
    runCycle();
    setInterval(runCycle, 4500);
  }

  // Reveal only after layout + first paint are committed, so WebView2 never
  // flashes its opaque backing window behind the sprite. Also give the idle
  // sprite a brief chance to load so the first frame is the sprite, not a
  // flash of SVG that then swaps (capped so a slow disk never hides him).
  if (bridge && bridge.revealPet) {
    const revealWhenReady = async () => {
      const started = Date.now();
      while (!spriteAvailable.has("idle") && !spriteFailed.has("idle") && Date.now() - started < 1500) {
        await new Promise((r) => setTimeout(r, 50));
      }
      bridge.revealPet().catch(() => {});
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (document.fonts && document.fonts.ready) {
          document.fonts.ready.then(revealWhenReady);
        } else {
          revealWhenReady();
        }
      });
    });
  }
})();
