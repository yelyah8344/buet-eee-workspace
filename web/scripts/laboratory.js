/* One experiment: a two-column readings table, its graph and result, and a report to print. */
(function () {
  "use strict";
  const KEY = "bsd_laboratory_v1";
  const MAX_FILE = 100000;
  // The rules are in Blood (blood/lab_report.blood) and the screen in blood/laboratory_screen.blood.
  const tool = (op, input) => window.PlannerBlood.ask("lab_tool", op, input);
  const { writing: WRITING, cover: COVER, rows: MAX_ROWS, latex: MAX_LATEX } = tool("limits");
  const { ask, draw, create } = window.PlannerView;
  const page = (part, data) => ask("laboratory", { part, ...data });
  const msg = key => page("message", { key });
  const EXAMPLE = { names: ["Current (A)", "Voltage (V)"], expected: "5",
    rows: [["0.1", "0.49"], ["0.2", "1.04"], ["0.3", "1.48"], ["0.4", "2.02"], ["0.5", "2.51"]] };
  const $ = id => document.getElementById(id);

  const number = (text, label) => tool("number", { text, label });
  const splitTable = text => tool("split", { text });
  const readRows = rows => tool("read", { rows });
  const analyze = points => tool("analyze", { points });
  const explain = (points, repeated, names, expected) => tool("explain", { points, repeated, names, expected });
  const splitExperiment = text => tool("experiment", { text: typeof text === "string" ? text : "" });
  const formatCoverDate = text => tool("date", { text: typeof text === "string" ? text : "" });
  const clean = raw => tool("clean", { raw });
  const blank = () => clean(null);

  let state = blank();
  let render = () => {};
  let pending = 0;
  function load() {
    try { state = clean(JSON.parse(window.BSDStore.getItem(KEY) || "null")); } catch { state = blank(); }
  }
  function save() {
    window.BSDStore.setItem(KEY, JSON.stringify(state)); // if this throws, the work stays pending
    clearTimeout(pending);
    pending = 0;
  }

  function init() {
    if (!$("view-laboratory")) return;
    const { chart, draw: drawPlot } = window.PlannerPlots;
    const form = $("lab-analysis"), body = $("lab-rows"), file = $("lab-file"), expected = $("lab-expected");
    const result = $("lab-result"), status = $("lab-status"), report = $("lab-report"), paper = $("lab-paper");
    const coverForm = $("lab-cover-form");
    const names = [$("lab-name-x"), $("lab-name-y")];
    const auto = { courseNo: null, courseTitle: null, experimentNo: null, experimentName: null, level: null, term: null };
    let example = false, current = null, analysis = 0;

    const saveNow = () => {
      try { save(); return true; } catch { status.textContent = msg("saveFailed"); return false; }
    };
    const saveSoon = () => { clearTimeout(pending); pending = setTimeout(saveNow, 500); };
    const cells = () => [...body.rows].map(row => [...row.querySelectorAll("input")].map(input => input.value));
    const hasRows = () => state.rows.some(row => row.some(cell => cell.trim()));

    function renderRows(data) {
      draw(body, page("rows", { rows: data.rows }), () => {});
      names.forEach((input, i) => { input.value = data.names[i]; });
      expected.value = data.expected;
    }

    function update() {
      clearTimeout(analysis);
      const data = example ? EXAMPLE : state;
      const any = example || hasRows();
      current = null;
      result.replaceChildren();
      try {
        const { points, typed, repeated, skipped } = readRows(data.rows);
        if (points.length < 2) {
          const view = page("result", { any, example, ready: false, names: data.names, repeated });
          $("lab-example").hidden = view.hideExample;
          $("lab-clear").hidden = view.hideClear;
          status.textContent = view.status;
          return;
        }
        const goal = data.expected.trim() ? number(data.expected, "Expected result") : null;
        const labels = page("labels", { names: data.names, repeated });
        const found = explain(points, repeated, labels, goal);
        const view = page("result", { any, example, ready: true, names: data.names, repeated, skipped, headline: found.headline, lines: found.lines });
        $("lab-example").hidden = view.hideExample;
        $("lab-clear").hidden = view.hideClear;
        const sorted = [...points].sort(([a], [b]) => a - b);
        const graph = chart(view.chartTitle, sorted, {
          xLabel: view.labels[0], yLabel: view.labels[1], scatter: true, fit: found.fit, ratio: 3 }); // sharp enough to print
        result.append(create(view.headline), graph, create(view.list));
        drawPlot(graph.querySelector("canvas"));
        status.textContent = view.status;
        if (!example) current = { ...found, labels: view.labels, typed, canvas: graph.querySelector("canvas"), title: graph.textContent };
      } catch (error) {
        const view = page("result", { any, example, ready: false });
        $("lab-example").hidden = view.hideExample;
        $("lab-clear").hidden = view.hideClear;
        status.textContent = error.message;
      }
    }

    function changed() {
      example = false;
      state.names = names.map(input => input.value);
      state.expected = expected.value;
      state.rows = cells();
      while (state.rows.length && !state.rows.at(-1).some(cell => cell.trim())) state.rows.pop();
      saveSoon();
      clearTimeout(analysis);
      analysis = setTimeout(update, 400);
    }

    function fill(table, from = 0, column = 0) {
      const rows = cells();
      const twoColumns = table.rows.some(row => row.length > 1);
      table.rows.forEach((row, i) => {
        const target = rows[from + i] ||= ["", ""];
        if (twoColumns) row.forEach((cell, j) => { target[j] = cell; });
        else target[column] = row[0];
      });
      if (rows.length > MAX_ROWS) throw new Error(msg("tooManyRows"));
      const heads = names.map(input => input.value);
      table.names?.forEach((name, i) => { if (name) heads[twoColumns ? i : column] = name; });
      renderRows({ rows, names: heads, expected: expected.value });
      changed();
      update();
    }

    form.addEventListener("submit", event => event.preventDefault());
    form.addEventListener("input", event => {
      if (event.target === file) return;
      if (body.contains(event.target) && event.target.closest("tr") === body.rows[body.rows.length - 1] && body.rows.length < MAX_ROWS) {
        draw(body, page("rows", { rows: cells() }), () => {});
      }
      changed();
    });
    body.addEventListener("paste", event => {
      const text = event.clipboardData?.getData("text/plain") || "";
      if (!/[\t\n]/.test(text.trim())) return;
      event.preventDefault();
      const cell = event.target.closest("td");
      try { fill(splitTable(text), cell.parentNode.sectionRowIndex, cell.cellIndex - 1); }
      catch (error) { status.textContent = error.message; }
    });
    body.addEventListener("keydown", event => {
      const step = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[event.key];
      const cell = event.target.closest("td");
      if (!step || !cell || event.isComposing) return;
      event.preventDefault();
      body.rows[cell.parentNode.sectionRowIndex + step]?.cells[cell.cellIndex].firstChild.focus();
    });
    $("lab-open").addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const selected = file.files[0];
      file.value = "";
      if (!selected) return;
      try {
        if (selected.size > MAX_FILE) throw new Error(msg("fileTooBig"));
        const table = splitTable(await selected.text());
        if (hasRows() && !confirm(msg("replaceConfirm"))) return;
        renderRows(blank());
        fill(table);
      } catch (error) { status.textContent = error.message; }
    });
    $("lab-example").addEventListener("click", () => { example = true; renderRows(EXAMPLE); update(); });
    $("lab-clear").addEventListener("click", () => {
      if (!example && !confirm(msg("clearConfirm"))) return;
      if (example) { example = false; renderRows(state); update(); return; }
      renderRows(blank());
      changed();
      update();
    });

    const activeSemester = () => {
      const cat = window.BUET_CATALOG;
      const id = cat?.active?.();
      return id ? cat.SEMESTERS?.[id] || null : null;
    };
    const semesterLevelTerm = () => {
      const match = /^L-(\d+)\s+T-(\d+)$/.exec(activeSemester()?.label || "");
      return match ? { level: match[1], term: match[2] } : { level: "", term: "" };
    };
    const labCourses = () => (activeSemester()?.courses || []).filter(course => course && course.theory === false);
    const findCourseTitle = code => window.PlannerBlood.ask("pages_tool", "courseName", { code: String(code ?? ""), terms: window.BUET_CATALOG?.SEMESTERS || {} });
    function refreshCourseList() {
      const list = $("lab-cover-courses");
      if (!list) return;
      draw(list, page("courses", { courses: labCourses().map(({ code, name }) => ({ code, name })) }), () => {});
    }
    // Fills an empty box, or one still holding what was filled in before. Typed text stays.
    function setAuto(key, value) {
      const next = value.slice(0, COVER[key]), was = state.cover[key];
      if (was === next) { auto[key] = next || null; return; } // also recognises filled boxes after a restart
      if (was.trim() && was !== auto[key]) return;
      state.cover[key] = next;
      auto[key] = next || null;
      coverForm.elements[key].value = next;
      if (was.trim()) saveSoon(); // else opening the page alone would write to the planner
    }
    function fillCourse(code) {
      setAuto("courseNo", code);
      if (state.cover.courseNo !== code) return false; // the cover is for another course
      setAuto("courseTitle", findCourseTitle(code));
      return true;
    }
    function applySheet(picked) {
      if (!picked || !fillCourse(picked.course)) return;
      const { no, name } = splitExperiment(picked.title), before = state.cover.experimentNo;
      setAuto("experimentNo", no);
      if (state.cover.experimentNo !== no) return;
      // A typed name belongs to the experiment it was typed for.
      if (before && before !== no) auto.experimentName = state.cover.experimentName;
      if (name || before !== no) setAuto("experimentName", name);
    }
    function autoFill() {
      refreshCourseList();
      const { level, term } = semesterLevelTerm();
      setAuto("level", level);
      setAuto("term", term);
      const picked = window.LabSheets?.current?.(), labs = labCourses();
      if (picked) applySheet(picked);
      else if (labs.length === 1) fillCourse(labs[0].code);
    }
    // An image, not <use>: that one loads late and leaves the first print without a logo.
    const logo = Object.assign(document.createElement("img"), {
      src: "assets/buet-eee-logo.svg", className: "lab-cover-logo", alt: "BUET Department of Electrical and Electronic Engineering" });
    function buildCover() {
      const sheet = create(page("cover", { cover: state.cover }));
      sheet.querySelector("img")?.replaceWith(logo);
      return sheet;
    }
    async function printPaper(...nodes) {
      paper.replaceChildren(...nodes);
      if (paper.contains(logo)) await logo.decode().catch(() => {}); // without the logo, still print the rest
      document.body.classList.add("lab-print");
      window.addEventListener("afterprint", () => document.body.classList.remove("lab-print"), { once: true });
      window.print();
    }

    const onCoverEdit = event => {
      const target = event.target;
      if (target.name === "first") state.cover.first = target.checked;
      else if (Object.hasOwn(COVER, target.name)) {
        state.cover[target.name] = target.value.slice(0, COVER[target.name]);
        if (target.name === "courseNo") {
          const title = findCourseTitle(target.value);
          if (title) {
            state.cover.courseTitle = title.slice(0, COVER.courseTitle);
            auto.courseTitle = state.cover.courseTitle;
            coverForm.elements.courseTitle.value = state.cover.courseTitle;
          }
        }
      } else return;
      saveSoon();
    };
    coverForm.addEventListener("input", onCoverEdit);
    coverForm.addEventListener("submit", event => {
      event.preventDefault();
      printPaper(buildCover());
    });

    report.addEventListener("input", event => { state.report[event.target.name] = event.target.value; saveSoon(); });
    report.addEventListener("submit", event => {
      event.preventDefault();
      update(); // the newest readings, not those of 400 ms ago
      const nodes = page("paper", {
        report: state.report,
        cover: state.cover,
        hasReadings: !!current,
        typed: current?.typed || [],
        labels: current?.labels || [],
        results: current?.rows || [],
        caption: current?.title || "",
      }).map(create);
      for (const node of nodes) {
        const img = node.querySelector?.("img.lab-cover-logo");
        if (img) img.replaceWith(logo);
        const copy = node.localName === "figure" ? node.querySelector("canvas") : null;
        if (copy && current) {
          copy.width = current.canvas.width;
          copy.height = current.canvas.height;
          if (copy.width && copy.height) copy.getContext("2d").drawImage(current.canvas, 0, 0);
        }
      }
      printPaper(...nodes);
    });

    const png = async canvas => {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      return blob && new Uint8Array(await blob.arrayBuffer());
    };
    // pdfLaTeX cannot read SVG, so the logo goes in as a picture.
    async function latexImages() {
      const images = {}, copy = document.createElement("canvas");
      await logo.decode().catch(() => {});
      if (logo.naturalWidth) {
        copy.width = 1600;
        copy.height = Math.round(1600 * logo.naturalHeight / logo.naturalWidth);
        copy.getContext("2d").drawImage(logo, 0, 0, copy.width, copy.height);
        images["logo.png"] = await png(copy);
      }
      if (current?.canvas.width && current.canvas.height) images["graph.png"] = await png(current.canvas);
      return Object.fromEntries(Object.entries(images).filter(([, data]) => data));
    }
    const buildLatex = () => window.LabLatex.build({
      report: state.report,
      cover: state.cover.first ? { ...state.cover, performed: formatCoverDate(state.cover.performed), submitted: formatCoverDate(state.cover.submitted) } : null,
      readings: current && { labels: current.labels, typed: current.typed, results: current.rows, caption: current.title },
      graph: !!current?.canvas.width, logo: state.cover.first,
    });
    $("lab-latex-open").addEventListener("click", () => {
      update();
      const { source: fresh, unsupported } = buildLatex();
      window.LabLatexEditor.open({ source: state.latex || fresh, unsupported: state.latex ? [] : unsupported, build: buildLatex, images: latexImages, maxLength: MAX_LATEX,
        onChange(source) { state.latex = source === fresh ? "" : source; saveSoon(); } });
    });

    // Typing is saved by itself; these catch the last half second.
    const flush = () => !pending || saveNow();
    window.addEventListener("pagehide", flush);
    for (const type of ["planner:unsaved-work", "planner:save-work"]) {
      document.addEventListener(type, event => { if (!flush()) event.detail.unsaved.push(msg("unsavedLabel")); });
    }
    document.addEventListener("planner:view", event => {
      if (event.detail !== "laboratory") return;
      autoFill();
      update();
    });
    document.addEventListener("lab-sheets:pick", event => applySheet(event.detail));
    $("semester-select")?.addEventListener("change", () => {
      refreshCourseList();
      const { level, term } = semesterLevelTerm();
      setAuto("level", level);
      setAuto("term", term);
    });

    render = () => {
      example = false;
      renderRows(state);
      const open = page("open", { report: state.report, cover: state.cover });
      for (const name of Object.keys(WRITING)) report.elements[name].value = state.report[name];
      $("lab-write").open = open.openWrite;
      for (const key of Object.keys(auto)) auto[key] = null;
      for (const name of Object.keys(COVER)) coverForm.elements[name].value = state.cover[name];
      coverForm.elements.first.checked = state.cover.first;
      $("lab-cover").open = open.openCover;
      update();
    };
    load();
    render();
    autoFill();
  }

  window.Laboratory = Object.freeze({
    splitTable, readRows, analyze, explain, splitExperiment, formatCoverDate,
    getBackup: () => structuredClone(state),
    restoreBackup(raw) {
      const before = state;
      state = clean(raw);
      try { save(); } catch (error) { state = before; throw error; } // or a later flush would store the failed restore
      render();
    },
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
