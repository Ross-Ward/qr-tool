#!/usr/bin/env node
/* FOUNDRY-BUILT · QR Code — terminal surface. Zero deps (our QrCore).
     node cli.js "https://ross.dev"            # print scannable QR to the terminal
     node cli.js -e H "text"                    # error-correction level L/M/Q/H
     node cli.js -o out.svg "text"              # write an SVG file */
const fs = require("fs");
const QR = require("./core.js");
const a = process.argv.slice(2);
const ei = a.indexOf("-e"); const ec = ei >= 0 ? a[ei + 1] : "M";
const oi = a.indexOf("-o"); const out = oi >= 0 ? a[oi + 1] : null;
const skip = new Set(); [ei, oi].forEach(i => { if (i >= 0) { skip.add(i); skip.add(i + 1); } });
const text = a.filter((_, i) => !skip.has(i)).join(" ");
if (!text) { console.error('Usage: qr [-e L|M|Q|H] [-o file.svg] "text"'); process.exit(1); }

let q; try { q = QR.generate(text, { ecLevel: ec }); } catch (e) { console.error("Error:", e.message); process.exit(1); }

if (out) {
  const quiet = 4, n = q.size, s = n + quiet * 2; let rects = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
    if (q.modules[r][c]) rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
  fs.writeFileSync(out, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><g fill="#000">${rects}</g></svg>`);
  console.error(`Wrote ${out} (version ${q.version}, level ${q.ecLevel})`);
} else {
  // ANSI background blocks: black bg = dark module, white bg = light module.
  // Always dark-on-light (with a quiet zone) so it scans on any terminal theme.
  const n = q.size, quiet = 4;
  const DARK = "\x1b[40m  \x1b[0m", LIGHT = "\x1b[47m  \x1b[0m";
  const get = (r, c) => (r < 0 || c < 0 || r >= n || c >= n) ? false : q.modules[r][c];
  const lines = [];
  for (let r = -quiet; r < n + quiet; r++) {
    let line = "";
    for (let c = -quiet; c < n + quiet; c++) line += get(r, c) ? DARK : LIGHT;
    lines.push(line);
  }
  console.log(lines.join("\n"));
  console.error(`version ${q.version} · level ${q.ecLevel} · mask ${q.mask} · ${n}x${n}`);
}
