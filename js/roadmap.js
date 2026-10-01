// Roadmap page: lays the tree out from each node's `parent` and draws it on a pan/zoom canvas.

const NODE_W = 200;
const NODE_H = 64;
const ROW_GAP = 56; // vertical gap between rows
const COL_GAP = 24; // horizontal gap between nodes that share a parent
const GROUP_GAP = 56; // horizontal gap between nodes that don't
const PASS_W = 24; // width reserved where an edge passes through a row
const PASS_WEIGHT = 0.1; // how weakly those pass-through points hold their position vs. nodes
const SWEEPS = 24; // rounds of the x-position relaxation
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
    bounds = layout(site.nodes);
    for (const n of site.nodes) {
      if (n.x === undefined) console.warn(`${n.path}: skipped, its parents form a cycle`);
      else renderNode(n);
    }
    drawEdges(bounds.routes);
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

// Layered graph layout (a simplified Sugiyama method), so a node can have several parents:
//  1. Rows: each node sits one row below its lowest parent.
//  2. An edge that spans several rows gets an invisible waypoint in each row it crosses,
//     so other nodes make room for it instead of being drawn over.
//  3. Each row is ordered by the average position of its parents, keeping children
//     under their parents and siblings in `order`.
//  4. x positions are relaxed: nodes are pulled toward the middle of their parents, then
//     parents toward their single-parent children (a join sits between its parents rather
//     than dragging them together), with neighbours always kept a minimum gap apart.
// Sets n.x / n.y (top-left) on every placed node. Returns the canvas size and edge routes.
function layout(nodes) {
  const mean = (values) => values.reduce((s, v) => s + v, 0) / values.length;
  const rowTop = (row) => row * (NODE_H + ROW_GAP);

  // 1. Longest-path rows, visiting nodes in topological order (Kahn's algorithm).
  //    Nodes in a parent cycle never run out of pending parents, so they stay unplaced.
  const pending = new Map(nodes.map((n) => [n, n.parents.length]));
  const rowOf = new Map();
  const placed = nodes.filter((n) => !n.parents.length);
  placed.forEach((n) => rowOf.set(n, 0));
  for (let i = 0; i < placed.length; i++) {
    for (const c of placed[i].children) {
      rowOf.set(c, Math.max(rowOf.get(c) ?? 0, rowOf.get(placed[i]) + 1));
      pending.set(c, pending.get(c) - 1);
      if (pending.get(c) === 0) placed.push(c);
    }
  }

  // 2. Layout items: one per node, plus one per waypoint. `up` / `down` are the items
  //    directly connected in the rows above and below.
  const rows = [];
  const addItem = (item) => ((rows[item.row] ??= []).push(item), item);
  const items = new Map();
  for (const n of placed) {
    items.set(n, addItem({ node: n, row: rowOf.get(n), w: NODE_W, weight: 1, up: [], down: [] }));
  }

  const routes = [];
  for (const n of placed) {
    for (const p of new Set(n.parents.map((id) => site.nodeById.get(id)))) {
      const via = [];
      let prev = items.get(p);
      for (let r = prev.row + 1; r < rowOf.get(n); r++) {
        const waypoint = addItem({ node: null, row: r, w: PASS_W, weight: PASS_WEIGHT, up: [prev], down: [] });
        prev.down.push(waypoint);
        via.push(waypoint);
        prev = waypoint;
      }
      const child = items.get(n);
      prev.down.push(child);
      child.up.push(prev);
      routes.push({ from: items.get(p), to: child, via });
    }
  }

  if (!rows.length) return { w: 0, h: 0, routes };

  // 3. Order each row by the mean index of its parents. The sort is stable, so ties keep
  //    the incoming order, which is sorted by `order` then title.
  rows[0].forEach((it, i) => (it.index = i));
  for (const row of rows.slice(1)) {
    const key = new Map(row.map((it) => [it, mean(it.up.map((p) => p.index))]));
    row.sort((a, b) => key.get(a) - key.get(b));
    row.forEach((it, i) => (it.index = i));
  }

  // 4. Place a row as close as possible to each item's target x while keeping the minimum
  //    gaps. This is weighted least-squares isotonic regression (pool adjacent violators)
  //    on target minus the running minimum offset.
  const gap = (a, b) => (a.w + b.w) / 2 + (a.up.some((p) => b.up.includes(p)) ? COL_GAP : GROUP_GAP);
  function pack(row, target) {
    const offsets = [0];
    for (let i = 1; i < row.length; i++) offsets.push(offsets[i - 1] + gap(row[i - 1], row[i]));
    const blocks = [];
    row.forEach((it, i) => {
      let block = { sum: (target(it) - offsets[i]) * it.weight, weight: it.weight, n: 1 };
      while (blocks.length && blocks.at(-1).sum / blocks.at(-1).weight > block.sum / block.weight) {
        const prev = blocks.pop();
        block = { sum: prev.sum + block.sum, weight: prev.weight + block.weight, n: prev.n + block.n };
      }
      blocks.push(block);
    });
    let i = 0;
    for (const b of blocks) for (let k = 0; k < b.n; k++, i++) row[i].x = b.sum / b.weight + offsets[i];
  }

  const towardParents = (it) => mean(it.up.map((p) => p.x));
  const towardChildren = (it) => {
    const tree = it.down.filter((c) => c.node && c.up.length === 1);
    return tree.length ? mean(tree.map((c) => c.x)) : it.x;
  };
  rows.forEach((row) => pack(row, () => 0));
  for (let s = 0; s < SWEEPS; s++) {
    for (let r = 1; r < rows.length; r++) pack(rows[r], towardParents);
    for (let r = rows.length - 2; r >= 0; r--) pack(rows[r], towardChildren);
  }

  // Shift everything so the leftmost item starts at x = 0, then write positions back.
  const all = rows.flat();
  const minX = Math.min(...all.map((it) => it.x - it.w / 2));
  for (const it of all) {
    it.x -= minX;
    it.top = rowTop(it.row);
    if (it.node) Object.assign(it.node, { x: it.x - NODE_W / 2, y: it.top });
  }
  return {
    w: Math.max(0, ...all.map((it) => it.x + it.w / 2)),
    h: rows.length ? rowTop(rows.length) - ROW_GAP : 0,
    routes,
  };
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

// One path per parent -> child edge: an S-curve between rows, running straight down
// through the rows where the edge has waypoints.
function drawEdges(routes) {
  const curve = (x1, y1, x2, y2) => {
    const my = (y1 + y2) / 2;
    return ` C${x1},${my} ${x2},${my} ${x2},${y2}`;
  };
  edges.innerHTML = routes
    .map(({ from, to, via }) => {
      let x = from.x;
      let y = from.top + NODE_H;
      let d = `M${x},${y}`;
      for (const it of [...via, to]) {
        d += curve(x, y, it.x, it.top);
        x = it.x;
        y = it.top;
        if (it !== to) d += ` L${x},${(y += NODE_H)}`;
      }
      return `<path d="${d}"/>`;
    })
    .join("");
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
  const parents = n.parents.map((id) => site.nodeById.get(id).title).join(" + ");
  const title = el("h2", null, n.title);
  if (n.badge) title.append(el("span", "badge", n.badge));
  const desc = el("div", "markdown");
  desc.innerHTML = Content.renderMarkdown(n.body);
  drawer.replaceChildren(close, el("div", "crumb", parents), title, desc);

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
