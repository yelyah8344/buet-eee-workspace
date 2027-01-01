"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["bsd-store.js", "planner-view.js", "learn-store.js", "learn.js"] });
const ask = (op, input) => JSON.parse(JSON.stringify(window.PlannerView.ask(op, input)));
const special = 'A < B & "C"';
const text = node => typeof node === "string" ? node : node[2].map(text).join("");

test("Learn draws literal sessions, forms, plan, practice bar, dock, settings and draw controls", () => {
  const learn = (part, data) => ask("learn", { part, ...data });

  const sidebar = learn("sidebar", {
    folders: [{ name: special, items: [{ id: "s1", title: special, kind: "teach", updated: "2026-12-31 10:00", current: true, busy: true }] }],
    filtered: false,
  });
  assert.equal(sidebar[0][1].open, true);
  assert.equal(text(sidebar[0][2][0]), special + " (1)");
  assert.equal(sidebar[0][2][1][2][0][2][0][1].class, "learn-session-link is-current");
  assert.deepEqual(sidebar[0][2][1][2][0][2][0][1].do.click, ["open", "s1"]);

  const newForm = learn("newForm", {
    kind: "practice", goal: special, material: special, folder: special, model: "",
    fallback: "openai:gpt-4", modelOptions: [{ value: "openai:gpt-4", label: special }], folders: [special],
  });
  assert.equal(newForm[0][2][1][2][1][1].class, "learn-seg-btn is-on");
  assert.equal(text(newForm[0][2][2][2][0]), "What do you want to practise?");
  assert.equal(newForm[0][2][2][2][1][1].value, special);
  const modelSelect = newForm[0][2][4][2][1][2][1];
  assert.equal(modelSelect[2][0][1].value, "");

  const session = learn("session", {
    session: {
      kind: "teach", phase: "teach", goalReached: false, goal: special, title: special, model: "",
      summary: special, plan: [{ id: "p1", label: special, needs: [] }], step: "p1", visited: ["p1"],
      startPointSlot: "0", problemCount: 0, hasProblem: false, problemOpen: false, solved: 0, partial: 0, unsolved: 0,
    },
    fallback: "", modelOptions: [], hasTopicTarget: true, unsaved: true, findText: special,
    planLayout: { cols: 1, rows: 1, pos: { p1: { col: 0, row: 0 } } },
    messages: [{ role: "user", index: "0", textSlot: "1", files: [{ image: false, name: special }], drawing: true }],
    busy: false, needsAI: false, error: special,
    dock: { type: "choice", promptSlot: "2", options: [{ index: "0", key: "1", picked: true, slot: "3" }], confidenceLabels: ["Low", "High"], confidence: 1 },
    hasDrawBox: true, drawHidden: true,
  });
  assert.equal(session[0][2][0][2][0], special);
  assert.equal(text(session[1]), "Teaching · Goal: " + special);
  assert.equal(session[2][1].role, "alert");
  assert.equal(session[3][2][0][1].value, special);

  const placeholder = kind => JSON.stringify(learn("session", { session: { kind }, messages: [], modelOptions: [] }));
  assert.match(placeholder("practice"), /or 'next problem'/);
  assert.match(placeholder("teach"), /push back on the plan/);

  const demo = learn("demo", {
    demo: { title: special, xlabel: special, ylabel: special, curves: [{ label: special, expr: "x" }], params: [{ name: "a", label: special, min: 0, max: 10, step: 1, value: 3 }] },
    plot: { high: "10", low: "0", left: "0", right: "1", paths: ["M0 0L1 1"] },
  });
  assert.equal(text(demo[2][0]), special);
  assert.equal(demo[2][1][1]["aria-label"], special);
  assert.equal(text(demo[2][2]), "— " + special);

  const side = learn("side", { messages: [{ role: "assistant", quote: special, slot: "0" }], quote: special, busy: true });
  assert.equal(text(side[0][2][0]), special);
  assert.equal(text(side[1]), special);
  assert.equal(text(side[2]), "Thinking…");

  const settings = learn("settings", {
    open: true, isWeb: false, settings: { main: "", cheap: "gemini:old-model", vision: "", effort: "low", shuffle: true },
    fallback: "", modelOptions: [],
    clis: [{ provider: "chatgpt", label: "ChatGPT", plan: "a ChatGPT plan", installed: true, signedIn: false }],
    keys: [{ provider: "openai", label: "OpenAI", saved: true }],
    prompts: [{ key: "base", label: special, value: special, edited: true }],
  });
  assert.match(JSON.stringify(settings), /\["option",\{"value":"gemini:old-model"\}/, "a saved model that is no longer offered still shows");
  assert.equal(settings[0][1].open, true);
  assert.match(text(settings[0]), /Almost there: press Sign in\./);

  const drawBar = learn("drawBar", { tool: "eraser", grid: true, canUndo: false, canClear: true });
  assert.equal(drawBar[2][0][1]["aria-pressed"], "false");
  assert.equal(drawBar[2][1][1]["aria-pressed"], "true");
  assert.equal(drawBar[2][2][1].disabled, true);
  assert.equal(drawBar[2][3][1].disabled, undefined);

  const md = window.LearnUI.mdHtml(special + " <script>alert(1)</script>");
  assert.equal(md, "<p>A &lt; B &amp; &quot;C&quot; &lt;script&gt;alert(1)&lt;/script&gt;</p>");
});

test("LearnKnowledge draws literal list, graph and pick bar", () => {
  const list = ask("learn", {
    part: "knowledgeList", hasProps: true,
    folders: [{ name: special, sources: [{
      id: "src1", kind: "session", ref: "session:abc", title: special, open: true,
      confusions: [special], props: [{ id: "p1", focus: true, picked: true, slot: "0", chains: [special] }],
    }] }],
  });
  assert.equal(text(list[0][2][0]), special);
  assert.match(text(list[0][2][1]), /because A < B & "C"/);
  assert.deepEqual(list[0][2][1][2][1][2][1][1].do.click, ["openLesson", "abc"]);

  const graph = ask("learn", {
    part: "knowledgeGraph", width: 640, height: 400,
    edges: [{ x1: 1, y1: 2, x2: 3, y2: 4 }],
    nodes: [{ id: "p1", x: 10, y: 20, text: special, picked: true, hue: 2 }],
  });
  assert.equal(text(graph[0][2][0][2][2]), special);
  assert.equal(graph[0][2][0][2][2][1].class, "learn-node hue-2 is-picked");

  const pick = ask("learn", { part: "knowledgePick", count: 3 });
  assert.equal(text(pick[0]), "3 picked");
  assert.equal(ask("learn", { part: "knowledgeMessage", key: "imported", count: 1, name: special }), "Imported 1 note from " + special + ".");
});

test("ProgrammingLabs and C/C++ Lab preserve literal names, empty options and diagnostics", () => {
  const prg = (part, data) => ask("programming", { part, ...data });
  const gate = prg("gate", { known: true });
  assert.match(text(gate[0]), /BUET EEE/);
  assert.equal(gate[1][1].hidden, false);

  const saved = prg("savedOptions", { names: [special] });
  assert.equal(saved[0][1].value, "");
  assert.equal(text(saved[0]), "Open saved file");
  assert.equal(saved[1][1].value, special);
  assert.equal(text(saved[1]), special);

  const examples = prg("exampleOptions", { placeholder: "Examples", labels: [special] });
  assert.equal(examples[0][1].value, "");
  assert.equal(text(examples[1]), special);

  const stds = prg("cppStandards", { lang: "cpp" });
  assert.equal(stds.filename, "main.cpp");
  assert.equal(stds.options[0][1].value, "c++17");

  const st = prg("cppState", { phase: "loading" });
  assert.equal(st.busy, true);
  assert.equal(st.stopText, "Cancel");
  assert.equal(st.hideProgress, false);

  const diags = prg("cppDiagnostics", { rows: [{ text: special, line: 4, col: 2 }, { text: special, line: 0, col: 0 }] });
  assert.equal(diags[0][0], "button");
  assert.deepEqual(diags[0][1].do.click, ["jump", "4", "2"]);
  assert.equal(diags[1][0], "div");
  assert.equal(text(diags[1]), special);

  const err = prg("cppOutput", { stream: "stderr", text: special });
  assert.equal(err[1].class, "code-lab-stderr");
  assert.equal(text(err), special);
});

test("LabSheets, Books and EngineeringPicker draw literal labels and folders", () => {
  const lbt = (part, data) => ask("labTools", { part, ...data });
  const exp = lbt("sheetExperiments", { groups: [{ label: special, sheets: [{ file: "a.pdf", title: special }] }, { label: "", sheets: [{ file: "b.pdf", title: special }] }] });
  assert.equal(exp[0][0], "optgroup");
  assert.equal(exp[0][1].label, special);
  assert.equal(text(exp[0][2][0]), special);
  assert.equal(exp[1][0], "option");
  assert.equal(lbt("sheetMessage", { key: "noSheetsPick", term: special }), "There are no lab sheets for " + special + " yet. Your readings and report still work. Pick another term to see its sheets.");

  const chapters = lbt("bookChapters", { folders: [{ label: special, books: [{ key: "k1", title: special }] }] });
  assert.equal(text(chapters[0][2][0]), special + "1 book");
  assert.deepEqual(chapters[0][2][1][2][0][2][0][1].do.click, ["open", "k1"]);
  assert.equal(lbt("bookMessage", { key: "limit" }), "Book request limit reached. Try again later.");

  const shell = lbt("engShell", { count: 12, chosen: special, expanded: true });
  assert.equal(text(shell[0][2][0]), special);
  assert.equal(shell[0][2][1][1]["aria-expanded"], "true");
  assert.equal(shell[0][2][2][1].placeholder, "Search 12 tools…");

  const list = lbt("engList", { selected: "t1", groups: [{ label: special, open: true, tools: [{ value: "t1", label: special, parts: [special] }] }] });
  assert.equal(list[0][2][1][2][0][1]["aria-pressed"], "true");
  assert.equal(text(list[0][2][1][2][0][2][1]), special);
  assert.equal(text(lbt("engList", { groups: [] })[0]), "No matching tools.");
});

test("AI connector, updater and Google Calendar import keep literal messages and actions", () => {
  const con = (part, data) => ask("connector", { part, ...data });
  const box = con("aiBox", {
    asking: [{ id: "d1", app: special, receipt: special }],
    news: [{ id: "n1", app: special, receipt: special, error: "", undoable: true }],
    problem: special,
  });
  assert.equal(text(box[0][2][0]), special + " wants to delete " + special + ".");
  assert.deepEqual(box[0][2][1][1].do.click, ["confirm", "d1"]);
  assert.equal(text(box[1][2][0]), special + ": " + special);
  assert.equal(text(box[2][2][0]), special);

  const hist = con("aiHistory", { entries: [{ id: "h1", app: special, receipt: special, error: "", kept: true, undone: false, undoable: true }] });
  assert.equal(text(hist[0][2][0]), special + ": kept " + special);
  assert.deepEqual(hist[0][2][1][1].do.click, ["undo", "h1"]);

  assert.equal(text(con("aiApps", { apps: [] })[0]), "None yet.");
  assert.equal(con("updateMessage", { key: "heading", version: special }), "Update to version " + special);
  assert.equal(con("updateMessage", { key: "updateFailed", error: special }), "Update failed: " + special + ". Check your connection and try again.");
  assert.equal(con("gcalMessage", { key: "summary", added: 2, existing: 1, failed: 3, stopped: special }),
    "Added 2. Already in Google Calendar: 1. Could not add 3. " + special + ". Try again to finish.");
});

test("Handbook reader and files draw literal titles, controls and messages", () => {
  const hbr = (part, data) => ask("handbook", { part, ...data });
  const bar = hbr("bar", { title: special, fileName: special, pages: 12, page: 3, zoom: 125, blobUrl: "blob:x" });
  assert.equal(text(bar[0]), special);
  assert.equal(bar[3][1].max, "12");
  assert.equal(bar[3][1].value, "3");
  assert.equal(text(bar[4]), "/ 12");
  assert.equal(text(bar[7]), "125%");
  assert.equal(bar[10][0], "a");
  assert.equal(bar[10][1].download, special);

  const notes = hbr("notesState", { page: 5, bookmark: true, items: [{ page: 5, bookmark: true }] });
  assert.equal(notes.heading, "Note for page 5");
  assert.equal(notes.bookmarkLabel, "Remove bookmark");
  assert.equal(notes.pressed, "true");
  assert.equal(text(notes.links[0]), "Page 5 · bookmark");
  assert.equal(hbr("message", { key: "saved", page: 5 }), "Saved on page 5.");
  assert.equal(hbr("fileMessage", { key: "missing" }), "This PDF is no longer in the library.");
});
