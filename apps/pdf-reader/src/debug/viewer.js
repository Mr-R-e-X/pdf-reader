const params = new URLSearchParams(location.search);
const scale = Number(params.get("scale") || 1.5);

const state = {
  pageCount: 1,
  pageNumber: 1,
  parsed: null,
  pdf: null,
};

const els = {
  canvas: document.getElementById("page"),
  overlay: document.getElementById("overlay"),
  detail: document.getElementById("detail"),
  fileMeta: document.getElementById("fileMeta"),
  pageLabel: document.getElementById("pageLabel"),
  prev: document.getElementById("prev"),
  next: document.getElementById("next"),
  showRuns: document.getElementById("showRuns"),
  showWords: document.getElementById("showWords"),
  showLines: document.getElementById("showLines"),
};

function quadToPoints(quad, s) {
  return quad.map((p) => `${p.x * s},${p.y * s}`).join(" ");
}

function renderOverlay() {
  const page = state.parsed;
  if (!page) return;
  const s = scale;
  els.overlay.setAttribute("viewBox", `0 0 ${page.width * s} ${page.height * s}`);
  els.overlay.replaceChildren();

  const layers = [];
  if (els.showLines.checked) {
    layers.push(...page.lines.map((cell, i) => ({ kind: "line", cell, i, accent: "#34a853" })));
  }
  if (els.showWords.checked) {
    layers.push(...page.words.map((cell, i) => ({ kind: "word", cell, i, accent: "#1a73e8" })));
  }
  if (els.showRuns.checked) {
    layers.push(...page.runs.map((cell, i) => ({ kind: "run", cell, i, accent: "#e8710a" })));
  }

  for (const layer of layers) {
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    poly.setAttribute("points", quadToPoints(layer.cell.quad, s));
    poly.setAttribute("class", layer.kind);
    poly.style.setProperty("--accent", layer.accent);
    poly.addEventListener("pointerenter", () => showDetail(layer));
    poly.addEventListener("pointerleave", () => {
      poly.classList.remove("active");
    });
    poly.addEventListener("pointerenter", () => poly.classList.add("active"));
    els.overlay.appendChild(poly);
  }
}

function showDetail(layer) {
  const c = layer.cell;
  const rows = [
    ["layer", layer.kind],
    ["text", JSON.stringify(c.text)],
    ["font", c.fontName],
    ["size", c.fontSize?.toFixed?.(2) ?? c.fontSize],
    ["weight", c.weight],
    ["italic", String(c.italic)],
    ["styleKnown", String(c.styleKnown)],
  ];
  if ("angleDeg" in c) rows.push(["angle", Number(c.angleDeg).toFixed(1)]);
  if ("direction" in c) rows.push(["direction", c.direction]);
  rows.push([
    "bbox",
    `${c.bbox.left.toFixed(1)}, ${c.bbox.top.toFixed(1)} → ${c.bbox.right.toFixed(1)}, ${c.bbox.bottom.toFixed(1)}`,
  ]);
  if (c.approximate) rows.push(["approximate", "true"]);

  els.detail.className = "";
  els.detail.innerHTML =
    "<dl>" + rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("") + "</dl>";
}

async function loadPdfJs() {
  const mod = await import("/pdfjs/pdf.mjs");
  mod.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.mjs";
  return mod;
}

async function renderPage() {
  const pdfjs = await loadPdfJs();
  if (!state.pdf) {
    const data = await fetch("/file.pdf").then((r) => r.arrayBuffer());
    state.pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
    state.pageCount = state.pdf.numPages;
  }

  const page = await state.pdf.getPage(state.pageNumber);
  const viewport = page.getViewport({ scale });
  els.canvas.width = viewport.width;
  els.canvas.height = viewport.height;
  const ctx = els.canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;

  const parsed = await fetch(`/api/page/${state.pageNumber}`).then((r) => r.json());
  state.parsed = parsed;
  els.pageLabel.textContent = `Page ${state.pageNumber} / ${state.pageCount}`;
  els.prev.disabled = state.pageNumber <= 1;
  els.next.disabled = state.pageNumber >= state.pageCount;
  renderOverlay();
}

els.prev.addEventListener("click", () => {
  if (state.pageNumber > 1) {
    state.pageNumber--;
    renderPage();
  }
});
els.next.addEventListener("click", () => {
  if (state.pageNumber < state.pageCount) {
    state.pageNumber++;
    renderPage();
  }
});
for (const el of [els.showRuns, els.showWords, els.showLines]) {
  el.addEventListener("change", renderOverlay);
}

const meta = await fetch("/api/meta").then((r) => r.json());
els.fileMeta.textContent = meta.file;
state.pageCount = meta.pageCount;
await renderPage();
