// Exercise page: one exercise's description on the left, private notes on the right.

Content.load()
  .then((site) => {
    const { el, progress } = Content;
    const id = Content.param("id");
    const ex = site.exerciseById.get(id);
    if (!ex) throw new Error(`No exercise with id "${id}".`);
    document.title = `${ex.title} · ${site.config.title}`;

    const meta = el("div", "chips");
    meta.append(Content.levelChip(ex.level));
    for (const nodeId of ex.nodes) {
      const chip = el("a", "chip", site.nodeById.get(nodeId).title);
      chip.href = `index.html?node=${encodeURIComponent(nodeId)}`;
      meta.append(chip);
    }
    if (ex.link) {
      const link = el("a", "chip chip--link", "Assignment link ↗");
      link.href = ex.link;
      link.target = "_blank";
      link.rel = "noopener";
      meta.append(link);
    }
    const body = el("article", "markdown");
    body.innerHTML = Content.renderMarkdown(ex.body);
    document.getElementById("desc").replaceChildren(el("h1", null, ex.title), meta, body);

    // Prev / next follow the exercise list's order.
    const i = site.exercises.indexOf(ex);
    for (const [elId, target] of [["prev", site.exercises[i - 1]], ["next", site.exercises[i + 1]]]) {
      const a = document.getElementById(elId);
      if (target) a.href = `exercise.html?id=${encodeURIComponent(target.id)}`;
      else a.classList.add("disabled");
    }

    const doneBtn = document.getElementById("done");
    const showDone = () => {
      const done = progress.isDone(ex.id);
      doneBtn.textContent = done ? "✓ Completed" : "Mark complete";
      doneBtn.classList.toggle("btn--done", done);
    };
    doneBtn.onclick = () => {
      progress.setDone(ex.id, !progress.isDone(ex.id));
      showDone();
    };
    showDone();

    const notes = document.getElementById("notes");
    notes.value = progress.note(ex.id);
    notes.addEventListener("input", () => progress.setNote(ex.id, notes.value));
  })
  .catch(Content.showError);
