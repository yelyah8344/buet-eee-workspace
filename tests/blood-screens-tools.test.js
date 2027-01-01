"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("Engineering draws figures, K-maps, matrix grids, steps, results, topics, fields, resistor bands and parts literally", () => {
  const screen = (part, data) => ask("engineering", { part, ...data });

  const fig = screen("figure", { title: special, ariaLabel: special, kind: "timing" });
  assert.equal(fig[0], "figure");
  assert.equal(fig[1].class, "planner-plot");
  assert.equal(text(fig[2][0]), special);
  assert.equal(fig[2][1][1].class, "digital-timing-canvas");
  assert.equal(fig[2][1][1]["aria-label"], special);

  const kmap = screen("kmap", {
    rowLabel: special,
    colLabel: "BC",
    rowHeaders: ["0", "1"],
    colHeaders: ["00", "01", "11", "10"],
    cells: [
      [{ value: "1", index: 0 }, { value: "0", index: 1 }, { value: "X", index: 3 }, { value: "1", index: 2 }],
      [{ value: "0", index: 4 }, { value: "1", index: 5 }, { value: "1", index: 7 }, { value: "0", index: 6 }]
    ]
  });
  assert.equal(kmap[1].class, "engineering-table digital-kmap");
  assert.equal(text(kmap[2][0][2][0]), "Karnaugh map (" + special + " \\ BC)");
  assert.equal(text(kmap[2][0][2][1][2][0][2][0]), special + " \\ BC");

  const grid = screen("matrixGrid", {
    name: special,
    rows: 2,
    cols: 2,
    maxRows: 6,
    maxCols: 6,
    cells: [[special, "2"], ["3", "4"]],
    lockRows: false,
    lockCols: false,
    lockSquare: true
  });
  assert.equal(text(grid.head[0]), special);
  assert.equal(grid.cells[0][1]["aria-label"], special + " row 1, column 1");
  assert.equal(grid.cells[0][1].value, special);

  const steps = screen("steps", {
    index: 0,
    steps: [{ text: special, rows: [["1", "2"]], changed: [0], width: 1 }]
  });
  assert.equal(text(steps.view[0]), "Step-by-step solution (1)");
  assert.equal(text(steps.view[1]), "Previous1 / 1Next");
  assert.equal(text(steps.view[2]), special);

  const matRes = screen("matrixResult", {
    operation: "system",
    out: { kind: "system", solution: "unique", value: [special, "2"], width: 2, rows: [["1", "0", special]] }
  });
  assert.equal(text(matRes.view[0]), "x = (" + special + ", 2)ᵀ");
  assert.equal(text(matRes.view[1]), "Unique solution");

  const topics = screen("mathTopics", {
    topics: [{ id: "t1", course: special, title: special }]
  });
  assert.equal(topics[0][0], "optgroup");
  assert.equal(topics[0][1].label, special);
  assert.equal(topics[0][2][0][1].value, "t1");
  assert.equal(text(topics[0][2][0]), special);

  const guided = screen("mathGuided", {
    active: true,
    hint: special,
    fields: [{ name: special, value: special }]
  });
  assert.equal(guided.disableAsk, true);
  assert.equal(guided.hideGuided, false);
  assert.equal(text(guided.view[0]), special);
  assert.equal(guided.view[1][2][0][2][1][1].value, special);

  const mform = screen("matrixForm", { operation: "multiply", aRows: 2, aCols: 3, bCols: 4 });
  assert.equal(mform.needsB, true);
  assert.equal(mform.needsVec, false);
  assert.equal(mform.bFit.rows, 3);
  assert.equal(mform.bFit.cols, 4);

  const complex = screen("panelFields", {
    panel: "complex",
    unit: "deg",
    operation: "convert",
    fields: [{ label: special, form: "polar" }]
  });
  assert.equal(complex.alone, true);
  assert.equal(complex.fields[0].firstLabel, special + ", size");
  assert.equal(complex.fields[0].join, "∠");
  assert.equal(complex.fields[0].unitText, "°");

  const opts = screen("unitOptions", {
    units: [{ id: "", name: special }, { id: "v", name: "Volt" }],
    selected: 0
  });
  assert.equal(opts[0][1].value, "");
  assert.equal(opts[0][1].selected, true);
  assert.equal(text(opts[0]), special);

  const bands = screen("resistorBands", {
    bands: [{ role: "Band 1", colour: special, hex: "#a52a2a", meaning: special }]
  });
  assert.equal(text(bands[2][0][2][2][2][0][2][1]), special);
  assert.equal(text(bands[2][0][2][2][2][0][2][2]), special);

  const parts = screen("parts", {
    tool: "resistor",
    rawParts: "a:" + special + ";b:Second",
    wanted: "b",
    last: "",
    panelIds: ["a", "b", "c"]
  });
  assert.equal(parts.current, "b");
  assert.equal(parts.hideRow, false);
  assert.equal(text(parts.buttons[0]), special);
  assert.equal(parts.buttons[1][1]["aria-pressed"], "true");
  assert.deepEqual(parts.buttons[0][1].do.click, ["part", "a"]);
  assert.deepEqual(parts.hidden, [true, false, true]);

  const copyBtn = screen("copy", { caption: special, state: "idle" });
  assert.equal(copyBtn[1]["aria-label"], "Copy " + special + " as TSV");
  assert.equal(text(copyBtn), "Copy");

  const slider = screen("slider", { label: special, min: "0", max: "10", step: "0.5" });
  assert.equal(slider[1]["aria-label"], special + " slider");
  assert.equal(slider[1].min, "0");
});

test("Numeric Lab draws menus, tabs, files, workspace, history, toolstrip, toggles, layout and state literally", () => {
  const screen = (part, data) => ask("numlab", { part, ...data });

  const icon = screen("icon", { name: "plot" });
  assert.equal(icon[0], "svg");
  assert.equal(icon[1].class, "nl-icon");
  assert.equal(icon[2].length, 2);

  const menu = screen("menu", {
    items: [
      { label: special, isTitle: true },
      { label: "Run " + special, index: 1, isTitle: false, hasCheck: true, checked: true }
    ]
  });
  assert.equal(menu[1].role, "menu");
  assert.equal(text(menu[2][0]), special);
  assert.equal(menu[2][1][1].role, "menuitemcheckbox");
  assert.equal(menu[2][1][1]["aria-checked"], "true");
  assert.deepEqual(menu[2][1][1].do.click, ["pick", "1"]);

  const docTabs = screen("docTabs", {
    docs: [{ label: special, dirty: true, active: true }],
    activeTitle: special
  });
  assert.equal(text(docTabs.tabs[0][2][0]), special + "*");
  assert.equal(docTabs.tabs[0][2][0][1]["aria-selected"], "true");
  assert.equal(docTabs.tabs[0][2][1][1]["aria-label"], "Close " + special + "*");
  assert.equal(docTabs.tabs[1][1]["aria-label"], "New script");
  assert.equal(docTabs.editorTitle, "Editor - " + special);
  assert.equal(docTabs.pathFile, "› " + special);

  const figTabs = screen("figureTabs", { figures: [{ id: 2, active: true }] });
  assert.equal(text(figTabs[0][2][0]), "Figure 2");
  assert.deepEqual(figTabs[0][2][1][1].do.click, ["close", "2"]);

  const varTabs = screen("varTabs", { vars: [{ name: special, active: false }] });
  assert.equal(text(varTabs[0][2][0]), special);
  assert.deepEqual(varTabs[0][2][0][1].do.click, ["select", special]);

  const emptyFiles = screen("files", { files: [], query: special });
  assert.equal(text(emptyFiles[0]), "No matching files");
  const files = screen("files", { files: [{ name: special, displayName: special + ".m", selected: true }], query: "" });
  assert.equal(files[0][1]["aria-pressed"], "true");
  assert.equal(files[0][1]["data-nl-file"], special);
  assert.equal(text(files[0]), special + ".m");

  const ws = screen("workspace", {
    vars: [{ name: special, preview: special, size: "2x2", className: "double", selected: true }],
    selected: [special]
  });
  assert.equal(ws.selectionText, special);
  assert.equal(text(ws.rows[0][2][0]), special);
  assert.equal(text(ws.rows[0][2][1]), special);

  const hist = screen("history", { items: [special] });
  assert.equal(text(hist[0]), special);

  const strips = screen("strips", {
    strips: [{
      name: "Plots",
      sections: [
        { label: "Selection", columns: [] },
        { label: "Plots", columns: [[{ name: "plot:plot", label: special, icon: "plot", opensMenu: false, keys: "" }]] },
        { label: "Options", columns: [] }
      ]
    }]
  });
  assert.equal(text(strips.tabs[0]), "Plots");
  assert.equal(strips.pages[0][2][1][2][0][1].class, "nl-section-body nl-gallery");
  assert.equal(text(strips.pages[0][2][1][2][0][2][0][2][0][2][1]), special);

  const layout = screen("layout", {
    docs: 0, plots: 0, openVars: 0,
    panes: { files: false, workspace: false, history: false, command: true },
    editorTabSelected: true
  });
  assert.equal(layout.hideDocuments, true);
  assert.equal(layout.switchToHome, true);
  assert.equal(layout.hideLeft, true);
  assert.equal(layout.commandOnly, true);

  const refresh = screen("refresh", { phase: "running", selectedCount: 0, names: ["stop", "run", "plot:plot"] });
  assert.deepEqual(refresh.disabled, [false, true, true]);

  const st = screen("state", { phase: "loading", text: special });
  assert.equal(st.statusText, special);
  assert.equal(st.hideProgress, false);
  assert.equal(st.busyClass, false);

  assert.equal(screen("position", { hasDoc: true, line: 4, col: 9 }), "Script   Ln 4  Col 9");
  assert.equal(screen("message", { key: "saved", name: special }), "Saved " + special);
});

test("Lab LaTeX Editor draws error logs, panes, status, empty messages and stages literally", () => {
  const screen = (part, data) => ask("labLatex", { part, ...data });

  const pane = screen("pane", { pane: "pdf" });
  assert.equal(pane.pane, "pdf");
  assert.equal(pane.codeSelected, "false");
  assert.equal(pane.pdfSelected, "true");

  assert.equal(
    screen("status", { message: special, unsupported: ["অ", "<"] }),
    special + " These characters cannot be printed and show as ?: অ <"
  );

  const toggle = screen("logsToggle", { open: true });
  assert.equal(toggle.hideLogs, false);
  assert.equal(toggle.hidePdf, true);
  assert.equal(toggle.ariaPressed, "true");

  assert.equal(screen("compiling", { active: true }).label, "Stop");
  assert.equal(screen("compiling", { active: false }).label, "Recompile");

  const logsWithErr = screen("logs", {
    errors: [{ line: 12, message: special }, { line: 0, message: "General " + special }],
    hasLog: true
  });
  assert.equal(logsWithErr.buttonText, "Logs (2)");
  assert.equal(logsWithErr.isError, true);
  assert.equal(text(logsWithErr.view[0]), "Line 12: " + special);
  assert.deepEqual(logsWithErr.view[0][1].do.click, ["goto", "12"]);
  assert.equal(text(logsWithErr.view[1]), "General " + special);
  assert.deepEqual(logsWithErr.view[1][1].do.click, ["goto", "1"]);

  const logsOk = screen("logs", { errors: [], hasLog: true });
  assert.equal(logsOk.buttonText, "Logs");
  assert.equal(logsOk.isError, false);
  assert.equal(text(logsOk.view[0]), "No errors reported.");

  const logsEmpty = screen("logs", { errors: [], hasLog: false });
  assert.equal(text(logsEmpty.view[0]), "No log yet.");

  assert.equal(screen("stage", { stage: "download", mb: 38 }), "Getting the LaTeX files, first time only: 38 MB");
  assert.equal(screen("stage", { stage: "compile", mb: 0 }), "Compiling...");
  assert.equal(screen("done", { errorCount: 1, secs: "0.4" }), "1 error. Open Logs to see it.");
  assert.equal(screen("done", { errorCount: 0, secs: "1.2" }), "Done in 1.2 s.");
  assert.equal(screen("empty", { kind: "open", desktop: true }).emptyText, "Press Recompile to see your PDF.");
  assert.equal(screen("empty", { kind: "changed" }).statusText, "Recompile to update the PDF.");
  assert.equal(screen("message", { key: "zoom", percent: 125 }), "125%");
});



test("a drawing made on its own is a real drawing, not an unknown page tag", () => {
  const made = [];
  const node = (space, tag) => (made.push([space, tag]), { localName: tag, namespaceURI: space, childNodes: [], setAttribute() {}, append(kid) { this.childNodes.push(kid); } });
  const page = { window: {}, document: { createElement: tag => node("html", tag), createElementNS: (space, tag) => node(space, tag) } };
  require("node:vm").runInNewContext(require("node:fs").readFileSync(require("node:path").join(__dirname, "../web/scripts/planner-view.js"), "utf8"), page);
  page.window.PlannerView.create(["svg", { viewBox: "0 0 16 16" }, [["path", { d: "M0 0" }, []]]]);
  assert.deepEqual(made.map(([space, tag]) => [space.endsWith("/svg"), tag]), [[true, "svg"], [true, "path"]]);
});
