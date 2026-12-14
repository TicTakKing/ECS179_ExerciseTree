// Reads the class competency sheet (CSV) in the browser. Column names and the sheet's
// spellings come from "sheet" in content/config.json. Only your own row and class totals
// are returned: no names, IDs or other students' rows are kept.

const Sheet = (() => {
  // RFC 4180: quoted fields may hold commas, newlines and doubled quotes.
  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const endRow = () => {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') field += c;
        else if (text[i + 1] === '"') field += text[++i];
        else quoted = false;
      } else if (c === '"' && field === "") quoted = true;
      else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        endRow();
      } else field += c;
    }
    if (field !== "" || row.length) endRow();
    return rows;
  }

  const DECIDED = ["verified", "lower", "revision", "unverified"];

  // `nodeIds` are the nodes that can hold a level, `gradedIds` the ones that count toward
  // the grade, and `gradeOf` turns a list of level names into a letter.
  function read({ config, nodeIds, gradedIds, gradeOf, text, who }) {
    const spec = config.sheet;
    who = who.trim();
    if (!who) throw new Error("Enter your Hacker Alias or Student Chosen ID.");

    const [header = [], ...data] = parseCsv(text);
    const rows = data.map((cells) => new Map(header.map((name, i) => [name, (cells[i] || "").trim()])));

    const slug = (name) => {
      const s = name.trim().toLowerCase().replace(/ /g, "-");
      return spec.aliases[s] || s;
    };
    const competencies = new Map(header.filter((c) => nodeIds.includes(slug(c))).map((c) => [slug(c), c]));
    const columns = (pattern) =>
      header.flatMap((c) => {
        const m = c.match(new RegExp(pattern));
        return m ? [[c, `ex${m[1]}`]] : [];
      });
    const claimColumns = columns(spec.claimColumn);
    const progressColumns = columns(spec.progressColumn);

    const missing = [spec.aliasColumn, spec.idColumn, spec.setBonusColumn, spec.gradeColumn].filter((c) => !header.includes(c));
    if (!competencies.size) missing.push("competency columns");
    if (!claimColumns.length) missing.push("claim columns");
    if (!progressColumns.length) missing.push("exercise progress columns");
    if (missing.length) throw new Error(`This doesn't look like the competency sheet (missing: ${missing.join(", ")}).`);

    const matches = rows.filter((r) => r.get(spec.idColumn) === who || r.get(spec.aliasColumn) === who);
    if (!matches.length) throw new Error("No row has that ID or alias.");
    if (matches.length > 1) throw new Error(`${matches.length} rows share that ID. Use your Hacker Alias instead.`);
    const me = matches[0];

    const warnings = new Set();
    const levelName = (raw) => spec.levels[raw.toLowerCase()];

    function levelsOf(row) {
      const levels = {};
      for (const [node, column] of competencies) {
        const level = levelName(row.get(column));
        if (!level) warnings.add(`Unknown level "${row.get(column)}" in column "${column}" was read as ${spec.levels[""]}.`);
        levels[node] = level || spec.levels[""];
      }
      return levels;
    }

    function claimsOf(row) {
      return claimColumns.flatMap(([column, source]) => {
        const parts = row.get(column).split("|").map((p) => p.trim());
        if (parts.length !== 3) return []; // empty or "No claim"
        const node = slug(parts[0]);
        const level = levelName(parts[1]);
        const status = spec.statuses[parts[2].toLowerCase()];
        if (!competencies.has(node) || !level || !status) {
          if (row === me) warnings.add(`Skipped one of your claims with an unexpected spelling: "${row.get(column)}".`);
          return [];
        }
        return [{ source, node, level, status }];
      });
    }

    const classStats = {};
    const gradeCheck = { matched: 0, graded: 0 };
    for (const row of rows) {
      for (const c of claimsOf(row)) {
        if (!DECIDED.includes(c.status)) continue;
        const s = (classStats[`${c.source}|${c.node}|${c.level}`] ||= { verified: 0, total: 0 });
        s.total++;
        if (c.status === "verified") s.verified++;
      }
      const grade = row.get(spec.gradeColumn);
      if (grade) {
        const levels = levelsOf(row);
        gradeCheck.graded++;
        if (gradeOf(gradedIds.map((id) => levels[id])) === grade) gradeCheck.matched++;
      }
    }

    const progress = {};
    for (const [column, source] of progressColumns) {
      const [done, total] = me.get(column).split("/");
      progress[source] = [Number(done) || 0, Number(total) || 0];
    }

    const baseline = {
      imported: new Date().toLocaleDateString("en-CA"), // yyyy-mm-dd, local time
      grade: me.get(spec.gradeColumn) || null,
      setBonus: me.get(spec.setBonusColumn) === spec.setBonusAchieved,
      levels: levelsOf(me),
      progress,
      submitted: claimsOf(me),
      classStats,
      gradeCheck,
    };
    return { baseline, warnings: [...warnings] };
  }

  return { parseCsv, read };
})();

// Lets the importer be checked with Node, outside the browser.
if (typeof module !== "undefined") module.exports = Sheet;
