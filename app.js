/* FOUNDRY-BUILT · QR Code Generator & Scanner — Foundry Tools (web surface).
   Generate with our own QrCore engine (render to canvas + download PNG/SVG).
   Scan via the native BarcodeDetector (camera or image) where available.
   When BarcodeDetector exists, each generated code is self-verified by decoding it. */
(function () {
  "use strict";
  const { el, download, copy } = RW;
  const app = document.getElementById("app");
  let mode = "make";

  function render() {
    app.replaceChildren(el("div.rw-card", null,
      el("div.rw-row", { style: { marginBottom: ".8rem" } },
        el("button.rw-btn", { id: "m-make", onclick: () => { mode = "make"; render(); } }, "Generate"),
        el("button.rw-btn.ghost", { id: "m-scan", onclick: () => { mode = "scan"; render(); } }, "Scan")),
      el("div", { id: "body" })));
    document.getElementById("m-make").className = mode === "make" ? "rw-btn" : "rw-btn ghost";
    document.getElementById("m-scan").className = mode === "scan" ? "rw-btn" : "rw-btn ghost";
    document.getElementById("rw-year").textContent = new Date().getFullYear();
    mode === "make" ? makeUI() : scanUI();
  }

  /* ---------- generate ---------- */
  function makeUI() {
    const body = document.getElementById("body");
    body.replaceChildren(
      el("div.rw-field", null, el("label.rw-label", null, "Text or URL"),
        el("textarea", { id: "txt", style: { minHeight: "90px" }, oninput: draw })),
      el("div.rw-row", null,
        el("label.rw-label", { style: { margin: 0 } }, "Error correction:"),
        sel("ec", [["L", "L — 7%"], ["M", "M — 15%"], ["Q", "Q — 25%"], ["H", "H — 30%"]], "M"),
        el("label.rw-label", { style: { margin: 0 } }, "Size:"),
        el("input", { id: "scale", type: "range", min: "2", max: "16", value: "8", style: { width: "120px" }, oninput: draw })),
      el("div", { id: "canvas-wrap", style: { textAlign: "center", margin: "1rem 0" } }),
      el("div.rw-row", { style: { justifyContent: "center" } },
        el("button.rw-btn", { onclick: () => save("png") }, "Download PNG"),
        el("button.rw-btn.ghost", { onclick: () => save("svg") }, "Download SVG")),
      el("p.rw-note", { id: "qinfo", style: { textAlign: "center", marginTop: ".6rem" } }));
    document.getElementById("txt").value = "https://tools.rossward.dev";
    document.getElementById("ec").addEventListener("change", draw);
    draw();
  }

  let last = null;
  function draw() {
    const text = document.getElementById("txt").value || " ";
    const ec = document.getElementById("ec").value;
    const scale = +document.getElementById("scale").value;
    const wrap = document.getElementById("canvas-wrap");
    let q;
    try { q = QrCore.generate(text, { ecLevel: ec }); }
    catch (e) { wrap.replaceChildren(el("p.rw-err", null, e.message)); document.getElementById("qinfo").textContent = ""; return; }
    last = q;
    const quiet = 4, n = q.size, px = (n + quiet * 2) * scale;
    const cv = document.createElement("canvas"); cv.width = cv.height = px;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = "#000";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
      if (q.modules[r][c]) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
    cv.style.maxWidth = "100%"; cv.style.height = "auto"; cv.style.imageRendering = "pixelated";
    cv.style.border = "1px solid var(--rw-line)"; cv.style.borderRadius = "8px";
    wrap.replaceChildren(cv);
    document.getElementById("qinfo").textContent = `Version ${q.version} · level ${q.ecLevel} · mask ${q.mask} · ${n}×${n} modules`;
    selfVerify(text, cv);
  }

  async function selfVerify(text, cv) {
    if (!("BarcodeDetector" in window)) return;
    try {
      const det = new BarcodeDetector({ formats: ["qr_code"] });
      const res = await det.detect(cv);
      const info = document.getElementById("qinfo");
      if (res.length && res[0].rawValue === text) info.append(el("span.rw-ok", null, "  ✓ verified scannable"));
      else info.append(el("span.rw-warn", null, "  · could not self-verify"));
    } catch { /* detector unsupported for canvas on this platform */ }
  }

  function save(kind) {
    if (!last) return;
    const q = last, quiet = 4, n = q.size;
    if (kind === "svg") {
      const s = n + quiet * 2;
      let rects = "";
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++)
        if (q.modules[r][c]) rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
      download(svg, "qr.svg", "image/svg+xml");
    } else {
      document.querySelector("#canvas-wrap canvas").toBlob(b => download(b, "qr.png"), "image/png");
    }
  }

  /* ---------- scan ---------- */
  function scanUI() {
    const body = document.getElementById("body");
    if (!("BarcodeDetector" in window)) {
      body.replaceChildren(el("p.rw-warn", null,
        "This browser doesn't support the native BarcodeDetector API. Try Chrome/Edge, or use the Generate tab."));
      return;
    }
    body.replaceChildren(
      el("div.rw-drop", { id: "drop" }, "Drop a QR image here, or click to choose."),
      el("div.rw-row", { style: { marginTop: ".7rem" } },
        el("button.rw-btn", { onclick: camera }, "📷 Use camera")),
      el("video", { id: "vid", playsinline: "", style: { display: "none", width: "100%", borderRadius: "8px", marginTop: ".7rem" } }),
      el("div", { id: "result", style: { marginTop: ".8rem" } }));
    RW.dropzone(document.getElementById("drop"), async files => {
      const url = URL.createObjectURL(files[0]); const img = new Image();
      await new Promise(r => { img.onload = r; img.src = url; });
      const det = new BarcodeDetector({ formats: ["qr_code"] });
      showResult(await det.detect(img));
    }, { accept: "image/*" });
  }

  async function camera() {
    const vid = document.getElementById("vid");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      vid.srcObject = stream; vid.style.display = "block"; await vid.play();
      const det = new BarcodeDetector({ formats: ["qr_code"] });
      const tick = async () => {
        if (!vid.isConnected) return;
        try { const r = await det.detect(vid); if (r.length) { showResult(r); stream.getTracks().forEach(t => t.stop()); vid.style.display = "none"; return; } } catch {}
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) { document.getElementById("result").replaceChildren(el("p.rw-err", null, "Camera unavailable: " + e.message)); }
  }

  function showResult(codes) {
    const r = document.getElementById("result");
    if (!codes || !codes.length) { r.replaceChildren(el("p.rw-warn", null, "No QR code found.")); return; }
    const val = codes[0].rawValue;
    r.replaceChildren(el("div.rw-card", null,
      el("label.rw-label", null, "Decoded"),
      el("div.rw-row", null, el("input", { type: "text", readonly: "", value: val }),
        el("button.rw-btn.ghost", { onclick: () => copy(val) }, "Copy")),
      /^https?:\/\//.test(val) ? el("a.rw-btn", { href: val, target: "_blank", rel: "noopener", style: { marginTop: ".6rem" } }, "Open link") : ""));
  }

  function sel(id, opts, val) {
    const s = el("select", { id });
    opts.forEach(([v, t]) => s.append(el("option", { value: v, selected: v === val ? "" : null }, t)));
    return s;
  }

  render();
})();
