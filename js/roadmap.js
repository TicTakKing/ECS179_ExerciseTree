// Roadmap page: lays the tree out from each node's `parent` and draws it on a pan/zoom canvas.

const NODE_W = 200;
const NODE_H = 64;
const ROW_GAP = 72; // node -> its row of children
const COL_GAP = 28; // between side-by-side subtrees
const STACK_TOP = 32; // node -> first child, for `layout: column`
const STACK_GAP = 16; // between children, for `layout: column`
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 2.5;
const DOT_SPACING = 24;

const canvas = document.getElementById("canvas");
const world = document.getElementById("world");
const edges = document.getElementById("edges");
const drawer = document.getElementById("drawer");
const { el, progress } = Content;

const view = { x: 0, y: 0, k: 1 };
const nodeEls = new Map();
let site;
let bounds;
let selected = null;

Content.load()
  .then((loaded) => {
    site = loaded;
    bounds = layout(site.roots);
    for (const n of site.nodes) {
      if (n.x === undefined) console.warn(`${n.path}: not reachable from a root node (parent cycle?)`);
      else renderNode(n);
    }
    drawEdges();
    renderLegend();
    fit();
    const start = site.nodeById.get(Content.param("node"));
    if (start) {
      centerOn(start);
      select(start.id);
    }
  })
  .catch(Content.showError);

// ---- layout ----

// Tidy-tree layout: each subtree gets a bounding box. Children sit in a row under their parent,
// or in a column when the parent has `layout: column`. Sets n.x / n.y (top-left) on placed nodes.
function layout(roots) {
  const sum = (arr, f) => arr.reduce((s, c) => s + f(c), 0);

  function measure(n) {
    const kids = n.children;
    kids.forEach(measure);
    if (!kids.length) {
      n.boxW = NODE_W;
      n.boxH = NODE_H;
    } else if (n.layout === "column") {
      n.boxW = Math.max(NODE_W, ...kids.map((c) => c.boxW));
      n.boxH = NODE_H + STACK_TOP + sum(kids, (c) => c.boxH + STACK_GAP) - STACK_GAP;
    } else {
      n.rowW = sum(kids, (c) => c.boxW + COL_GAP) - COL_GAP;
      n.boxW = Math.max(NODE_W, n.rowW);
      n.boxH = NODE_H + ROW_GAP + Math.max(...kids.map((c) => c.boxH));
    }
  }

  function place(n, left, top) {
    n.x = left + (n.boxW - NODE_W) / 2;
    n.y = top;
    let x = left + (n.boxW - n.rowW) / 2;
    let y = top + NODE_H + STACK_TOP;
    for (const c of n.children) {
      if (n.layout === "column") {
        place(c, left + (n.boxW - c.boxW) / 2, y);
        y += c.boxH + STACK_GAP;
      } else {
        place(c, x, top + NODE_H + ROW_GAP);
        x += c.boxW + COL_GAP;
      }
    }
  }

  let left = 0;
  let height = 0;
  for (const r of roots) {
    measure(r);
    place(r, left, 0);
    left += r.boxW + COL_GAP * 3;
    height = Math.max(height, r.boxH);
  }
  return { w: Math.max(0, left - COL_GAP * 3), h: height };
}

// ---- rendering ----

function renderNode(n) {
  const b = el("button", `node node--${n.type}`);
  b.style.left = n.x + "px";
  b.style.top = n.y + "px";
  b.dataset.id = n.id;
  b.append(el("span", "node__title", n.title));
  if (n.badge) b.append(el("span", "node__badge", n.badge));
  if (n.exercises.length) b.append(el("span", "node__bar"));
  world.append(b);
  nodeEls.set(n.id, b);
  refreshNode(n);
}

function refreshNode(n) {
  const b = nodeEls.get(n.id);
  if (!b) return;
  if (Content.isAssessed(n)) b.style.setProperty("--level", Content.levelColor(progress.level(n.id)));
  const bar = b.querySelector(".node__bar");
  if (bar) {
    const done = n.exercises.filter((e) => progress.isDone(e.id)).length;
    bar.style.setProperty("--pct", (done / n.exercises.length) * 100 + "%");
    bar.title = `${done}/${n.exercises.length} exercises done`;
  }
}

function drawEdges() {
  const paths = [];
  for (const n of site.nodes) {
    n.parents.forEach((pid, i) => {
      const p = site.nodeById.get(pid);
      if (p.x === undefined || n.x === undefined) return;
      const x1 = p.x + NODE_W / 2, y1 = p.y + NODE_H;
      const x2 = n.x + NODE_W / 2, y2 = n.y;
      const my = (y1 + y2) / 2;
      paths.push(`<path class="${i ? "extra" : ""}" d="M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}"/>`);
    });
  }
  edges.innerHTML = paths.join("");
  edges.setAttribute("width", bounds.w);
  edges.setAttribute("height", bounds.h);
}

function renderLegend() {
  const legend = document.getElementById("legend");
  for (const lvl of site.config.levels) {
    const item = el("span");
    const dot = el("i");
    dot.style.setProperty("--level", lvl.color);
    item.append(dot, lvl.name);
    legend.append(item);
  }
}

// ---- side drawer ----

function select(id) {
  selected = site.nodeById.get(id) || null;
  nodeEls.forEach((b, key) => b.classList.toggle("selected", key === id));
  renderDrawer();
}

function renderDrawer() {
  const n = selected;
  drawer.hidden = !n;
  if (!n) return;

  const close = el("button", "drawer__close", "×");
  close.setAttribute("aria-label", "Close");
  close.onclick = () => select(null);
  const parent = site.nodeById.get(n.parents[0]);
  const title = el("h2", null, n.title);
  if (n.badge) title.append(el("span", "badge", n.badge));
  const desc = el("div", "markdown");
  desc.innerHTML = Content.renderMarkdown(n.body);
  drawer.replaceChildren(close, el("div", "crumb", parent ? parent.title : ""), title, desc);

  if (n.concepts.length) {
    const chips = el("div", "chips");
    n.concepts.forEach((c) => chips.append(el("span", "chip", c)));
    drawer.append(el("h3", null, "Concepts"), chips);
  }

  if (Content.isAssessed(n) || n.exercises.length) {
    const done = n.exercises.filter((e) => progress.isDone(e.id)).length;
    drawer.append(el("h3", null, `Exercises · ${done}/${n.exercises.length}`));
    if (n.exercises.length) {
      const list = el("ul", "checklist");
      n.exercises.forEach((e) => list.append(exerciseItem(e)));
      const more = el("a", "more", "Open in exercise list →");
      more.href = `exercises.html?node=${encodeURIComponent(n.id)}`;
      drawer.append(list, more);
    } else {
      drawer.append(el("p", "muted", "No exercises linked yet."));
    }
  }

  if (Content.isAssessed(n)) {
    const picker = el("div", "level-picker");
    for (const lvl of site.config.levels) {
      const b = el("button", progress.level(n.id) === lvl.name ? "active" : "", lvl.name);
      b.style.setProperty("--level", lvl.color);
      b.append(el("small", null, lvl.description));
      b.onclick = () => {
        progress.setLevel(n.id, lvl.name);
        refreshNode(n);
        renderDrawer();
      };
      picker.append(b);
    }
    drawer.append(el("h3", null, "My level"), picker);
  }
}

function exerciseItem(ex) {
  const li = el("li");
  const box = el("input");
  box.type = "checkbox";
  box.checked = progress.isDone(ex.id);
  box.setAttribute("aria-label", `Mark "${ex.title}" done`);
  box.onchange = () => {
    progress.setDone(ex.id, box.checked);
    ex.nodes.forEach((id) => refreshNode(site.nodeById.get(id)));
    renderDrawer();
  };
  const link = el("a", null, ex.title);
  link.href = `exercise.html?id=${encodeURIComponent(ex.id)}`;
  li.append(box, link, Content.levelChip(ex.level));
  return li;
}

// ---- pan & zoom ----

function apply() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  const s = DOT_SPACING * view.k;
  canvas.style.backgroundSize = `${s}px ${s}px`;
  canvas.style.backgroundPosition = `${view.x}px ${view.y}px`;
}

// Zoom by `factor`, keeping the canvas point (px, py) fixed on screen.
function zoomAt(px, py, factor) {
  const k = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.k * factor));
  view.x = px - ((px - view.x) * k) / view.k;
  view.y = py - ((py - view.y) * k) / view.k;
  view.k = k;
  apply();
}

function fit() {
  const { width, height } = canvas.getBoundingClientRect();
  view.k = Math.max(ZOOM_MIN, Math.min(1, (width - 80) / bounds.w, (height - 80) / bounds.h));
  view.x = (width - bounds.w * view.k) / 2;
  view.y = Math.max(40, (height - bounds.h * view.k) / 2);
  apply();
}

function centerOn(n) {
  const { width, height } = canvas.getBoundingClientRect();
  view.x = width / 2 - (n.x + NODE_W / 2) * view.k;
  view.y = height / 2 - (n.y + NODE_H / 2) * view.k;
  apply();
}

canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    // Trackpad pinch arrives as ctrl+wheel with small deltas.
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)));
  },
  { passive: false }
);

// One pointer pans, two pointers pinch-zoom. A drag past a few pixels suppresses the click.
const pointers = new Map();
let downAt = null;
let dragged = false;

canvas.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    downAt = { x: e.clientX, y: e.clientY };
    dragged = false;
  }
});

canvas.addEventListener("pointermove", (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const cur = { x: e.clientX, y: e.clientY };
  pointers.set(e.pointerId, cur);

  if (pointers.size === 1) {
    if (!dragged && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) < 5) return;
    if (!dragged) {
      dragged = true;
      canvas.setPointerCapture(e.pointerId);
      canvas.classList.add("dragging");
    }
    view.x += cur.x - prev.x;
    view.y += cur.y - prev.y;
    apply();
  } else if (pointers.size === 2) {
    dragged = true;
    const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
    const before = Math.hypot(prev.x - other.x, prev.y - other.y);
    const after = Math.hypot(cur.x - other.x, cur.y - other.y);
    const r = canvas.getBoundingClientRect();
    view.x += (cur.x - prev.x) / 2;
    view.y += (cur.y - prev.y) / 2;
    zoomAt((cur.x + other.x) / 2 - r.left, (cur.y + other.y) / 2 - r.top, before ? after / before : 1);
  }
});

function release(e) {
  pointers.delete(e.pointerId);
  if (!pointers.size) canvas.classList.remove("dragging");
}
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);

canvas.addEventListener("click", (e) => {
  if (dragged && e.detail !== 0) return; // detail 0 = keyboard activation
  const node = e.target.closest(".node");
  select(node ? node.dataset.id : null);
});

document.querySelector(".zoom-controls").addEventListener("click", (e) => {
  const action = e.target.closest("button")?.dataset.zoom;
  const { width, height } = canvas.getBoundingClientRect();
  if (action === "in") zoomAt(width / 2, height / 2, 1.25);
  if (action === "out") zoomAt(width / 2, height / 2, 0.8);
  if (action === "fit") fit();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") select(null);
});
