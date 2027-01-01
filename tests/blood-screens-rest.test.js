"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("Academics draws literal course rows, term options, actions, headline and empty-term status", () => {
  const terms = ask("academics", { part: "terms", terms: [{ value: "", label: special }, { value: "L1T1", label: "L-1 T-1" }] });
  assert.equal(terms[0][1].value, "");
  assert.equal(text(terms[0]), special);

  const view = ask("academics", {
    part: "courses",
    termLabel: special,
    hasStudy: false,
    courses: [
      { code: special, name: special, lab: false, topicsTotal: 4, topicsDone: 1, studyCode: "EEE 101", askedCode: "EEE 101", pastCount: 12, sheets: false, notes: 1 },
      { code: "EEE 102", name: "Circuits Lab", lab: true, topicsTotal: 0, topicsDone: 0, studyCode: "", askedCode: "", pastCount: 0, sheets: true, notes: 0 },
      { code: "HUM 272", name: "Ethics", lab: true, topicsTotal: 0, topicsDone: 0, studyCode: "", askedCode: "", pastCount: 0, sheets: false, notes: 2 },
    ],
  });
  assert.equal(view.fact, "1 of 4 topics done.");
  assert.equal(view.status, "Topics, handbooks, past questions and lab sheets are not ready for " + special + " yet. Your notes, routine, marks and the tools all work. You can pick another term above.");

  const [theory, labSheets, labNotes] = view.rows;
  assert.equal(theory[1].class, "shelf-row");
  assert.equal(theory[1].style, "--share:0.25");
  assert.equal(text(theory[2][0]), special + special + "1 of 4 topics done");
  assert.deepEqual(theory[2][0][1].do.click, ["open", "topics", "EEE 101"]);
  assert.equal(theory[2][1][2][0][1]["aria-label"], special + ": Handbook");
  assert.equal(text(theory[2][1][2][1]), "12 past questions");
  assert.equal(text(theory[2][1][2][2]), "1 note");

  assert.equal(labSheets[1].class, "shelf-row is-lab");
  assert.equal(text(labSheets[2][0][2][2]), "Lab sheets");
  assert.deepEqual(labSheets[2][0][1].do.click, ["open", "sheets", "EEE 102"]);
  assert.equal(text(labSheets[2][1][2][0]), "Notes");

  assert.equal(text(labNotes[2][0][2][2]), "Notes only");
  assert.deepEqual(labNotes[2][0][1].do.click, ["open", "notes", "HUM 272"]);
  assert.equal(text(labNotes[2][1][2][0]), "2 notes");

  const empty = ask("academics", { part: "courses", termLabel: special, hasStudy: true, courses: [{ code: "X", name: "Y", lab: false, topicsTotal: 0, topicsDone: 0, pastCount: 0, sheets: false, notes: 0 }] });
  assert.equal(empty.fact, "1 courses this term. No topics or past questions yet.");
  assert.equal(empty.status, "");
  assert.equal(ask("academics", { part: "message", key: "opening", code: special }), "Opening the " + special + " handbook…");
});

test("Academic Drive validates folder ids and preserves literal labels", () => {
  const view = ask("academicDrive", {
    part: "folders",
    folders: [
      { id: "abc_123-XYZ", term: special },
      { id: "../bad", term: "Blocked" },
      { id: "", term: "Empty" },
      { id: "x".repeat(129), term: "Too long" },
    ],
  });
  assert.equal(view.hidden, false);
  assert.equal(view.items.length, 1);
  const link = view.items[0][2][0];
  assert.equal(link[1].href, "https://drive.google.com/drive/folders/abc_123-XYZ");
  assert.equal(link[1].rel, "noopener noreferrer");
  assert.equal(text(link), special);
  assert.deepEqual(link[1].do.click, ["open", "abc_123-XYZ"]);
  assert.equal(ask("academicDrive", { part: "folders", folders: [] }).hidden, true);
  assert.equal(ask("academicDrive", { part: "message", key: "openFailed" }), "Windows could not open Google Drive.");
});

test("Keep Data draws reminder and storage warnings with exact copy and actions", () => {
  assert.equal(ask("keepData", { part: "reminder", due: false, signedIn: false }).show, false);
  const signedOut = ask("keepData", { part: "reminder", due: true, signedIn: false });
  assert.equal(signedOut.show, true);
  assert.equal(signedOut.node[1].id, "backup-reminder");
  assert.match(text(signedOut.node[2][0]), /Sign in to sync it/);
  assert.deepEqual(signedOut.node[2][1][2].map(b => [text(b), b[1].do.click[0]]), [
    ["Sign in", "settings"], ["Export a backup", "export"], ["Not now", "later"],
  ]);

  const signedIn = ask("keepData", { part: "reminder", due: true, signedIn: true });
  assert.match(text(signedIn.node[2][0]), /Turn on sync, or export a backup\./);
  assert.equal(text(signedIn.node[2][1][2][0]), "Turn on sync");

  assert.equal(ask("keepData", { part: "warning", problem: "" }).show, false);
  const blocked = ask("keepData", { part: "warning", problem: "blocked" });
  assert.equal(blocked.node[1].role, "alert");
  assert.match(text(blocked.node[2][0]), /blocking storage/);
  assert.deepEqual(blocked.node[2][1][1].do.click, ["reload"]);
  const outdated = ask("keepData", { part: "warning", problem: "outdated" });
  assert.match(text(outdated.node[2][0]), /another tab/);
});

test("Circuit Lab gate chooses sign-in, loading, failed and unlocked states", () => {
  const locked = ask("circuitLabGate", { part: "gate", known: true, signedIn: false, loaded: false, failed: false });
  assert.equal(locked.show, true);
  assert.equal(locked.shouldLoad, false);
  assert.match(text(locked.node[2][0]), /Sign in with your BUET EEE email/);
  assert.equal(locked.node[2][1][1].hidden, false);
  assert.deepEqual(locked.node[2][1][1].do.click, ["signin"]);

  const unlocked = ask("circuitLabGate", { part: "gate", known: true, signedIn: true, loaded: true, failed: false });
  assert.equal(unlocked.show, false);
  assert.equal(unlocked.locked, false);

  const failed = ask("circuitLabGate", { part: "gate", known: true, signedIn: true, loaded: false, failed: true });
  assert.equal(failed.shouldLoad, false);
  assert.equal(text(failed.node[2][1]), "Try again");
  assert.deepEqual(failed.node[2][1][1].do.click, ["retry"]);

  const loading = ask("circuitLabGate", { part: "gate", known: true, signedIn: true, loaded: false, failed: false });
  assert.equal(loading.shouldLoad, true);
  assert.equal(loading.node[2][1][1].hidden, true);
  assert.equal(text(loading.node[2][0]), "Opening PSpice 9.2…");
  assert.equal(ask("circuitLabGate", { part: "message", key: "startTimeout" }), "PSpice 9.2 did not start.");
});

test("Study AI draws literal equation LaTeX, citations and messages", () => {
  const sources = ask("studyAI", {
    part: "sources",
    equation: true,
    content: special,
    citations: [{ page: 4, quote: special }],
  });
  assert.equal(sources[0][0], "textarea");
  assert.equal(sources[0][1].readonly, true);
  assert.equal(sources[0][1].value, special);
  assert.equal(sources[0][1]["aria-label"], "Transcribed LaTeX");
  assert.equal(text(sources[1]), "Copy LaTeX");
  assert.equal(text(sources[2]), "Source quotes");
  assert.equal(text(sources[3][2][0]), 'PDF page 4: "' + special + '"');

  const emptyCites = ask("studyAI", { part: "sources", equation: false, citations: [] });
  assert.equal(emptyCites.length, 2);
  assert.equal(text(emptyCites[0]), "Source quotes");
  assert.equal(emptyCites[1][2].length, 0);

  assert.equal(ask("studyAI", { part: "message", key: "pageLimit", pages: 12 }), "This PDF only has 12 pages.");
  assert.equal(ask("studyAI", { part: "message", key: "copied" }), "Copied");
  assert.equal(ask("studyAI", { part: "message", key: "selected" }), "Selected. Copy the text.");
});

test("Planner Plots draws literal tables, figure shells and tick labels", () => {
  const tbl = ask("plannerPlots", { part: "table", caption: special, headers: [special, "Value"], rows: [[special, "1.5"]] });
  assert.equal(tbl[1].class, "engineering-table");
  assert.equal(text(tbl[2][0][2][0]), special);
  assert.equal(tbl[2][0][2][1][2][0][2][0][1].scope, "col");
  assert.equal(text(tbl[2][0][2][1][2][0][2][0]), special);
  assert.equal(text(tbl[2][0][2][2][2][0][2][0]), special);

  const fig = ask("plannerPlots", { part: "chart", title: special });
  assert.equal(fig[1].class, "planner-plot");
  assert.equal(text(fig[2][0]), special);
  assert.equal(fig[2][1][1]["aria-label"], special);

  const labels = ask("plannerPlots", { part: "labels", xLabel: special, yLabel: special, xStep: 0.5, yStep: 1, xTicks: [0, 1e-12, 0.5], yTicks: [-0.2, 0, 1.5] });
  assert.equal(labels.xLabel, special);
  assert.deepEqual(labels.xTicks, ["0", "0", "0.5"]);
  assert.deepEqual(labels.yTicks, ["-0.2", "0", "1.5"]);
});

test("Dashboard extra, Motion, Dictation and Calendar Sync wording come from Blood", () => {
  const termBox = ask("dashboardExtra", { part: "termBox" });
  assert.equal(termBox[1]["data-box"], "term");
  assert.equal(termBox[1].hidden, true);
  assert.equal(termBox[1]["aria-labelledby"], "dashboard-term-heading");
  assert.equal(text(termBox[2][0][2][2]), "All dates");

  const handle = ask("dashboardExtra", { part: "moveHandle", heading: special });
  assert.equal(handle[1]["aria-label"], "Move " + special + ". Drag it onto another box, or use the arrow keys.");
  assert.equal(text(handle), "⠿");
  assert.equal(ask("dashboardExtra", { part: "message", key: "fileOpenFailed" }), "Could not reopen this PDF. Open it again from Study or Academics.");
  assert.deepEqual(ask("dashboardExtra", { part: "notesLabels" }), { heading: "Recent notes pages", cardTitle: "Notes", addLabel: "Notes page" });

  assert.equal(ask("plannerMotion", { part: "navPill" })[1].class, "nav-pill");
  assert.equal(ask("plannerMotion", { part: "statusActive", text: "Ready" }).active, false);
  assert.equal(ask("plannerMotion", { part: "statusActive", text: "  " }).active, false);
  assert.equal(ask("plannerMotion", { part: "statusActive", text: special }).active, true);

  assert.equal(ask("dictation", { part: "setup", desktop: true, hasRecognition: false, brave: false, edge: false, windowsEdge: false }).mode, "windows");
  assert.equal(ask("dictation", { part: "setup", desktop: false, hasRecognition: true, brave: true, edge: false, windowsEdge: false }).mode, "");
  assert.match(ask("dictation", { part: "setup", desktop: false, hasRecognition: false, brave: false, edge: true, windowsEdge: true }).note, /Windows key \+ H/);
  assert.deepEqual(ask("dictation", { part: "error", code: "network" }), { message: "Speech does not work in this browser right now. Your keyboard's own microphone may work.", hide: true });
  assert.deepEqual(ask("dictation", { part: "error", code: "other" }), { message: "Dictation stopped. Try again.", hide: false });

  assert.equal(ask("calendarSync", { key: "exportObject" }), "Planner export data must be an object.");
});

test("the scripts the account server also loads start without a page", () => {
  const context = require("node:vm").createContext({ atob, WebAssembly, TextEncoder, TextDecoder });
  context.window = context;
  for (const name of ["planner-blood", "planner-tools", "term-calendar", "planner-actions"]) {
    require("node:vm").runInContext(require("node:fs").readFileSync(require("node:path").join(__dirname, "../web/scripts", name + ".js"), "utf8"), context);
  }
  assert.ok(context.TermCalendar && context.PlannerActions);
});
