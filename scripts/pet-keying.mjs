// Blue-screen keying for pet clips. The kitten is rendered on a flat blue
// backdrop; frames are decoded by ffmpeg to raw RGBA at 256px and keyed here
// instead of with ffmpeg's colorkey, which left a magenta/blue fringe on the
// soft baby fur. Keying on YCbCr chroma distance ignores the backdrop's mild
// brightness gradient, then edge pixels are decontaminated against the key
// color and any remaining blue spill is clamped away.

const OFFSET = 128;
const CORNER = 8;

export function rgbToCbCr(r, g, b) {
  return [
    OFFSET + (-0.168736 * r - 0.331264 * g + 0.5 * b),
    OFFSET + (0.5 * r - 0.418688 * g - 0.081312 * b),
  ];
}

// Average the four 8x8 corner patches to estimate the backdrop color.
export function estimateKey(rgba, size) {
  let r = 0, g = 0, b = 0, n = 0;
  const corners = [
    [0, 0],
    [size - CORNER, 0],
    [0, size - CORNER],
    [size - CORNER, size - CORNER],
  ];
  for (const [cx, cy] of corners) {
    for (let y = cy; y < cy + CORNER; y++) {
      for (let x = cx; x < cx + CORNER; x++) {
        const i = (y * size + x) * 4;
        r += rgba[i];
        g += rgba[i + 1];
        b += rgba[i + 2];
        n++;
      }
    }
  }
  return [r / n, g / n, b / n];
}

// Key one RGBA frame in place. `t0`/`t1` are chroma distances: below t0 the
// pixel is backdrop (alpha 0), above t1 it is solid fur (alpha 255).
export function keyBlueScreenFrame(rgba, size, { key, t0 = 18, t1 = 64, despill = true } = {}) {
  const K = key ?? estimateKey(rgba, size);
  const [cbK, crK] = rgbToCbCr(K[0], K[1], K[2]);
  let clear = 0, partial = 0, opaque = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const [cb, cr] = rgbToCbCr(r, g, b);
    const d = Math.hypot(cb - cbK, cr - crK);
    let a = (d - t0) / (t1 - t0);
    a = a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a);
    if (a <= 0.02) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0;
      clear++;
      continue;
    }
    let R = r, G = g, B = b;
    if (a < 1) {
      // Undo the linear blend with the backdrop so fur edges keep their color.
      R = Math.min(255, Math.max(0, (r - (1 - a) * K[0]) / a));
      G = Math.min(255, Math.max(0, (g - (1 - a) * K[1]) / a));
      B = Math.min(255, Math.max(0, (b - (1 - a) * K[2]) / a));
      partial++;
    } else {
      opaque++;
    }
    if (despill) {
      // Warm/neutral fur never has more blue than red or green; clamp spill.
      const cap = Math.max(R, G);
      if (B > cap && R + G > B * 0.4) B = cap;
    }
    rgba[i] = Math.round(R);
    rgba[i + 1] = Math.round(G);
    rgba[i + 2] = Math.round(B);
    rgba[i + 3] = Math.round(a * 255);
  }
  return { clear, partial, opaque };
}
