const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { estimateKey, keyBlueScreenFrame } = require("../scripts/pet-keying.mjs");

const SIZE = 64;
const BG = [8, 64, 232];
const FUR = [244, 222, 192];

function frameWith(pixelAt) {
  const buf = Buffer.alloc(SIZE * SIZE * 4);
  for (let i = 0; i < buf.length; i += 4) {
    const px = i / 4;
    const [r, g, b] = pixelAt(px % SIZE, Math.floor(px / SIZE));
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = 255;
  }
  return buf;
}

describe("blue-screen pet keying", () => {
  it("clears the backdrop and keeps fur opaque", () => {
    const buf = frameWith((x, y) => (x >= 24 && x <= 39 && y >= 24 && y <= 39 ? FUR : BG));
    const key = estimateKey(buf, SIZE);
    assert.ok(Math.abs(key[0] - BG[0]) < 1 && Math.abs(key[2] - BG[2]) < 1);
    keyBlueScreenFrame(buf, SIZE, { key });
    assert.equal(buf[3], 0);
    const center = (31 * SIZE + 31) * 4;
    assert.equal(buf[center + 3], 255);
    assert.ok(buf[center] > 230 && buf[center + 1] > 200);
    assert.ok(buf[center + 2] <= Math.max(buf[center], buf[center + 1]));
  });

  it("gives blended edge pixels partial alpha and loses blue spill", () => {
    const mix = (a) => FUR.map((v, c) => Math.round(a * v + (1 - a) * BG[c]));
    const buf = frameWith((x, y) => (x === 32 && y === 32 ? mix(0.25) : BG));
    keyBlueScreenFrame(buf, SIZE, { key: BG });
    const i = (32 * SIZE + 32) * 4;
    const alpha = buf[i + 3] / 255;
    assert.ok(alpha > 0.05 && alpha < 0.95, `alpha=${alpha}`);
    assert.ok(buf[i + 2] <= Math.max(buf[i], buf[i + 1]), "blue channel should be despilled");
    assert.ok(buf[i] > 140, `edge color should be decontaminated, got r=${buf[i]}`);
  });

  it("does not key out the sage collar", () => {
    const collar = [126, 152, 108];
    const buf = frameWith(() => collar);
    keyBlueScreenFrame(buf, SIZE, { key: BG });
    const i = (5 * SIZE + 5) * 4;
    assert.equal(buf[i + 3], 255);
    assert.ok(Math.abs(buf[i] - collar[0]) <= 1);
  });
});
