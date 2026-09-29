// Exercise list page: every exercise in content/exercises/, filterable by skill, level, and status.

Content.load()
  .then((site) => {
    const { el, progress } = Content;
    const $ = (id) => document.getElementById(id);
    const filters = { q: "", node: Content.param("node") || "", level: "", status: "" };
    const subtree = (n) => [n, ...n.children.flatMap(subtree)];

    // Skill filter: every node with exercises somewhere beneath it, indented by depth.
    (function addOptions(nodes, depth) {
      for (const n of nodes) {
        const hasExercises = subtree(n).some((d) => d.exercises.length);
        if (n.type !== "root" && (hasExercises || n.id === filters.node)) {
          $("f-node").append(new Option("  ".repeat(depth) + n.title, n.id));
        }
        addOptions(n.children, depth + 1);
      }
    })(site.roots, 0);

    const usedLevels = new Set(site.exercises.map((e) => e.level));
    for (const lvl of site.config.levels) {
      if (usedLevels.has(lvl.name)) $("f-level").append(new Option(lvl.name));
    }

    for (const [key, id] of [["q", "f-q"], ["node", "f-node"], ["level", "f-level"], ["status", "f-status"]]) {
      $(id).value = filters[key];
      $(id).addEventListener("input", () => {
        filters[key] = $(id).value;
        render();
      });
    }

    function render() {
      const q = filters.q.trim().toLowerCase();
      const node = site.nodeById.get(filters.node);
      const inNode = node && new Set(subtree(node).map((n) => n.id));
      const rows = site.exercises.filter(
        (e) =>
          (!q || e.title.toLowerCase().includes(q)) &&
          (!inNode || e.nodes.some((id) => inNode.has(id))) &&
          (!filters.level || e.level === filters.level) &&
          (!filters.status || (filters.status === "done") === progress.isDone(e.id))
      );

      $("rows").replaceChildren(...rows.map(row));
      if (!rows.length) {
        const td = el("td", "empty", site.exercises.length
          ? "No exercises match these filters."
          : "No exercises yet. Add a .md file to content/exercises/.");
        td.colSpan = 4;
        const tr = el("tr");
        tr.append(td);
        $("rows").append(tr);
      }
      const done = site.exercises.filter((e) => progress.isDone(e.id)).length;
      $("count").textContent = `${done} / ${site.exercises.length} done`;
    }

    function row(ex) {
      const box = el("input");
      box.type = "checkbox";
      box.checked = progress.isDone(ex.id);
      box.setAttribute("aria-label", `Mark "${ex.title}" done`);
      box.onchange = () => {
        progress.setDone(ex.id, box.checked);
        render();
      };

      const title = el("a", "title-link", `${site.exercises.indexOf(ex) + 1}. ${ex.title}`);
      title.href = `exercise.html?id=${encodeURIComponent(ex.id)}`;

      const skills = el("td", "col-skills");
      for (const id of ex.nodes) {
        const chip = el("a", "chip", site.nodeById.get(id).title);
        chip.href = `index.html?node=${encodeURIComponent(id)}`;
        skills.append(chip);
      }

      const tr = el("tr");
      const cells = [el("td", "col-status"), el("td"), skills, el("td", "col-level")];
      cells[0].append(box);
      cells[1].append(title);
      cells[3].append(Content.levelChip(ex.level));
      tr.append(...cells);
      return tr;
    }

    render();
  })
  .catch(Content.showError);
