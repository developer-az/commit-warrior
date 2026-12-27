// Whether the pet is switched on (localStorage "cw:pet"), kept in step with every
// way of switching it: the widget writes the key, while the tray only shows or
// hides the window. So a window that becomes visible while the key says "off"
// was switched on from the tray, and the key is corrected here.
window.__CW_PET_SWITCH__ = ({ hide, onChange }) => {
  const KEY = "cw:pet";
  const read = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  let off = false;
  // The window can flicker through "visible" while it is created or before our
  // own hide lands. Only a hidden page seen after that hide can count as shown.
  let hideDone = false;
  let sawHidden = false;
  let round = 0;

  function turnOff() {
    off = true;
    hideDone = false;
    sawHidden = false;
    const mine = ++round;
    const settle = () => {
      if (mine !== round) return;
      hideDone = true;
      sawHidden = document.hidden;
    };
    Promise.resolve(hide()).then(settle, settle);
  }
  document.addEventListener("visibilitychange", () => {
    if (!off || !hideDone) return;
    if (document.hidden) {
      sawHidden = true;
    } else if (sawHidden) {
      off = false;
      round++;
      try {
        localStorage.setItem(KEY, "on");
      } catch {
        /* ignore */
      }
      onChange(true);
    }
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY) return;
    const nowOff = event.newValue === "off";
    if (nowOff === off) return;
    if (nowOff) {
      turnOff();
    } else {
      off = false;
      round++;
    }
    onChange(!nowOff);
  });
  if (read() === "off") turnOff();
  return { isOff: () => off };
};
