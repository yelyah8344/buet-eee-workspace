(function () {
  "use strict";

  // CGPA tracker: one letter grade per course per term, entered when BUET publishes results.
  // Shapes: context/data-model.md. Scale, credits and rules with sources: context/results.md.
  const storageKey = "bsd_cgpa_v1";

  // BUET undergraduate scale (cse.buet.ac.bd/academics/ug_eval). F counts toward neither
  // earned credits nor GPA; I, X, S, U, W carry no grade point.
  const math = window.PlannerBlood;
  const letters = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "D", "F"];
  const POINTS = Object.fromEntries(letters.map((grade, i) => [grade, math.grade_points(i)]));
  const NO_POINT = { I: "Incomplete", X: "Continuation", S: "Satisfactory", U: "Unsatisfactory", W: "Withdrawal" };
  const GRADES = [...Object.keys(POINTS), ...Object.keys(NO_POINT)];
  const MIN_CGPA = math.graduation_minimum(); // to graduate, 2023 EEE curriculum 13.5

  const text = value => typeof value === "string" && value.trim() !== "";
  const catalog = () => window.BUET_CATALOG?.SEMESTERS || {};
  const order = () => window.BUET_CATALOG?.SEM_ORDER || [];
  const validTarget = value => typeof value === "number" && !!math.valid_target(value);
  const fmt = x => x === null ? "–" : math.display_gpa(x).toFixed(2);

  // 2023 curriculum term tables: theory 3.0, sessional 1.5, thesis (EEE 400) 3.0 per term.
  function credits(course) {
    if (!course) return 0;
    return math.credits(!!course.theory, course.code === "EEE 400");
  }

  const normalize = raw => math.records(math.normalize_grades, raw);

  let state;
  try { state = normalize(JSON.parse(BSDStore.getItem(storageKey))); }
  catch { state = normalize(); }

  function put(next) {
    try {
      BSDStore.setItem(storageKey, JSON.stringify(next));
      state = next;
      return true;
    } catch {
      const status = document.getElementById("status");
      if (status) status.textContent = "Could not save results.";
      return false;
    }
  }

  const gradeOf = (sem, course) => state.grades.find(x => x.sem === sem && x.course === course)?.grade || "";

  const courseCodes = sem => (catalog()[sem]?.courses || []).map(course => course.code);

  function applyGrades(sem, changes) {
    const next = math.records(math.apply_grades, { state, sem, changes, codes: courseCodes(sem) });
    return !!next && put(next);
  }

  function setGrade(sem, course, grade) {
    return applyGrades(sem, [{ sem, course, grade }]);
  }

  function setTarget(value) {
    const n = value === null || value === "" ? null : Number(value);
    if (n !== null && !validTarget(n)) return false;
    return put({ ...state, target: n });
  }

  // Sums for one term: gpaCredits/points cover graded A+..D (F excluded, per the BUET rule).
  function termTotals(sem) {
    const term = catalog()[sem];
    const fields = ["registered", "earned", "gpaCredits", "points", "graded", "courses", "failed", "pending"];
    return math.withNumbers(fields.length, (ptr, totals) => {
      for (const course of term?.courses || []) {
        const grade = gradeOf(sem, course.code);
        math.record_grade(ptr, fields.length, GRADES.indexOf(grade), credits(course));
      }
      return Object.fromEntries(fields.map((key, i) => [key, totals[i]]));
    });
  }

  function termSummary(sem) {
    const t = termTotals(sem);
    return { ...t, gpa: t.gpaCredits ? math.average(t.points, t.gpaCredits) : null };
  }

  function overall() {
    const semesters = order();
    const length = semesters.length * 4;
    return math.withNumbers(length + 5, (ptr, values) => {
      semesters.forEach((sem, i) => {
        const t = termTotals(sem);
        values.set([t.gpaCredits, t.points, t.earned, t.graded], i * 4);
      });
      math.overall_results(ptr, length, ptr + length * values.BYTES_PER_ELEMENT, 5);
      const [gpaCredits, points, earned, terms, lastIndex] = values.subarray(length);
      return { gpaCredits, points, earned, terms, lastIndex, cgpa: gpaCredits ? math.average(points, gpaCredits) : null };
    });
  }

  // GPA needed over the next ungraded term to bring CGPA up (or down) to target.
  function targetPlan(target = state.target) {
    if (!validTarget(target)) return null;
    const all = overall();
    const nextSem = order()[all.lastIndex + 1];
    if (!nextSem) return { target, nextSem: null, cgpa: all.cgpa };
    const term = catalog()[nextSem];
    const n = term.courses.reduce((sum, c) => sum + credits(c), 0);
    const needed = math.needed(target, all.points, all.gpaCredits, n);
    const best = math.best(all.points, all.gpaCredits, n);
    const status = ["any-pass", "reachable", "out-of-reach"][math.reachability(needed)];
    return { target, nextSem, nextCredits: n, needed, best, cgpa: all.cgpa, status };
  }

  /* ── Grade sheet import (pasted/dropped text, or OCR of a screenshot: Windows OCR, Tesseract.js on the website) ── */

  const codesOf = code => math.records(math.course_codes, code);
  const parseSheet = raw => math.records(math.parse_sheet, String(raw || ""));

  function termIn(line) {
    const id = math.records(math.term_heading, String(line || ""));
    return order().includes(id) ? id : null;
  }

  // Keep each term's write independent so a storage error cannot be reported as a saved term.
  function importSheet(raw, sem) {
    const parts = math.records(math.grade_batches, {
      text: String(raw || ""), sem: sem || "",
      terms: order().map(id => ({ sem: id, codes: courseCodes(id) }))
    });
    const terms = [], unmatched = [];
    for (const found of parts) {
      if (!found.matched.length) { unmatched.push(...found.unmatched); continue; }
      const applied = applyGrades(found.sem, found.matched) ? found.matched.length : 0;
      if (!applied) continue;
      const same = terms.find(t => t.sem === found.sem);
      if (same) { same.applied += applied; same.unmatched.push(...found.unmatched); }
      else terms.push({ sem: found.sem, applied, unmatched: [...found.unmatched] });
    }
    for (const t of terms) unmatched.push(...t.unmatched);
    return { sem: terms[0]?.sem || null, terms, applied: terms.reduce((n, t) => n + t.applied, 0), unmatched: [...new Set(unmatched)] };
  }

  // Windows OCR returns words with boxes; rebuild text lines by vertical position.
  const ocrLines = words => math.records(math.sheet_lines, words || []);

  // Result-page screenshots are small and carry a grey "Not Official" watermark. Scaling up
  // 3x and keeping only dark pixels lets Windows OCR read every row (checked on real sheets).
  async function prepareImage(file) {
    const bitmap = await createImageBitmap(file);
    const scale = math.sheet_scale(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    filterPixels(img.data, canvas.width, canvas.height, true);
    ctx.putImageData(img, 0, 0);
    bitmap.close?.();
    return canvas.toDataURL("image/png");
  }

  function filterPixels(px, width, height, threshold) {
    if (!px.length) return;
    const ptr = math.blood_alloc(px.length, 16) >>> 0;
    if (!ptr) throw new Error("Unable to allocate screenshot buffer.");
    try {
      new Uint8Array(math.memory.buffer, ptr, px.length).set(px);
      if (!math.sheet_pixels(ptr, px.length, width, height, threshold)) {
        throw new RangeError("Invalid screenshot dimensions.");
      }
      px.set(new Uint8Array(math.memory.buffer, ptr, px.length));
    } finally {
      math.blood_free(ptr, px.length);
    }
  }

  const clearRules = (px, width, height) => filterPixels(px, width, height, false);

  async function ocrImage(file) {
    const invoke = window.__TAURI__?.core?.invoke;
    if (!invoke) throw new Error("Reading screenshots isn't available here. Copy the table text and paste that instead.");
    const dataUrl = await prepareImage(file);
    const parsed = JSON.parse(await invoke("ocr_routine_images", { items: [["sheet", dataUrl]] }));
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    return ocrLines(first?.words);
  }

  /* ── Rendering (#view-results) ── */

  function make(tag, props, ...kids) {
    const node = document.createElement(tag);
    Object.assign(node, props || {});
    for (const kid of kids) if (kid !== null && kid !== undefined) node.append(kid);
    return node;
  }

  function countBox(num, label) {
    return make("div", { className: "count-box" }, make("div", { className: "num", textContent: num }), make("div", { className: "lbl", textContent: label }));
  }

  function planText(plan) {
    if (!plan) return "Set a target CGPA to see the GPA you need next term.";
    if (!plan.nextSem) return "All eight terms have grades. Final CGPA " + fmt(plan.cgpa) + ".";
    const label = catalog()[plan.nextSem].label;
    const base = (plan.cgpa === null ? "With no grades yet, " : "From CGPA " + fmt(plan.cgpa) + ", ") +
      "reaching " + fmt(plan.target) + " needs GPA " + fmt(Math.max(plan.needed, 0)) + " in " + label + " (" + plan.nextCredits + " credits).";
    if (plan.status === "out-of-reach") return base + " That is above 4.00, so not possible in one term. A perfect 4.00 would give CGPA " + fmt(plan.best) + ".";
    if (plan.status === "any-pass") return base + " Passing every course (D or better) is enough.";
    return base;
  }

  let shownTerm = null; // the term whose courses are listed; null follows the last graded one

  // One bar per term, 0 to 4.00. The bars stay in the page so a changed GPA moves them.
  function renderChart(selected, target) {
    const chart = document.getElementById("cgpa-chart");
    if (!chart) return;
    if (!chart.children.length) {
      chart.append(...order().map((sem, i) => {
        const bar = make("button", { type: "button", id: "cgpa-tab-" + sem, className: "cgpa-bar" },
          make("span", { className: "cgpa-bar-gpa" }), make("i"), make("span", null, ...catalog()[sem].label.split(" ").flatMap(part => [make("b", { textContent: part }), " "])));
        bar.setAttribute("role", "tab");
        bar.setAttribute("aria-controls", "cgpa-terms");
        bar.addEventListener("click", () => showTerm(sem));
        bar.addEventListener("keydown", event => {
          const n = order().length;
          const to = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[event.key];
          if (to === undefined) return;
          event.preventDefault();
          showTerm(order()[to % n]);
          document.getElementById("cgpa-tab-" + order()[to % n]).focus();
        });
        return bar;
      }), make("div", { className: "cgpa-target-line", ariaHidden: "true" }, make("span")));
    }
    order().forEach((sem, i) => {
      const bar = chart.children[i], sum = termSummary(sem);
      bar.style.setProperty("--v", (sum.gpa || 0) / 4);
      bar.firstChild.textContent = sum.gpa === null ? "" : fmt(sum.gpa);
      bar.setAttribute("aria-label", catalog()[sem].label + ", " + (sum.gpa === null ? "no grades" : "GPA " + fmt(sum.gpa)));
      bar.setAttribute("aria-selected", String(sem === selected));
      bar.tabIndex = sem === selected ? 0 : -1;
    });
    const line = chart.lastChild;
    line.hidden = !target;
    line.style.setProperty("--v", (target || 0) / 4);
    line.firstChild.textContent = "Target " + fmt(target || 0);
  }

  function showTerm(sem) {
    const list = document.getElementById("cgpa-terms");
    const was = order().findIndex(id => document.getElementById("cgpa-tab-" + id)?.getAttribute("aria-selected") === "true");
    const step = order().indexOf(sem) - was;
    shownTerm = sem;
    render();
    if (step) list.firstElementChild?.animate?.(
      [{ opacity: 0, transform: "translateX(" + Math.sign(step) * 12 + "px)" }, { opacity: 1, transform: "none" }],
      { duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220, easing: "cubic-bezier(.16, 1, .3, 1)" });
  }

  function renderPlan(p) {
    const plan = document.getElementById("cgpa-plan");
    if (!plan) return;
    plan.textContent = planText(p);
    plan.dataset.status = p?.status || "";
  }

  // BIIS lists a term's courses by code. The first three terms follow it, to compare side by side.
  const BIIS_ORDER = ["L1T1", "L1T2", "L2T1"];
  function resultCourses(sem) {
    const courses = [...catalog()[sem].courses];
    return BIIS_ORDER.includes(sem) ? courses.sort((a, b) => a.code < b.code ? -1 : 1) : courses;
  }

  function renderTerm(sem) {
    const term = catalog()[sem];
    const sum = termSummary(sem);
    const head = make("div", { className: "cgpa-term-head" },
      make("h3", { className: "cgpa-term-name", textContent: term.label }),
      make("span", { className: "cgpa-term-gpa", textContent: sum.gpa === null ? "No grades" : "GPA " + fmt(sum.gpa) }),
      make("span", { className: "cgpa-term-meta", textContent: sum.graded + "/" + sum.courses + " graded · " + sum.earned + " cr earned" }));
    const body = make("tbody");
    for (const course of resultCourses(sem)) {
      const select = make("select", { className: "cgpa-grade", ariaLabel: "Grade for " + course.code });
      select.append(make("option", { value: "", textContent: "–" }));
      for (const g of GRADES) select.append(make("option", { value: g, textContent: g in POINTS ? g + " (" + POINTS[g].toFixed(2) + ")" : g + " · " + NO_POINT[g] }));
      select.value = gradeOf(sem, course.code);
      select.addEventListener("change", () => {
        if (!setGrade(sem, course.code, select.value)) return;
        shownTerm = sem;
        render();
        document.querySelector('#cgpa-terms [data-course="' + course.code + '"]')?.focus({ preventScroll: true });
      });
      select.dataset.course = course.code;
      const grade = gradeOf(sem, course.code);
      const gp = grade in POINTS ? POINTS[grade].toFixed(2) : "–";
      body.append(make("tr", grade === "F" ? { className: "is-fail" } : null,
        make("td", { textContent: course.code }), make("td", { textContent: course.name }),
        make("td", { className: "num", textContent: credits(course).toFixed(2) }),
        make("td", null, select), make("td", { className: "num", textContent: gp })));
    }
    const table = make("table", { className: "cgpa-table" },
      make("thead", null, make("tr", null, ...["Course", "Title", "Credits", "Grade", "Point"].map(h => make("th", { textContent: h })))), body);
    const panel = make("div", { className: "cgpa-term" }, head, make("div", { className: "cgpa-scroll" }, table));
    if (sum.failed) panel.append(make("p", { className: "cgpa-note", textContent: "F is not counted in GPA or earned credits. A core course must be repeated (best grade B)." }));
    return panel;
  }

  function render() {
    const view = document.getElementById("view-results");
    if (!view || !view.classList || !view.classList.contains("active")) return;
    const all = overall();
    const fact = document.getElementById("cgpa-headline");
    if (fact) fact.textContent = all.cgpa === null ? "No grades yet." : "Your CGPA is " + fmt(all.cgpa) + ".";
    const start = document.getElementById("cgpa-start");
    if (start) start.hidden = all.terms > 0;
    const counts = document.getElementById("cgpa-counts");
    if (counts) {
      counts.hidden = !all.terms;
      counts.replaceChildren(countBox(String(all.earned), "Credits earned"),
        countBox(String(all.terms), "Terms graded"), countBox(fmt(targetPlan()?.needed ?? null), "GPA needed next"));
    }
    renderPlan(targetPlan());
    const below = document.getElementById("cgpa-min-note");
    if (below) below.hidden = !(all.cgpa !== null && all.cgpa < MIN_CGPA);
    const list = document.getElementById("cgpa-terms");
    if (list) {
      const sem = shownTerm || order()[Math.max(all.lastIndex, 0)];
      renderChart(sem, state.target);
      list.setAttribute("aria-labelledby", "cgpa-tab-" + sem);
      list.replaceChildren(renderTerm(sem));
    }
  }

  let undoGrades = null;

  function showImport(message, canUndo) {
    const out = document.getElementById("cgpa-import-status");
    if (!out) return;
    out.replaceChildren(message);
    if (!canUndo) return;
    const undo = make("button", { type: "button", className: "cgpa-undo", textContent: "Undo" });
    undo.addEventListener("click", () => {
      if (undoGrades && put({ ...state, grades: undoGrades })) { undoGrades = null; showImport("Import undone."); render(); }
    });
    out.append(" ", undo);
  }

  function missingText(sem) {
    const left = catalog()[sem].courses.filter(c => !gradeOf(sem, c.code)).map(c => c.code);
    return left.length ? " Still without a grade: " + left.join(", ") + "." : "";
  }

  function importMessage(result) {
    if (!result.applied) return "No grades found. The sheet needs course numbers with letter grades, like \"EEE 101 ... 3.00 A+ 4.00\".";
    return result.terms.map(t => {
      const label = catalog()[t.sem].label;
      return "Saved " + t.applied + " grade" + (t.applied === 1 ? "" : "s") + " to " + label + "." +
        missingText(t.sem) +
        (t.unmatched.length ? " Not in " + label + ": " + [...new Set(t.unmatched)].join(", ") + ". Enter those by hand." : "");
    }).join(" ");
  }

  // One entry point for pasted or dropped text and images.
  let busy = false;
  async function importInput(source) {
    if (busy) return;
    busy = true;
    const zone = document.getElementById("cgpa-import-form");
    zone?.classList?.add("is-busy");
    try {
      let raw = source;
      if (typeof source !== "string") {
        showImport("Reading the screenshot…");
        raw = await ocrImage(source);
      }
      const before = state.grades;
      const result = importSheet(raw, "");
      if (result.applied) {
        undoGrades = before;
        shownTerm = result.terms.at(-1).sem;
      }
      showImport(importMessage(result) + (result.applied || typeof source === "string" ? "" : " Try a sharper screenshot, or copy the table text and paste that."), result.applied > 0);
    } catch (err) {
      showImport(err.message || "Grade sheet import failed.");
    } finally {
      busy = false;
      zone?.classList?.remove("is-busy");
      render();
    }
  }

  const isImage = f => f && (!f.type || f.type.indexOf("image/") === 0);
  const typing = el => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

  function initImport() {
    const zone = document.getElementById("cgpa-import-form");
    const file = document.getElementById("cgpa-import-image");
    if (!zone || !file) return;
    const pick = () => file.click();
    zone.addEventListener("click", event => { if (event.target !== file) pick(); });
    zone.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(); }
    });
    file.addEventListener("change", () => {
      const picked = file.files && file.files[0];
      file.value = "";
      if (isImage(picked)) importInput(picked);
    });
    zone.addEventListener("dragover", event => { event.preventDefault(); zone.classList.add("drag-over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
    zone.addEventListener("drop", event => {
      event.preventDefault();
      zone.classList.remove("drag-over");
      const dt = event.dataTransfer;
      const img = [...(dt?.files || [])].find(isImage);
      if (img) return void importInput(img);
      const dropped = dt?.getData?.("text/plain");
      if (dropped && dropped.trim()) importInput(dropped);
    });
    // Ctrl+V anywhere on the Results tab: an image is read with OCR, text is parsed directly.
    document.addEventListener("paste", event => {
      const view = document.getElementById("view-results");
      if (!view?.classList?.contains("active")) return;
      const data = event.clipboardData;
      const img = [...(data?.items || [])].filter(it => it.kind === "file" && it.type.indexOf("image/") === 0).map(it => it.getAsFile()).find(Boolean)
        || [...(data?.files || [])].find(isImage);
      if (img) { event.preventDefault(); return void importInput(img); }
      if (typing(event.target) || typing(document.activeElement)) return;
      const pasted = data?.getData?.("text/plain");
      if (pasted && pasted.trim()) { event.preventDefault(); importInput(pasted); }
    });
  }

  function init() {
    const target = document.getElementById("cgpa-target");
    const form = document.getElementById("cgpa-target-form");
    if (target && state.target !== null) target.value = state.target.toFixed(2);
    form?.addEventListener("submit", event => {
      event.preventDefault();
      // The input's min/max/step block bad values before submit; empty clears the target.
      if (setTarget(target.value)) render();
    });
    // Show the plan while typing; Plan saves it.
    target?.addEventListener("input", () => {
      const value = target.validity.valid && target.value !== "" ? Number(target.value) : null;
      renderPlan(targetPlan(value));
      renderChart(shownTerm || order()[Math.max(overall().lastIndex, 0)], value);
    });
    document.getElementById("cgpa-start-import")?.addEventListener("click", () => {
      const zone = document.getElementById("cgpa-import-form");
      zone.scrollIntoView({ block: "center" });
      zone.focus({ preventScroll: true });
    });
    initImport();
    document.addEventListener("planner:view", event => { if (event.detail === "results") render(); });
    document.addEventListener("planner:backup-restored", render);
  }

  window.CGPA = {
    storageKey, POINTS, GRADES, MIN_CGPA, credits, gradeOf, setGrade, setTarget,
    termSummary, overall, targetPlan, codesOf, parseSheet, importSheet, importInput, resultCourses, clearRules, termIn, ocrLines, render,
    getBackup: () => structuredClone(state),
    restoreBackup: raw => put(normalize(raw))
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
