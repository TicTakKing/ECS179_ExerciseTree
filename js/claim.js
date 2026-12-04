// Claim page: what the claim needs on the left, your draft on the right.

Content.load()
  .then((site) => {
    const { el, progress } = Content;
    const $ = (id) => document.getElementById(id);
    const id = Content.param("id");
    if (!site.claimById.has(id)) throw new Error(`No claim with id "${id}".`);

    const draft = $("draft");
    const pageTitle = document.title;
    let template = "";

    function render() {
      const claim = site.claimById.get(id);
      document.title = `${claim.title} · ${pageTitle}`;
      const source = site.sourceById.get(claim.source);
      const node = site.nodeById.get(claim.node);

      const meta = el("div", "chips");
      const skill = el("a", "chip", node.title);
      skill.href = `index.html?node=${encodeURIComponent(node.id)}`;
      meta.append(Content.levelChip(claim.level), skill, el("span", "chip", source.name), el("span", "chip", Content.effortName(claim.effort)));

      const lines = [
        `Class record for this kind of claim: ${Content.recordText(claim).toLowerCase()}.`,
        `Your current level in ${node.title}: ${Content.levelOf(site, node.id)}.`,
      ];
      if (!Content.raises(site, claim)) lines.push("This claim would not raise it.");
      if (source.note) lines.push(source.note);

      const body = el("article", "markdown");
      body.innerHTML = Content.renderMarkdown(claim.body || "");

      const criteria = el("article", "markdown");
      const list = el("ul");
      site.config.criteria[claim.level].forEach((c) => list.append(el("li", null, c)));
      criteria.append(el("h2", null, `What any ${claim.level} claim should show`), list);

      $("desc").replaceChildren(el("h1", null, claim.title), meta, el("p", "muted", lines.join(" ")), body, criteria);

      // Prev / next follow the suggested order.
      const i = site.claims.indexOf(claim);
      for (const [elId, target] of [["prev", site.claims[i - 1]], ["next", site.claims[i + 1]]]) {
        const a = $(elId);
        a.classList.toggle("disabled", !target);
        if (target) a.href = `claim.html?id=${encodeURIComponent(target.id)}`;
        else a.removeAttribute("href");
      }

      for (const elId of ["edit", "download", "delete"]) $(elId).hidden = claim.origin !== "mine";
      $("plan").replaceChildren(UI.outcomeSelect(claim, () => {}, "claim:plan"));

      // The draft starts from the activity's claim template and is saved as you type.
      template = source.template
        .replace("{competency}", node.title)
        .replace("{level}", claim.level === "Mastered" ? "Mastery" : claim.level);
      draft.value = progress.note(id) ?? template;
    }

    $("edit").onclick = () => UI.claimForm(site, site.claimById.get(id), render);
    $("download").onclick = () => UI.downloadClaim(site.claimById.get(id));
    $("delete").onclick = () => {
      if (!UI.confirmDelete(site, site.claimById.get(id))) return;
      if (site.claimById.has(id)) render();
      else location.href = "claims.html";
    };

    draft.addEventListener("input", () => progress.setNote(id, draft.value));

    $("copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(draft.value);
        $("copy").textContent = "Copied";
      } catch {
        draft.select();
        $("copy").textContent = "Press Ctrl+C";
      }
      setTimeout(() => ($("copy").textContent = "Copy"), 1500);
    };
    $("reset").onclick = () => {
      if (draft.value !== template && !confirm("Replace your draft with the empty template?")) return;
      progress.clearNote(id);
      draft.value = template;
    };

    render();
  })
  .catch(Content.showError);
