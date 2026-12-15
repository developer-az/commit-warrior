(() => {
  const zone = document.getElementById("pet-zone");
  const bubble = document.getElementById("pet-bubble");
  // The anchor (not the text box) is what shows/hides, so the tail animates
  // with the bubble and the text can be replaced without touching it.
  const bubbleAnchor = document.getElementById("pet-bubble-anchor");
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
  // Clip player: WAAPI steps() over background-position-x (144px per frame).
  // Segment ends are exclusive, like the old CSS 0 -> -49*144px travel.
  const FRAME_PX = 144;
  let spriteAnims = [];
  let spritePlanKey = null;
  function cancelSpriteAnims() {
    for (const anim of spriteAnims) {
      try { anim.cancel(); } catch { /* ignore */ }
    }
    spriteAnims = [];
  }
  function animateSegment(from, to, durMs, steps, opts = {}) {
    if (!sprite || typeof sprite.animate !== "function") return null;
    try {
      const anim = sprite.animate(
        [
          { backgroundPositionX: `-${from * FRAME_PX}px` },
          { backgroundPositionX: `-${to * FRAME_PX}px` },
        ],
        {
          duration: durMs,
          easing: `steps(${steps})`,
          iterations: opts.iterations !== undefined ? opts.iterations : Infinity,
          direction: opts.alternate ? "alternate" : "normal",
          fill: opts.fill || "none",
        }
      );
      spriteAnims.push(anim);
      return anim;
    } catch {
      return null;
    }
  }
  function applySprite(state) {
    const preferred = SPRITE_FOR_STATE[state] || "idle";
    spriteWanted = preferred;
    let name = preferred;
    if (!spriteAvailable.has(name)) name = spriteAvailable.has("idle") ? "idle" : null;
    if (!name || !sprite) {
      body.classList.remove("sprite-on");
      spriteName = null;
      spritePlanKey = null;
      cancelSpriteAnims();
      return;
    }
    body.classList.add("sprite-on");
    const isSleepPlan = state === "sleep" && name === "sleep";
    // Walk plays the calmest contiguous idle segment (frames 16-31, paw low
    // and horizontal there) instead of the full waving loop.
    const isWalkPlan = state === "walk" && name === "idle";
    const segment = isSleepPlan ? "sleep" : isWalkPlan ? "16-32" : "0-49";
    const planKey = `${name}|${state}|${segment}`;
    if (name !== spriteName) {
      spriteName = name;
      sprite.style.backgroundImage = `url(/pets/sir-commits/${name}-sheet.webp)`;
    }
    // Same plan reapplied (e.g. a repeated setState) must not restart it;
    // idle -> walk differs by segment, so it still switches.
    if (planKey === spritePlanKey && spriteAnims.length) return;
    spritePlanKey = planKey;
    cancelSpriteAnims();
    if (isSleepPlan) {
      // Intro once (awake -> eyes closing), then ping-pong the droopy tail
      // of the sheet; never snap back to frame 0.
      const intro = animateSegment(0, 16, 1333, 16, { iterations: 1, fill: "forwards" });
      if (intro) {
        intro.onfinish = () => {
          if (spritePlanKey !== planKey || body.dataset.state !== "sleep") return;
          cancelSpriteAnims();
          animateSegment(16, 49, 2750, 33, { alternate: true });
        };
      }
    } else if (isWalkPlan) {
      animateSegment(16, 32, 560, 16);
    } else {
      animateSegment(0, 49, 4083, 49);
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
  // He wants to sleep but is still settling onto a shelf/floor (see roamStep);
  // only fallAsleep() promotes this to the held sleeping state.
  let wantSleep = false;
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
    // Sleep is held: nothing may change his state until wake() clears
    // `sleeping` (callers that wake do so before their setState calls).
    if (sleeping && state !== "sleep") return;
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
          // Through setState (not a bare dataset write) so the WAAPI clip
          // plan follows the reverted state instead of looping the old clip.
          setState(baseState());
        }
      }, revertAfterMs);
    }
  }
  let faceInitialized = false;
  let turnTimer = null;
  function faceDir() {
    const left = roaming.dir < 0;
    const flipped = faceInitialized && body.classList.contains("face-left") !== left;
    body.classList.toggle("face-left", left);
    faceInitialized = true;
    if (!flipped || !sprite || !sprite.parentElement) return;
    const wrap = sprite.parentElement; // .bob-wrap
    wrap.classList.remove("turning");
    void wrap.offsetWidth; // restart the squash if flips come fast
    wrap.classList.add("turning");
    clearTimeout(turnTimer);
    turnTimer = setTimeout(() => wrap.classList.remove("turning"), 140);
  }

  let bubbleTimer = null;
  function say(text, ms = 3200) {
    bubble.textContent = text;
    bubble.classList.toggle("long", text.length > 34);
    bubbleAnchor.classList.add("show");
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubbleAnchor.classList.remove("show"), ms);
  }
  function hush() {
    clearTimeout(bubbleTimer);
    bubbleAnchor.classList.remove("show");
  }

  // Ignore-based sleep: drifting off when unattended; attention wakes him.
  let idleTimer = null;
  function armSleepTimer() {
    if (TEST_MODE) return; // showcase drives sleep explicitly
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!dragging) {
        roaming.mode = "idle";
        wantSleep = true;
        hush();
      }
    }, 75000);
  }
  function wake() {
    const wasSleeping = sleeping;
    const wasWantSleep = wantSleep;
    sleeping = false;
    wantSleep = false;
    if (typeof sleepCapTimer !== "undefined") clearTimeout(sleepCapTimer);
    if (body.dataset.state === "sleep") setState("idle");
    if (wasSleeping || wasWantSleep) roaming.until = Date.now() + 3000;
    armSleepTimer();
  }
  // Held sleep is capped: he naps, then gets up on his own. An unbounded
  // sleep turned him into a permanent statue whenever a click missed his
  // (window-margin-trimmed) hit area — the "does nothing, can't be moved"
  // failure — so attention wakes him early and this timer guarantees he
  // resumes roaming even if nobody ever reaches him.
  const SLEEP_CAP_MS = 150000;
  let sleepCapTimer = null;
  function fallAsleep() {
    wantSleep = false;
    sleeping = true;
    roaming.mode = "idle";
    moveAccX = 0;
    moveAccY = 0;
    hush();
    setState("sleep");
    clearTimeout(sleepCapTimer);
    sleepCapTimer = setTimeout(() => {
      if (sleeping) wake();
    }, SLEEP_CAP_MS);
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
    "off to patrol!",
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
      // Nap: settle where he stands, then sleep (capped — see fallAsleep).
      roaming.mode = "idle";
      roaming.until = now + 9000;
      wantSleep = true;
      hush();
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
      // Settling comes before the sleeping early-out: he stays awake (idle)
      // until his feet reach the shelf top under him, else the work-area
      // floor, and only then becomes held-sleeping.
      if (wantSleep && !sleeping && !dragging && !press) {
        if (body.dataset.state !== "idle") setState("idle");
        // Browser stub movePet never actually moves the window, so settling
        // would never converge there; finish immediately instead.
        if (!bridge || !bridge.movePet || bridge.isTauri === false || !bridge.petShelves) {
          fallAsleep();
          return;
        }
        if (!petPos) {
          const res = await bridge.movePet(0, 0);
          if (res && typeof res.x === "number") petPos = res;
          if (!petPos) {
            fallAsleep();
            return;
          }
        }
        let data;
        try {
          data = await getShelves();
        } catch {
          fallAsleep();
          return;
        }
        const feet = petPos.y + petPos.h;
        const cx = petPos.x + petPos.w / 2;
        const shelves = (data && data.shelves) || [];
        const inRange = (s) => cx >= s[0] - petPos.w / 2 && cx <= s[1] + petPos.w / 2;
        const under = shelves
          .filter((s) => inRange(s) && s[2] >= feet - 2)
          .sort((a, b) => a[2] - b[2])[0];
        const floorFeet = data && data.work ? data.work[1] + data.work[3] : feet;
        const targetTop = under ? under[2] : floorFeet;
        if (Math.abs(targetTop - feet) <= 2) {
          fallAsleep();
          return;
        }
        const dyCap = CLIMB_SPEED * dt;
        moveAccY += Math.max(-dyCap, Math.min(dyCap, targetTop - feet));
        const intDy = Math.trunc(moveAccY);
        if (intDy !== 0) {
          moveAccY -= intDy;
          const res = await bridge.movePet(0, intDy);
          if (res && typeof res.x === "number") petPos = res;
          if (petPos && Math.abs(targetTop - (petPos.y + petPos.h)) <= 2) fallAsleep();
        }
        return;
      }
      if (!roamingEnabled || sleeping || dragging || press) {
        if (sleeping) hush();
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
        if (sleeping) {
          hush();
        } else if (roaming.mode !== "walk" || Math.random() < 0.4) {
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
  function releaseCapture(event) {
    try {
      if (event && event.pointerId !== undefined && zone.hasPointerCapture(event.pointerId)) {
        zone.releasePointerCapture(event.pointerId);
      }
    } catch { /* ignore */ }
  }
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
      releaseCapture(event);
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
    releaseCapture(event);
    if (bridge && bridge.openWidgetFromPet) bridge.openWidgetFromPet().catch(() => {});
  });
  zone.addEventListener("pointerenter", () => {
    if (sleeping) return; // held sleep: hovering must not wake or wave him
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
      if (sleeping) return; // stay silent while he sleeps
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
      const levelUp = Boolean(level && prev && level !== prev.level);

      // While sleeping: track the numbers silently, except a rank level-up,
      // which wakes him first so the guard lets the celebration through.
      if (sleeping && !levelUp) {
        prev = { today, level, streakDays };
        return;
      }
      if (levelUp) {
        wake(); // also clears wantSleep if he was still settling into a nap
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
      if (sleeping) return;
      setState("wait", 2000);
      say("Couldn't load — I'll retry", 3600);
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
        // No auto-open: clicking him is the user's gesture, in test mode too.
        setState("jump", 1200);
        say("click me for stats!", 3800);
      },
      () => {
        roaming.dir = -1;
        faceDir();
        roaming.mode = "walk";
        roaming.until = Date.now() + 7000;
        setState("walk");
        say("off to patrol!", 3500);
      },
      () => {
        roaming.mode = "idle";
        sleeping = true; // before setState: the held-sleep guard requires it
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
    const SLEEP_STEP = 4;
    let cycleIndex = 0;
    const runCycle = () => {
      const idx = cycleIndex % cycle.length;
      // Every non-sleep step clears held sleep first, or the setState guard
      // would block the showcase from leaving the sleep pose.
      if (idx !== SLEEP_STEP) {
        sleeping = false;
        wantSleep = false;
      }
      cycle[idx]();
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
