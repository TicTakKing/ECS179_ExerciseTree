// Planner page: the claim slots for each activity, then every claim in suggested order.
// Setting an outcome adds a claim to your plan and updates the projected grade.

Content.load()
  .then((site) => {
    const { el, progress } = Content;
    const $ = (id) => document.getElementById(id);
    const filters = { q: "", node: Content.param("node") || "", source: "", level: "", status: "" };
    const refresh = () => UI.keepFocus(render);
    const importSheet = () => UI.importSheetDialog(site, refresh);
    const newClaim = (preset) => UI.claimForm(site, preset, refresh);

    for (const s of site.config.sources) $("f-source").append(new Option(s.short, s.id));
    for (const level of Object.keys(site.config.criteria)) $("f-level").append(new Option(level));

    for (const key of Object.keys(filters)) {
      $(`f-${key}`).addEventListener("input", (e) => {
        filters[key] = e.target.value;
        render();
      });
    }

    $("new").onclick = () => newClaim({ node: filters.node, source: filters.source });
    $("import-sheet").onclick = importSheet;
    $("export").onclick = UI.exportPlan;
    $("import").onclick = () => UI.importPlan(site, refresh);

    // Skill filter: nodes that have claims, in tree order. Rebuilt as claims change.
    function fillNodeFilter() {
      const select = $("f-node");
      select.length = 1;
      const seen = new Set();
      (function addOptions(nodes) {
        for (const n of nodes) {
          if (seen.has(n)) continue;
          seen.add(n);
          if (n.claims.length || n.id === filters.node) select.append(new Option(n.title, n.id));
          addOptions(n.children);
        }
      })(site.roots);
      for (const key of Object.keys(filters)) $(`f-${key}`).value = filters[key];
    }

    // The Set Bonus line on an activity's card.
    function bonusLine(s, r) {
      const className = r.met ? "bonus-line bonus-line--met" : "bonus-line";
      const mark = `Set Bonus ${r.met ? "✓" : "✗"}`;
      if (r.kind === "claims") return el("p", className, `${mark} ${r.have} of ${r.need} claims at ${r.minLevel}+`);

      const label = el("label", className);
      const input = el("input");
      input.type = "number";
      input.min = 0;
      input.max = r.of;
      input.value = r.have;
      input.disabled = progress.closed(s.id);
      input.dataset.focus = `stage:${s.id}`;
      input.onchange = () => {
        const done = progress.baseline()?.progress[s.id]?.[0] || 0;
        const n = Math.max(0, Math.min(r.of, Math.round(Number(input.value) || 0)));
        progress.setStage(s.id, n === done ? undefined : n);
        refresh();
      };
      label.append(mark, input, `of ${r.of} ${r.unit}, need ${r.need}`);
      return label;
    }

    function slotCard(s, bonus) {
      const u = Content.sourceUsage(site, s.id);
      const closed = progress.closed(s.id);
      const used = u.submitted.length + u.planned.length;
      const card = el("section", "slotcard");
      card.classList.toggle("slotcard--closed", closed);
      card.classList.toggle("slotcard--over", u.over && !closed);

      const head = el("label", "slotcard__head");
      head.title = s.name;
      const open = el("input");
      open.type = "checkbox";
      open.checked = !closed;
      open.dataset.focus = `open:${s.id}`;
      open.setAttribute("aria-label", `${s.short} is open for claims`);
      open.onchange = () => {
        progress.setClosed(s.id, !open.checked);
        refresh();
      };
      head.append(open, el("strong", null, s.short), el("small", "muted", `${used} of ${s.limit} used`));

      const list = el("ol", "slots");
      for (const c of u.submitted) {
        const li = el("li", "slot slot--submitted");
        li.append(
          el("span", "slot__name", site.nodeById.get(c.node)?.title || c.node),
          Content.levelChip(c.level),
          el("small", "muted", `Submitted: ${UI.STATUS_TEXT[c.status] || c.status}`)
        );
        list.append(li);
      }
      for (const c of u.planned) {
        const li = el("li", "slot slot--planned");
        const link = el("a", "slot__name", c.title);
        link.href = `claim.html?id=${encodeURIComponent(c.id)}`;
        link.title = c.title;
        li.append(link, Content.levelChip(c.level), UI.outcomeSelect(c, refresh, `board:${c.id}`));
        list.append(li);
      }
      for (let i = used; i < s.limit; i++) {
        const li = el("li", "slot slot--empty");
        if (closed) li.append(el("span", "muted", "Empty"));
        else {
          const add = UI.button("+ Add claim", () => newClaim({ source: s.id }), "slot__add");
          add.dataset.focus = `add:${s.id}:${i}`;
          li.append(add);
        }
        list.append(li);
      }
      card.append(head, list);

      const requirement = bonus.requirements.find((r) => r.source === s.id);
      if (requirement) card.append(bonusLine(s, requirement));
      if (s.note) card.append(el("p", "slotcard__note muted", s.note));
      return card;
    }

    function render() {
      fillNodeFilter();
      const q = filters.q.trim().toLowerCase();
      const rows = site.claims.filter(
        (c) =>
          (!q || c.title.toLowerCase().includes(q)) &&
          (!filters.node || c.node === filters.node) &&
          (!filters.source || c.source === filters.source) &&
          (!filters.level || c.level === filters.level) &&
          (!filters.status || (filters.status === "planned") === progress.planned(c.id))
      );
      // Claims that can't help right now sink to the bottom, keeping their order.
      const dim = new Map(rows.map((c) => [c, progress.closed(c.source) || !Content.useful(site, c)]));
      rows.sort((a, b) => dim.get(a) - dim.get(b));

      $("summary").replaceChildren(UI.gradeSummary(site, importSheet));

      const then = Content.project(site).bonus;
      const earnedNow = Content.current(site).bonus.earned;
      const badge = $("bonus");
      badge.textContent = `Set Bonus: ${earnedNow ? "earned" : then.earned ? "met by your plan" : "not yet"}`;
      badge.classList.toggle("chip--met", then.earned);
      badge.title = then.requirements.map((r) => UI.requirementText(site, r)).join("\n");
      $("sources").replaceChildren(...site.config.sources.map((s) => slotCard(s, then)));

      $("rows").replaceChildren(...rows.map((c) => row(c, dim.get(c))));
      if (!rows.length) {
        const td = el("td", "empty", site.claims.length
          ? "No claims match these filters."
          : "No claims yet. Use New claim, or Import plan to load a saved file.");
        td.colSpan = 8;
        const tr = el("tr");
        tr.append(td);
        $("rows").append(tr);
      }
      $("count").textContent = `${site.claims.filter((c) => progress.planned(c.id)).length} planned · ${site.claims.length} claims`;
    }

    function row(claim, dimmed) {
      const title = el("a", "title-link", claim.title);
      title.href = `claim.html?id=${encodeURIComponent(claim.id)}`;

      const skill = el("a", "chip", site.nodeById.get(claim.node).title);
      skill.href = `index.html?node=${encodeURIComponent(claim.node)}`;

      const actions = el("div", "row-actions");
      if (claim.origin === "mine") {
        const edit = UI.button("Edit", () => UI.claimForm(site, claim, refresh), "btn btn--small");
        edit.dataset.focus = `edit:${claim.id}`;
        const remove = UI.button("Delete", () => UI.confirmDelete(site, claim) && refresh(), "btn btn--small");
        actions.append(edit, remove);
      }

      const tr = el("tr", dimmed ? "dimmed" : "");
      if (progress.closed(claim.source)) tr.title = "This activity is marked closed.";
      else if (dimmed) tr.title = "You already have this level.";
      for (const [className, content] of [
        ["col-status", UI.outcomeSelect(claim, refresh, `table:${claim.id}`)],
        ["", title],
        ["col-skills", skill],
        ["col-source", site.sourceById.get(claim.source).short],
        ["col-level", Content.levelChip(claim.level)],
        ["col-effort", Content.effortName(claim.effort)],
        ["col-record muted", Content.recordText(claim)],
        ["col-actions", actions],
      ]) {
        const td = el("td", className);
        td.append(content);
        tr.append(td);
      }
      return tr;
    }

    render();
  })
  .catch(Content.showError);
