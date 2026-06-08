/* FOUNDRY-BUILT · QR Code — shared core engine (pure, zero dependencies).
   Our own byte-mode QR encoder: GF(256) arithmetic, Reed-Solomon error correction,
   block interleaving, all 8 data masks with penalty scoring, BCH format/version info.
   Versions 1..10 (covers URLs/text up to ~270 bytes). UMD: window.QrCore / require.
   No library — built from the ISO/IEC 18004 spec. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.QrCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- GF(256), primitive 0x11d, generator 2 ---------- */
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const gmul = (a, b) => (a === 0 || b === 0) ? 0 : EXP[LOG[a] + LOG[b]];

  function rsGenPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= gmul(poly[j], EXP[i]);
        next[j + 1] ^= poly[j];
      }
      poly = next;
    }
    // built little-endian (index = power); rsEncode wants big-endian (leading coeff first)
    return poly.reverse(); // length deg+1, poly[0] = leading coeff = 1
  }

  function rsEncode(data, ecLen) {
    const gen = rsGenPoly(ecLen);
    const res = new Array(ecLen).fill(0);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.shift(); res.push(0);
      if (factor !== 0) for (let j = 0; j < ecLen; j++) res[j] ^= gmul(gen[j + 1], factor);
    }
    return res;
  }

  /* ---------- per-version tables (v1..v10) ---------- */
  // total codewords (data+ec) per version
  const TOTAL_CW = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
  // remainder bits per version
  const REMAINDER = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
  // alignment-pattern centre coordinates per version (empty for v1)
  const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  // EC blocks: [ecPerBlock, [[blocks, dataPerBlock], ...]] indexed [version-1][LMQH]
  const EC = [
    [[7, [[1, 19]]], [10, [[1, 16]]], [13, [[1, 13]]], [17, [[1, 9]]]],
    [[10, [[1, 34]]], [16, [[1, 28]]], [22, [[1, 22]]], [28, [[1, 16]]]],
    [[15, [[1, 55]]], [26, [[1, 44]]], [18, [[2, 17]]], [22, [[2, 13]]]],
    [[20, [[1, 80]]], [18, [[2, 32]]], [26, [[2, 24]]], [16, [[4, 9]]]],
    [[26, [[1, 108]]], [24, [[2, 43]]], [18, [[2, 15], [2, 16]]], [22, [[2, 11], [2, 12]]]],
    [[18, [[2, 68]]], [16, [[4, 27]]], [24, [[4, 19]]], [28, [[4, 15]]]],
    [[20, [[2, 78]]], [18, [[4, 31]]], [18, [[2, 14], [4, 15]]], [26, [[4, 13], [1, 14]]]],
    [[24, [[2, 97]]], [22, [[2, 38], [2, 39]]], [22, [[4, 18], [2, 19]]], [26, [[4, 14], [2, 15]]]],
    [[30, [[2, 116]]], [22, [[3, 36], [2, 37]]], [20, [[4, 16], [4, 17]]], [24, [[4, 12], [4, 13]]]],
    [[18, [[2, 68], [2, 69]]], [26, [[4, 43], [1, 44]]], [24, [[6, 19], [2, 20]]], [28, [[6, 15], [2, 16]]]]
  ];
  const LEVELS = { L: 0, M: 1, Q: 2, H: 3 };
  const LEVEL_BITS = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };

  function dataCodewords(version, lvl) {
    const [ec, blocks] = EC[version - 1][LEVELS[lvl]];
    let n = 0; for (const [cnt, dpb] of blocks) n += cnt * dpb; return n;
  }

  /* ---------- bit buffer ---------- */
  function BitBuf() { this.bits = []; }
  BitBuf.prototype.put = function (val, len) { for (let i = len - 1; i >= 0; i--) this.bits.push((val >> i) & 1); };

  function encodeData(bytes, version, lvl) {
    const buf = new BitBuf();
    const ccBits = version <= 9 ? 8 : 16;
    buf.put(0b0100, 4);                 // byte mode
    buf.put(bytes.length, ccBits);
    for (const b of bytes) buf.put(b, 8);
    const capBits = dataCodewords(version, lvl) * 8;
    // terminator
    for (let i = 0; i < 4 && buf.bits.length < capBits; i++) buf.bits.push(0);
    // pad to byte
    while (buf.bits.length % 8 !== 0) buf.bits.push(0);
    // pad codewords
    const pad = [0xEC, 0x11]; let pi = 0;
    while (buf.bits.length < capBits) { buf.put(pad[pi & 1], 8); pi++; }
    // -> bytes
    const cw = [];
    for (let i = 0; i < buf.bits.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | buf.bits[i + j]; cw.push(v); }
    return cw;
  }

  function buildCodewords(text, version, lvl) {
    const bytes = (typeof TextEncoder !== "undefined") ? Array.from(new TextEncoder().encode(text))
      : Array.from(Buffer.from(text, "utf8"));
    const data = encodeData(bytes, version, lvl);
    const [ecLen, blockSpec] = EC[version - 1][LEVELS[lvl]];
    const blocks = [];
    let p = 0;
    for (const [cnt, dpb] of blockSpec)
      for (let i = 0; i < cnt; i++) { const d = data.slice(p, p + dpb); p += dpb; blocks.push({ data: d, ec: rsEncode(d, ecLen) }); }
    // interleave data, then ec
    const maxData = Math.max(...blocks.map(b => b.data.length));
    const out = [];
    for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
    for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.ec[i]);
    return { bytes, codewords: out, ecLen, blocks };
  }

  /* ---------- BCH for format / version info ---------- */
  function formatInfo(lvl, mask) {
    const data = (LEVEL_BITS[lvl] << 3) | mask;     // 5 bits
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0b10100110111 << (i - 10);
    return ((data << 10) | rem) ^ 0b101010000010010;  // 15 bits
  }
  function versionInfo(version) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i--) if ((rem >> i) & 1) rem ^= 0b1111100100101 << (i - 12);
    return (version << 12) | rem; // 18 bits
  }

  /* ---------- matrix ---------- */
  function size(v) { return v * 4 + 17; }

  function newMatrix(v) {
    const n = size(v);
    const m = Array.from({ length: n }, () => new Array(n).fill(null)); // null=free
    return m;
  }

  function placeFinder(m, r, c) {
    for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) {
      const rr = r + i, cc = c + j;
      if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
      const inRing = (i >= 0 && i <= 6 && (j === 0 || j === 6)) || (j >= 0 && j <= 6 && (i === 0 || i === 6));
      const inCore = i >= 2 && i <= 4 && j >= 2 && j <= 4;
      m[rr][cc] = (inRing || inCore) ? 1 : 0;
    }
  }

  function placeFunctional(m, v) {
    const n = m.length;
    placeFinder(m, 0, 0); placeFinder(m, 0, n - 7); placeFinder(m, n - 7, 0);
    // timing
    for (let i = 8; i < n - 8; i++) { if (m[6][i] === null) m[6][i] = i % 2 === 0 ? 1 : 0; if (m[i][6] === null) m[i][6] = i % 2 === 0 ? 1 : 0; }
    // dark module
    m[n - 8][8] = 1;
    // alignment
    const ac = ALIGN[v - 1];
    for (const r of ac) for (const c of ac) {
      if ((r <= 7 && c <= 7) || (r <= 7 && c >= n - 8) || (r >= n - 8 && c <= 7)) continue;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++)
        m[r + i][c + j] = (Math.max(Math.abs(i), Math.abs(j)) !== 1) ? 1 : 0;
    }
  }

  function reserveInfo(m, v) {
    const n = m.length;
    const res = Array.from({ length: n }, () => new Array(n).fill(false));
    // format areas
    for (let i = 0; i <= 8; i++) { if (i !== 6) { res[8][i] = true; res[i][8] = true; } }
    for (let i = 0; i < 8; i++) { res[8][n - 1 - i] = true; res[n - 1 - i][8] = true; }
    res[n - 8][8] = true;
    // version areas (v>=7)
    if (v >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { res[i][n - 11 + j] = true; res[n - 11 + j][i] = true; }
    return res;
  }

  function placeData(m, codewords, v) {
    const n = m.length;
    const res = reserveInfo(m, v);
    const bits = [];
    for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
    for (let i = 0; i < REMAINDER[v - 1]; i++) bits.push(0);
    let bi = 0, up = true;
    for (let col = n - 1; col > 0; col -= 2) {
      if (col === 6) col = 5; // skip timing column
      for (let k = 0; k < n; k++) {
        const row = up ? n - 1 - k : k;
        for (let c = 0; c < 2; c++) {
          const cc = col - c;
          if (m[row][cc] === null && !res[row][cc]) { m[row][cc] = bi < bits.length ? bits[bi++] : 0; }
        }
      }
      up = !up;
    }
    return res;
  }

  function maskFn(p) {
    return [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => (r * c) % 2 + (r * c) % 3 === 0,
      (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
      (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0
    ][p];
  }

  // penalty scoring (rules 1-4)
  function penalty(m) {
    const n = m.length; let p = 0;
    // rule 1: runs of 5+
    for (let r = 0; r < n; r++) { let run = 1; for (let c = 1; c < n; c++) { if (m[r][c] === m[r][c - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
    for (let c = 0; c < n; c++) { let run = 1; for (let r = 1; r < n; r++) { if (m[r][c] === m[r - 1][c]) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1; } }
    // rule 2: 2x2 blocks
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const v = m[r][c]; if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += 3; }
    // rule 3: finder-like patterns 1011101 with 4 light
    const pat1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], pat2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    for (let r = 0; r < n; r++) for (let c = 0; c <= n - 11; c++) { if (match(m, r, c, true, pat1) || match(m, r, c, true, pat2)) p += 40; }
    for (let c = 0; c < n; c++) for (let r = 0; r <= n - 11; r++) { if (match(m, r, c, false, pat1) || match(m, r, c, false, pat2)) p += 40; }
    // rule 4: dark ratio
    let dark = 0; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) dark++;
    const ratio = dark / (n * n) * 100; p += Math.floor(Math.abs(ratio - 50) / 5) * 10;
    return p;
  }
  function match(m, r, c, horiz, pat) { for (let k = 0; k < 11; k++) { const v = horiz ? m[r][c + k] : m[r + k][c]; if (v !== pat[k]) return false; } return true; }

  function placeFormat(m, lvl, mask) {
    const n = m.length, fmt = formatInfo(lvl, mask);
    const bit = i => (fmt >> i) & 1;
    // around top-left
    for (let i = 0; i <= 5; i++) m[8][i] = bit(i);
    m[8][7] = bit(6); m[8][8] = bit(7); m[7][8] = bit(8);
    for (let i = 9; i <= 14; i++) m[14 - i][8] = bit(i);
    // around top-right & bottom-left
    for (let i = 0; i <= 7; i++) m[8][n - 1 - i] = bit(i);
    for (let i = 8; i <= 14; i++) m[n - 15 + i][8] = bit(i);
    m[n - 8][8] = 1;
  }
  function placeVersion(m, v) {
    if (v < 7) return;
    const n = m.length, vi = versionInfo(v);
    for (let i = 0; i < 18; i++) {
      const b = (vi >> i) & 1, r = Math.floor(i / 3), c = i % 3;
      m[r][n - 11 + c] = b; m[n - 11 + c][r] = b;
    }
  }

  function generate(text, opts) {
    opts = opts || {};
    const lvl = (opts.ecLevel || "M").toUpperCase();
    if (!(lvl in LEVELS)) throw new Error("ecLevel must be L/M/Q/H");
    // choose smallest fitting version
    const byteLen = ((typeof TextEncoder !== "undefined") ? new TextEncoder().encode(text) : Buffer.from(text, "utf8")).length;
    let version = opts.version || 0;
    if (!version) {
      for (let v = 1; v <= 10; v++) {
        const ccBits = v <= 9 ? 8 : 16;
        const need = 4 + ccBits + byteLen * 8;
        if (need <= dataCodewords(v, lvl) * 8) { version = v; break; }
      }
      if (!version) throw new Error("Text too long for versions 1–10 at level " + lvl);
    }
    const { codewords } = buildCodewords(text, version, lvl);

    // base matrix with functional patterns + data placed
    const base = newMatrix(version);
    placeFunctional(base, version);
    const res = placeData(base, codewords, version);

    // functional-module map (everything not data): reserved info OR non-null after functional but before data?
    // Simpler: mark functional = cells set by placeFunctional (we re-derive)
    const func = Array.from({ length: base.length }, () => new Array(base.length).fill(false));
    {
      const tmp = newMatrix(version); placeFunctional(tmp, version);
      for (let r = 0; r < tmp.length; r++) for (let c = 0; c < tmp.length; c++) if (tmp[r][c] !== null) func[r][c] = true;
      const r2 = reserveInfo(tmp, version);
      for (let r = 0; r < tmp.length; r++) for (let c = 0; c < tmp.length; c++) if (r2[r][c]) func[r][c] = true;
    }

    // try all masks, score, keep best
    let best = null;
    for (let mask = 0; mask < 8; mask++) {
      const m = base.map(row => row.map(v => v === null ? 0 : v));
      const fn = maskFn(mask);
      for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++)
        if (!func[r][c] && fn(r, c)) m[r][c] ^= 1;
      placeFormat(m, lvl, mask);
      placeVersion(m, version);
      const score = penalty(m);
      if (!best || score < best.score) best = { score, m, mask };
    }
    return {
      version, ecLevel: lvl, mask: best.mask, size: base.length,
      modules: best.m.map(row => row.map(v => !!v))
    };
  }

  return { generate, _internal: { EXP, LOG, gmul, rsGenPoly, rsEncode, dataCodewords, TOTAL_CW, EC, LEVELS, formatInfo, versionInfo } };
});
