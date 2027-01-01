(function () {
  "use strict";

  // CGPA tracker: one letter grade per course per term, entered when BUET publishes results.
  // Shapes: context/data-model.md. Scale, credits and rules with sources: context/results.md.
  const storageKey = "bsd_cgpa_v1";

  // BUET undergraduate scale (cse.buet.ac.bd/academics/ug_eval). F counts toward neither
  // earned credits nor GPA; I, X, S, U, W carry no grade point.
  const math = window.PlannerBlood;
  const letters = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "D", "F"];
  const POINTS = Object.fromEntries(letters.map((grade, i) => [grade, math.display_gpa(math.grade_points(i))]));
  const GRADES = [...letters, "I", "X", "S", "U", "W"];
  const MIN_CGPA = math.graduation_minimum(); // to graduate, 2023 EEE curriculum 13.5

  const text = value => typeof value === "string" && value.trim() !== "";
  const catalog = () => window.BUET_CATALOG?.SEMESTERS || {};
  const order = () => window.BUET_CATALOG?.SEM_ORDER || [];
  const validTarget = value => typeof value === "number" && !!math.valid_target(value);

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
      if (status) status.textContent = ask("cgWords", { key: "save" });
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
    if (!invoke) throw new Error(ask("cgWords", { key: "ocr" }));
    const dataUrl = await prepareImage(file);
    const parsed = JSON.parse(await invoke("ocr_routine_images", { items: [["sheet", dataUrl]] }));
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    return ocrLines(first?.words);
  }

  /* ── Rendering (#view-results) ── */

  const { ask, draw } = window.PlannerView;
  const byId = id => document.getElementById("cgpa-" + id);
  let shownTerm = null;

  function resultCourses(sem) {
    const courses = catalog()[sem].courses;
    return ask("cgOrder", { sem, courses }).map(i => courses[i]);
  }

  function courseRows(sem) {
    return catalog()[sem].courses.map(c => ({
      code: c.code, name: c.name, credits: credits(c), grade: gradeOf(sem, c.code)
    }));
  }

  function run([action, sem, code], event) {
    if (action === "term") showTerm(sem);
    if (action === "key") {
      const to = Object.hasOwn(sem, event.key) && sem[event.key];
      if (!to) return;
      event.preventDefault();
      showTerm(to);
      byId("tab-" + to).focus();
    }
    if (action === "grade" && setGrade(sem, code, event.target.value)) {
      shownTerm = sem;
      render();
      event.target.focus({ preventScroll: true });
    }
    if (action === "undo" && undoGrades && put({ ...state, grades: undoGrades })) {
      undoGrades = null;
      showImport("undo");
      render();
    }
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

  function render() { drawResults(state.target, false); }

  function drawResults(target, preview) {
    if (!preview && !document.getElementById("view-results")?.classList?.contains("active")) return;
    const page = math.ask("screen_tool", "cgResults", {
      terms: order().map(sem => ({
        sem, label: catalog()[sem].label,
        courses: catalog()[sem].courses.map(({ code, theory, name }) => ({
          code, theory: !!theory, name: preview ? undefined : name, grade: gradeOf(sem, code),
        })),
      })),
      shown: shownTerm, target, preview, minimum: MIN_CGPA,
      points: preview ? undefined : POINTS, grades: preview ? undefined : GRADES,
    });
    if (byId("plan")) {
      byId("plan").textContent = page.plan;
      byId("plan").dataset.status = page.status;
    }
    if (byId("chart")) draw(byId("chart"), page.chart, run);
    if (preview) return;
    if (byId("headline")) byId("headline").textContent = page.headline;
    if (byId("start")) byId("start").hidden = page.start;
    if (byId("min-note")) byId("min-note").hidden = page.hideMinimum;
    if (byId("counts")) {
      byId("counts").hidden = page.hideCounts;
      draw(byId("counts"), page.counts, run);
    }
    if (byId("terms")) {
      byId("terms").setAttribute("aria-labelledby", page.label);
      draw(byId("terms"), page.panel, run);
    }
  }

  let undoGrades = null;
  function showImport(state, result, image, error) {
    const out = byId("import-status");
    if (!out) return;
    const terms = result?.terms.map(t => ({ ...t, label: catalog()[t.sem].label, rows: courseRows(t.sem) }));
    draw(out, ask("cgImport", { state, result: result && { ...result, terms }, image, error }), run);
  }

  // One entry point for pasted or dropped text and images.
  let busy = false;
  const busyClass = ask("cgWords", { key: "busy" });
  const dragClass = ask("cgWords", { key: "drag" });
  async function importInput(source) {
    if (busy) return;
    busy = true;
    const zone = document.getElementById("cgpa-import-form");
    zone?.classList?.add(busyClass);
    try {
      let raw = source;
      if (typeof source !== "string") {
        showImport("reading");
        raw = await ocrImage(source);
      }
      const before = state.grades;
      const result = importSheet(raw, "");
      if (result.applied) {
        undoGrades = before;
        shownTerm = result.terms.at(-1).sem;
      }
      showImport("result", result, typeof source !== "string");
    } catch (err) {
      showImport("error", null, false, err.message);
    } finally {
      busy = false;
      zone?.classList?.remove(busyClass);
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
    zone.addEventListener("dragover", event => { event.preventDefault(); zone.classList.add(dragClass); });
    zone.addEventListener("dragleave", () => zone.classList.remove(dragClass));
    zone.addEventListener("drop", event => {
      event.preventDefault();
      zone.classList.remove(dragClass);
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
    if (target && state.target !== null) target.value = ask("cgWords", { key: "target", target: state.target });
    form?.addEventListener("submit", event => {
      event.preventDefault();
      // The input's min/max/step block bad values before submit; empty clears the target.
      if (setTarget(target.value)) render();
    });
    // Show the plan while typing; Plan saves it.
    target?.addEventListener("input", () => {
      const value = target.validity.valid && target.value !== "" ? Number(target.value) : null;
      drawResults(value, true);
    });
    document.getElementById("cgpa-start-import")?.addEventListener("click", () => {
      const zone = document.getElementById("cgpa-import-form");
      zone.scrollIntoView({ block: "center" });
      zone.focus({ preventScroll: true });
    });
    initImport();
    document.addEventListener("planner:view", event => { if (event.detail === "results") render(); });
    document.addEventListener("planner:backup-restored", () => render());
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
