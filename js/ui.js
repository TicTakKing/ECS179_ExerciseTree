// Pieces shared by the pages: the grade panel, the claim form, the plan outcome selector,
// sheet import, plan export/import and claim download.

const UI = (() => {
  const { el, progress } = Content;

  const OUTCOMES = [
    ["", "Not planned"],
    ["verified", "Verified"],
    ["lower", "Verified lower"],
    ["unverified", "Unverified"],
  ];

  const STATUS_TEXT = {
    verified: "verified",
    lower: "verified at a lower level",
    revision: "revision needed",
    review: "in instructor review",
    unverified: "unverified",
    ungraded: "not graded yet",
  };

  // Re-renders without losing keyboard focus: controls are matched by data-focus.
  function keepFocus(render) {
    const key = document.activeElement?.dataset?.focus;
    render();
    if (key) document.querySelector(`[data-focus="${CSS.escape(key)}"]`)?.focus();
  }

  function button(label, onClick, className = "btn") {
    const b = el("button", className, label);
    b.type = "button";
    b.onclick = onClick;
    return b;
  }

  // Puts a claim in your plan with the result you want to assume for it.
  function outcomeSelect(claim, onChange, focusKey) {
    const select = el("select", "outcome");
    for (const [value, label] of OUTCOMES) select.append(new Option(label, value));
    select.value = progress.outcome(claim.id);
    select.dataset.outcome = select.value;
    select.dataset.focus = focusKey;
    select.setAttribute("aria-label", `Plan for "${claim.title}"`);
    select.onchange = () => {
      progress.setOutcome(claim.id, select.value);
      select.dataset.outcome = select.value;
      onChange();
    };
    return select;
  }

  // ---- dialogs ----
  function dialog(title) {
    const box = el("dialog", "dialog");
    const form = el("form");
    form.noValidate = true;
    form.append(el("h2", null, title));
    box.append(form);
    box.addEventListener("close", () => box.remove());
    document.body.append(box);
    return { box, form };
  }

  function field(label, input) {
    const wrap = el("label", "field");
    wrap.append(el("span", null, label), input);
    return wrap;
  }

  function choice(options, value) {
    const select = el("select");
    for (const [v, label] of options) select.append(new Option(label, v));
    if (value && options.some(([v]) => v === value)) select.value = value;
    return select;
  }

  // Competencies grouped by domain, in tree order.
  function nodeSelect(site, value) {
    const select = el("select");
    const groups = new Map();
    const seen = new Set();
    (function walk(nodes) {
      for (const n of nodes) {
        if (seen.has(n)) continue;
        seen.add(n);
        if (Content.isAssessed(n)) {
          const domain = Content.domainOf(site, n)?.title || "Other";
          if (!groups.has(domain)) groups.set(domain, el("optgroup"));
          groups.get(domain).label = domain;
          groups.get(domain).append(new Option(n.title, n.id));
        }
        walk(n.children);
      }
    })(site.roots);
    select.append(...groups.values());
    if (value && site.nodeById.has(value)) select.value = value;
    return select;
  }

  // New claim when `preset` has no id, otherwise edits that claim. `preset` may name a
  // node or source to start from.
  function claimForm(site, preset, onSave) {
    const editing = !!preset.id;
    const { box, form } = dialog(editing ? "Edit claim" : "New claim");

    const title = el("input");
    title.value = preset.title || "";
    title.maxLength = 120;
    title.required = true;
    title.placeholder = "Competency: what you would point to";
    const node = nodeSelect(site, preset.node);
    // Without a preset, start on the first open activity that has a free slot.
    const free = site.config.sources.find((s) => {
      const u = Content.sourceUsage(site, s.id);
      return !progress.closed(s.id) && u.submitted.length + u.planned.length < s.limit;
    });
    const source = choice(site.config.sources.map((s) => [s.id, s.name]), preset.source || free?.id);
    const level = choice(Object.keys(site.config.criteria).map((l) => [l, l]), preset.level || "Developed");
    const effort = choice(site.config.efforts.map((e) => [e.id, e.name]), preset.effort || "small");
    const body = el("textarea");
    body.rows = 9;
    body.value = preset.body || "";
    body.placeholder = "## What this claim needs\n\n## Evidence leads\n\n- Files, commits or features to point to.";

    const row = el("div", "field-row");
    row.append(field("Level", level), field("Work", effort));
    form.append(field("Title", title), field("Competency", node), field("Activity", source), row, field("Notes (Markdown)", body));

    const plan = el("input");
    plan.type = "checkbox";
    plan.checked = true;
    if (!editing) {
      const label = el("label", "check");
      label.append(plan, " Add to my plan, assuming it is verified");
      form.append(label);
    }

    const actions = el("div", "dialog__actions");
    const save = el("button", "btn btn--primary", "Save claim");
    save.type = "submit";
    actions.append(button("Cancel", () => box.close()), save);
    form.append(actions);

    form.onsubmit = (e) => {
      e.preventDefault();
      if (!title.value.trim()) return title.focus();
      const id = Content.saveClaim(preset.id, {
        title: title.value.trim(),
        node: node.value,
        source: source.value,
        level: level.value,
        effort: effort.value,
        body: body.value,
      });
      if (!editing && plan.checked) progress.setOutcome(id, "verified");
      site.rebuild();
      box.close();
      onSave(id);
    };
    box.showModal();
    title.focus();
  }

  function importSheetDialog(site, onDone) {
    const { box, form } = dialog("Import competency sheet");
    const file = el("input");
    file.type = "file";
    file.accept = ".csv,text/csv";
    const who = el("input");
    who.placeholder = "e.g. your Student Chosen ID";
    who.autocomplete = "off";
    const error = el("p", "warning");
    error.setAttribute("role", "alert");

    form.append(
      el("p", "muted", "The file is read in this browser and not uploaded. Only your row and class totals are saved. Importing replaces an earlier sheet and any levels you edited by hand."),
      field("Class sheet (.csv)", file),
      field("Your Hacker Alias or Student Chosen ID", who),
      error
    );
    const actions = el("div", "dialog__actions");
    const submit = el("button", "btn btn--primary", "Import");
    submit.type = "submit";
    actions.append(button("Cancel", () => box.close()), submit);
    form.append(actions);

    form.onsubmit = async (e) => {
      e.preventDefault();
      error.textContent = "";
      if (!file.files[0]) return (error.textContent = "Choose the CSV file first.");
      try {
        const { baseline, warnings } = Sheet.read({
          config: site.config,
          nodeIds: site.nodes.filter(Content.isAssessed).map((n) => n.id),
          gradedIds: site.nodes.filter(Content.isGraded).map((n) => n.id),
          gradeOf: (values) => Content.standing(values).grade,
          text: await file.files[0].text(),
          who: who.value,
        });
        progress.setBaseline(baseline);
        site.rebuild();
        onDone();

        const { matched, graded } = baseline.gradeCheck;
        const done = el("div", "dialog__actions");
        done.append(button("Done", () => box.close(), "btn btn--primary"));
        form.replaceChildren(
          el("h2", null, "Sheet imported"),
          el("p", null, `Sheet grade: ${baseline.grade || "none yet"}. Claims on record: ${baseline.submitted.length}.`),
          el("p", "muted", `The grade rules match ${matched} of ${graded} graded profiles in the sheet.`),
          ...warnings.map((w) => el("p", "warning", w)),
          done
        );
      } catch (err) {
        console.error(err);
        error.textContent = err.message;
      }
    };
    box.showModal();
  }

  // ---- files ----
  const today = () => new Date().toLocaleDateString("en-CA");

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = el("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // The ".local.json" ending keeps an export out of git: it holds your grades.
  function exportPlan() {
    const file = { format: "skilltree-plan", version: 2, data: Content.exportData() };
    download(`skilltree-plan-${today()}.local.json`, JSON.stringify(file, null, 2), "application/json");
  }

  const SECTION_NAMES = {
    baseline: "imported sheet",
    edits: "hand-edited levels",
    stages: "stage counts",
    planned: "plan",
    closed: "closed activities",
    notes: "drafts",
    course: "course scores",
  };

  async function loadPlanFile(site, file, onDone) {
    const parsed = JSON.parse(await file.text());
    if (parsed?.format !== "skilltree-plan") throw new Error("This isn't a plan file from this site.");
    const data = Content.readImport(parsed.data);

    const all = Object.entries(data.claims || {});
    const good = all.filter(([, c]) => !Content.claimProblem(site, c));
    if (data.claims) data.claims = Object.fromEntries(good);
    const mine = Content.exportData().claims;
    const overwritten = good.filter(([id]) => Object.hasOwn(mine, id)).length;
    const replaced = Object.keys(data).filter((k) => k !== "claims").map((k) => SECTION_NAMES[k]);

    const question = [
      `Add ${good.length} claim(s)${overwritten ? `, ${overwritten} of them replacing yours` : ""}.`,
      replaced.length ? `Replace your ${replaced.join(", ")}.` : "",
      all.length > good.length ? `${all.length - good.length} claim(s) with unknown values will be skipped.` : "",
      "Continue?",
    ];
    if (!confirm(question.filter(Boolean).join("\n"))) return;
    Content.importData(data);
    site.rebuild();
    onDone();
  }

  function importPlan(site, onDone) {
    const input = el("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.id = "plan-file";
    input.hidden = true;
    document.getElementById(input.id)?.remove();
    document.body.append(input);
    input.onchange = () =>
      loadPlanFile(site, input.files[0], onDone)
        .catch((err) => {
          console.error(err);
          alert(`Couldn't import the plan: ${err.message}`);
        })
        .finally(() => input.remove());
    input.click();
  }

  // The same format as the files in content/claims/.
  function claimToMarkdown(claim) {
    return [
      "---",
      `title: "${claim.title.replace(/[\r\n]+/g, " ")}"`,
      `node: ${claim.node}`,
      `source: ${claim.source}`,
      `level: ${claim.level}`,
      `effort: ${claim.effort}`,
      "---",
      (claim.body || "").replace(/\r\n?/g, "\n").trimEnd(),
      "",
    ].join("\n");
  }

  const downloadClaim = (claim) => download(`${claim.id}.md`, claimToMarkdown(claim), "text/markdown");

  // Returns true if the claim was deleted.
  function confirmDelete(site, claim) {
    const hasFile = site.fileClaims.some((c) => c.id === claim.id);
    const after = hasFile ? "The copy in content/claims/ will show again." : "Its plan and draft go with it.";
    if (!confirm(`Delete "${claim.title}"?\n${after}`)) return false;
    Content.deleteClaim(site, claim.id);
    site.rebuild();
    return true;
  }

  // ---- grade panel ----
  function requirementText(site, r) {
    const name = site.sourceById.get(r.source)?.short || r.source;
    const what = r.kind === "stages" ? `of ${r.of} ${r.unit} verified` : `claims verified at ${r.minLevel} or higher`;
    return `${r.met ? "✓" : "✗"} ${name}: ${r.have} ${what}, need ${r.need}`;
  }

  function courseBlock(now, then, changed) {
    const block = el("div", "course");
    const result = el("p", "course__result");
    const update = () => {
      const game = progress.course("game");
      const practice = progress.course("practice");
      const a = Content.courseGrade(now.grade, game, practice);
      const b = Content.courseGrade(then.grade, game, practice);
      const show = (g) => `${g.grade} (${g.points})`;
      result.textContent = !a ? "Enter both scores to see your course grade." : changed ? `${show(a)} → ${show(b)}` : show(a);
    };
    const score = (key, label) => {
      const input = el("input");
      input.type = "number";
      input.min = 0;
      input.max = 100;
      input.value = progress.course(key) ?? "";
      input.dataset.focus = `course:${key}`;
      input.oninput = () => {
        const n = Number(input.value);
        progress.setCourse(key, input.value !== "" && n >= 0 && n <= 100 ? n : undefined);
        update();
      };
      return field(label, input);
    };
    block.append(el("h3", null, "Course grade"), score("game", "Final game %"), score("practice", "Professional practice %"), result);
    update();
    return block;
  }

  // The grade summary shown on the roadmap and the planner.
  function gradeSummary(site, onImportSheet) {
    const box = el("div", "grade");
    const baseline = progress.baseline();
    const now = Content.current(site);
    const then = Content.project(site);
    const planned = site.claims.filter((c) => progress.planned(c.id) && !progress.closed(c.source)).length;
    const changed = planned > 0 || then.grade !== now.grade || then.bonus.earned !== now.bonus.earned;

    const head = el("div", "grade__head");
    head.title = site.config.gradeNote;
    head.append(el("span", "grade__letter", now.grade));
    if (changed) head.append(el("span", "muted", "→"), el("span", "grade__letter grade__letter--plan", then.grade));
    const caption = changed
      ? `Profile grade: now → with your plan (${planned} claim(s))`
      : "Current profile grade · plan claims to project";
    box.append(head, el("div", "muted", caption));

    if (!baseline) {
      box.append(el("p", "muted", "No sheet imported, so levels start at Not assessed."));
      box.append(button("Import sheet", onImportSheet));
    }

    const change = (a, b) => (a === b ? String(a) : `${a} → ${b}`);
    const yesNo = (b) => (b ? "yes" : "no");
    const stats = el("dl");
    for (const [label, value, hint] of [
      ["Developed or higher", `${change(now.developed, then.developed)} of ${now.total}`],
      ["Mastered", change(now.mastered, then.mastered)],
      ["Unlocked or higher", change(now.unlocked, then.unlocked)],
      ["Set Bonus", change(yesNo(now.bonus.earned), yesNo(then.bonus.earned)), then.bonus.requirements.map((r) => requirementText(site, r)).join("\n")],
    ]) {
      const dt = el("dt", null, label);
      const dd = el("dd", null, value);
      if (hint) dt.title = dd.title = hint;
      stats.append(dt, dd);
    }
    box.append(stats);

    const next = Content.nextStep(then);
    const needs = next && [
      next.developed && `${next.developed} more Developed or higher`,
      next.mastered && `${next.mastered} more Mastered`,
      next.unlocked && `${next.unlocked} more Unlocked or higher`,
    ].filter(Boolean);
    box.append(el("p", "grade__next", next ? `${next.grade} needs ${needs.join(" and ")}.` : "This is the highest profile grade."));

    if (then.ifBonus) {
      const gains = [
        then.ifBonus.developed > then.developed && `${then.ifBonus.developed - then.developed} Developed or higher`,
        then.ifBonus.unlocked > then.unlocked && `${then.ifBonus.unlocked - then.unlocked} Unlocked or higher`,
      ].filter(Boolean);
      if (gains.length) {
        const raise = then.ifBonus.grade === then.grade ? "" : `, raising this to ${then.ifBonus.grade}`;
        box.append(el("p", "muted", `The Set Bonus would add ${gains.join(" and ")}${raise}.`));
      }
    }

    box.append(courseBlock(now, then, changed));

    const warnings = Content.planWarnings(site);
    const edited = site.nodes.some((n) => progress.edited(n.id));
    if (baseline?.grade && !edited && now.grade !== baseline.grade) {
      warnings.push(`The grade rules give ${now.grade} but the sheet says ${baseline.grade}. Check your gradebook.`);
    }
    if (baseline && !baseline.setBonus && Content.bonusStatus(site, false).allMet) {
      warnings.push("Your sheet meets the Set Bonus requirements but shows it as not achieved. Check your gradebook.");
    }
    const check = baseline?.gradeCheck;
    if (check && check.matched !== check.graded) {
      warnings.push(`The grade rules match only ${check.matched} of ${check.graded} graded profiles in the sheet.`);
    }
    if (progress.saveFailed()) warnings.push("This browser isn't saving your changes. Export your plan before leaving.");
    warnings.forEach((w) => box.append(el("p", "warning", w)));

    if (baseline) box.append(el("div", "grade__foot muted", `Sheet imported ${baseline.imported}`));
    return box;
  }

  return {
    STATUS_TEXT, keepFocus, button, outcomeSelect, claimForm, importSheetDialog, exportPlan,
    importPlan, downloadClaim, claimToMarkdown, confirmDelete, requirementText, gradeSummary,
  };
})();
