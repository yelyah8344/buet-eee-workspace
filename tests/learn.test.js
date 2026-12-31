// Study › Sessions, Knowledge and saved flashcards (learn-store.js), plus a boot check of the UI scripts.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const SCRIPTS = ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js", "study-catalog.js", "study.js", "learn-store.js", "learn.js", "learn-knowledge.js"];
const start = storage => boot({ scripts: SCRIPTS, storage }).window;
const plain = v => JSON.parse(JSON.stringify(v));

test("UI scripts boot and expose their APIs", () => {
  const w = start();
  for (const name of ["LearnStore", "LearnUI", "Learn", "LearnKnowledge"]) assert.ok(w[name], name);
  assert.equal(typeof w.Learn.startForSection, "function");
});

test("teach replies are cleaned: bad choice questions degrade, plans stay acyclic", () => {
  const L = start().LearnStore;
  const r = L.cleanTeach({ message: "Hi", question: { type: "choice", prompt: "Pick", options: ["a", "b"], correct: 5, answer: "", explanation: "" },
    plan: [{ id: "s1", label: "One", needs: ["s2"] }, { id: "s2", label: "Two", needs: ["s1", "s9"] }, { id: "s2", label: "dup", needs: [] }], step: "s2", probe_done: false, start_point: "", goal_reached: false });
  assert.equal(r.question.type, "open");
  assert.deepEqual(plain(r.plan), [{ id: "s1", label: "One", needs: [] }, { id: "s2", label: "Two", needs: ["s1"] }]);
  assert.equal(L.cleanTeach({ message: "", question: { type: "none" } }), null);
  assert.equal(L.parseJson("```json\n{\"a\":1}\n```").a, 1);
});

test("a teach session moves from measuring to teaching and records the plan position", () => {
  const w = start();
  const L = w.LearnStore;
  const s = L.createSession({ kind: "teach", title: "Phasors", goal: "Understand phasors" });
  assert.equal(s.phase, "probe");
  s.messages.push({ role: "user", text: "Start", auto: true });
  L.applyReply(s, L.cleanTeach({ message: "", question: { type: "choice", prompt: "Q", options: ["x", "y"], correct: 1 }, plan: [], step: "", probe_done: false, start_point: "" }));
  const q = L.lastQuestion(s);
  assert.equal(q.correct, 1);
  const answer = { type: "choice", choice: 0, correct: false, confidence: 1, thinking: "not sure", response: "" };
  const text = L.answerText(q, answer);
  assert.match(text, /My answer: A\) x \(incorrect; the correct option was B\)/);
  assert.match(text, /Confidence: Unsure/);
  s.messages.push({ role: "user", text, answer });
  L.applyReply(s, L.cleanTeach({ message: "OK", question: { type: "none" }, plan: [], step: "", probe_done: true, start_point: "Knows sinusoids" }));
  assert.equal(s.phase, "teach");
  assert.equal(s.startPoint, "Knows sinusoids");
  L.applyReply(s, L.cleanTeach({ message: "Step 1", question: { type: "recall", prompt: "Define", answer: "A rotating vector" }, plan: [{ id: "s1", label: "A" }, { id: "s2", label: "B", needs: ["s1"] }], step: "s1" }));
  assert.equal(s.step, "s1");
  assert.deepEqual(plain(s.visited), ["s1"]);
  const saved = L.putSession(s);
  assert.equal(saved.messages.length, 5);
  assert.match(L.systemFor(saved), /Current plan: s1 A; s2 B \(needs s1\)/);
  const msgs = L.modelMessages(saved);
  assert.equal(msgs[0].role, "user");
  assert.equal(msgs[msgs.length - 1].role, "assistant");
  const md = L.exportMarkdown(saved);
  assert.match(md, /\*\*You chose:\*\* A\) x \(incorrect\)/);
  assert.match(md, /\*Thinking:\* not sure/);
  assert.match(md, /Reference answer:\* A rotating vector/);
  // persisted and reloaded
  const again = start({ bsd_learn_sessions_v1: w.localStorage.getItem("bsd_learn_sessions_v1") }).LearnStore;
  assert.equal(again.listSessions()[0].plan.length, 2);
});

test("practice keeps one open problem and reveals the solution only on conclude", () => {
  const L = start().LearnStore;
  const s = L.createSession({ kind: "practice", title: "RC", goal: "RC circuits" });
  L.applyReply(s, L.cleanPractice({ message: "", problem: { statement: "Find tau", solution: "RC = 2 ms" }, hint: "", conclude: { done: false } }));
  assert.ok(s.problem.open);
  L.applyReply(s, L.cleanPractice({ message: "", problem: { statement: "Another", solution: "x" }, hint: "Think RC", conclude: { done: false } }));
  assert.equal(s.problem.statement, "Find tau");
  assert.equal(s.messages[1].data.problem, null);
  assert.doesNotMatch(L.transcriptText(s, 0, undefined, { hideOpen: true }), /2 ms/);
  L.applyReply(s, L.cleanPractice({ message: "", problem: { statement: "", solution: "" }, hint: "", conclude: { done: true, outcome: "solved", feedback: "Good" } }));
  assert.equal(s.problem.open, false);
  assert.equal(s.messages[2].data.revealed, "RC = 2 ms");
  assert.deepEqual(plain(s.results), ["solved"]);
  assert.equal(L.putSession(s).messages[2].data.revealed, "RC = 2 ms");
});

test("long sessions compact at a learner message", () => {
  const L = start().LearnStore;
  const s = L.createSession({ kind: "teach", title: "Long" });
  for (let i = 0; i < 40; i++) s.messages.push(i % 2 ? { role: "assistant", data: { message: "m" + i } } : { role: "user", text: "u" + i });
  const cut = L.compactionCut(s);
  assert.ok(cut > 0 && s.messages[cut].role === "user");
  s.compactedUpTo = cut;
  assert.equal(L.compactionCut(s), 0);
  assert.equal(L.modelMessages(s)[0].content, s.messages[cut].text);
});

test("knowledge graph dedupes claims, keeps chains and feeds section prompts", () => {
  const L = start().LearnStore;
  L.addClaims({ kind: "session", ref: "session:a", title: "A", section: "EEE 205/1.1", confusions: ["coenergy sign"] }, [{ text: "EMF opposes change", from: [] }, { text: "Torque from coenergy", from: [0] }]);
  L.addClaims({ kind: "notes", ref: "file:n.md", title: "n.md" }, [{ text: "emf opposes  change", from: [] }]);
  const g = L.getGraph();
  assert.equal(g.props.length, 2);
  assert.equal(g.props[0].sources.length, 2);
  assert.equal(g.chains.length, 1);
  assert.match(L.sectionKnown("EEE 205", "1.1"), /Torque from coenergy[\s\S]*Still unclear last time: coenergy sign/);
  assert.match(L.propsText([g.props[1].id]), /because: EMF opposes change/);
  L.deleteSource(g.sources[0].id);
  assert.equal(L.getGraph().props.length, 1);
  assert.equal(L.getGraph().chains.length, 0);
  assert.ok(L.chunkText("a\n\n".repeat(10) + "b".repeat(6000)).length >= 3);
});

test("flashcards saved by an older version survive loading, saving and a backup unchanged", () => {
  const at = "2026-12-01T00:00:00.000Z";
  const graph = {
    sources: [{ id: "src1", kind: "notes", title: "n.md", ref: "file:n.md", folder: "", created: at, section: "", confusions: [] }],
    props: [{ id: "p1", text: "V = IR", sources: ["src1"], created: at }, { id: "p2", text: "P = VI", sources: ["src1"], created: at }, { id: "p3", text: "Q = CV", sources: ["src1"], created: at }],
    chains: [],
  };
  const cards = {
    cards: [
      { id: "k1", prop: "p1", q: "Ohm's law?", a: "$V = IR$", created: at, fsrs: { stability: 3.7145, difficulty: 5.1618, reps: 2, lapses: 1, last: at, due: "2026-12-05T00:00:00.000Z" } },
      { id: "k2", prop: "p2", q: "Power?", a: "P = VI", created: at, fsrs: null },
    ],
    decks: [{ id: "d1", name: "Basics", props: ["p2"] }],
    log: [{ card: "k1", rating: 3, at }],
  };
  const w = start({ bsd_learn_graph_v1: JSON.stringify(graph), bsd_learn_cards_v1: JSON.stringify(cards) });
  assert.deepEqual(plain(w.LearnStore.getBackup().cards), cards);
  assert.ok(w.LearnStore.deleteProp("p3")); // also saves the cards again
  assert.deepEqual(JSON.parse(w.localStorage.getItem("bsd_learn_cards_v1")), cards);
  assert.deepEqual(JSON.parse(w.BSDStore.snapshot().bsd_learn_cards_v1), cards); // what account sync uploads
  const other = start();
  other.LearnStore.restoreBackup(plain(w.LearnStore.getBackup()));
  assert.deepEqual(JSON.parse(other.localStorage.getItem("bsd_learn_cards_v1")), cards);
  // Deleting a claim still removes its cards.
  w.LearnStore.deleteProp("p2");
  assert.deepEqual(plain(w.LearnStore.getBackup().cards), { ...cards, cards: [cards.cards[0]], decks: [{ ...cards.decks[0], props: [] }] });
});

test("demo expressions are parsed safely", () => {
  const L = start().LearnStore;
  const rc = L.cleanDemo({ xmin: 2, xmax: 3, params: ["v", "r", "c"].map(name => ({ name, min: 0, max: 9 })), curves: [{ expr: "v*(1-exp(-x/(r*c))) + 2^2 - sin(pi/2)" }] });
  assert.ok(Math.abs(L.sampleDemo(rc, { v: 5, r: 1, c: 2 }, 1)[0][0][1] - (5 * (1 - Math.exp(-1)) + 3)) < 1e-9);
  for (const bad of ["alert(1)", "x;1", "constructor", "x[0]", "this.x"]) assert.equal(L.cleanDemo({ curves: [{ expr: bad }] }), null, bad);
  const demo = L.cleanDemo({ title: "RC", xmin: 0, xmax: 5, params: [{ name: "tau", min: 0.1, max: 5, step: 0.1, value: 1 }, { name: "sin", min: 0, max: 1 }], curves: [{ expr: "1-exp(-x/tau)", label: "v" }, { expr: "bogus(x)" }] });
  assert.deepEqual(plain(demo.params.map(p => p.name)), ["tau"]);
  assert.equal(demo.curves.length, 1);
  const [pts] = L.sampleDemo(demo, { tau: 1 }, 10);
  assert.equal(pts.length, 11);
  assert.equal(pts[0][1], 0);
});

test("prompts are editable and reset; schemas are stated for cloud models", () => {
  const L = start().LearnStore;
  assert.ok(L.setPrompt("teach", "Teach tersely."));
  assert.equal(L.prompt("teach"), "Teach tersely.");
  L.setPrompt("teach", "");
  assert.equal(L.prompt("teach"), L.DEFAULT_PROMPTS.teach);
  assert.equal(L.formatFor("gpt-oss:120b-cloud", "teach"), null);
  assert.equal(L.formatFor("chatgpt:gpt-x", "teach"), null);
  assert.ok(L.formatFor("openai:gpt-x", "teach"));
  for (const id of ["chatgpt:gpt-x", "claude:opus", "gemini:gemini-x", "openai:gpt-x", "gpt-oss:120b-cloud"]) assert.equal(L.cloudOnly(id), id);
  for (const id of ["qwen3.5:9b", "chatgpt:", "", undefined]) assert.equal(L.cloudOnly(id), "");
  L.setSettings({ main: "qwen3.5:9b", cheap: "claude:haiku", effort: "silly" });
  assert.deepEqual([L.getSettings().main, L.getSettings().cheap, L.getSettings().effort], ["", "claude:haiku", "low"]);
  L.setSettings({ cheap: "" });
  assert.match(L.schemaHint("practice"), /"problem":\{"statement":string,"solution":string\}/);
});

test("old tutor sessions migrate once and backups round-trip", () => {
  const old = { "L2T2/EEE 205/1.1": { mode: "guided", messages: [{ role: "user", content: "Start" }, { role: "assistant", content: "Hello" }] } };
  const w = start({ bsd_study_sessions_v1: JSON.stringify(old) });
  const L = w.LearnStore;
  assert.equal(L.listSessions().length, 1);
  assert.equal(L.listSessions()[0].section.course, "EEE 205");
  assert.equal(L.migrateOldSessions(old), 0);
  const backup = plain(L.getBackup());
  const other = start().LearnStore;
  other.restoreBackup(backup);
  assert.equal(other.listSessions().length, 1);
});

test("JSON replies keep LaTeX whose backslashes the model did not escape", () => {
  const L = start().LearnStore;
  const p = raw => L.parseJson(raw)?.m;
  // valid JSON escapes that silently eat the command
  assert.equal(p('{"m":"$\\frac{a}{b}$ and $\\beta\\theta$, $a \\times b$, $\\rho$, $\\nabla V$"}'), "$\\frac{a}{b}$ and $\\beta\\theta$, $a \\times b$, $\\rho$, $\\nabla V$");
  // invalid escapes that break JSON.parse
  assert.equal(p('{"m":"$\\omega L$, \\(x\\), $5\\,\\mathrm{V}$, $\\upsilon$"}'), "$\\omega L$, \\(x\\), $5\\,\\mathrm{V}$, $\\upsilon$");
  // correct JSON is untouched
  const good = { m: "Line one\nnext\tcol \"q\" $\\frac{1}{2}$ \\\\ é C:\\temp" };
  assert.deepEqual(plain(L.parseJson(JSON.stringify(good))), good);
  assert.equal(p('{"m":"First.\\nnew line\\nthen\\r\\nlast \\u00e9"}'), "First.\nnew line\nthen\r\nlast é");
  // raw line breaks inside strings, thinking text and fences
  assert.equal(p('<think>maybe {"m":"no"}</think>\n```json\n{"m":"a\nb"}\n```'), "a\nb");
  assert.equal(L.parseJson('{"m":"cut off'), null);
  assert.equal(L.parseJson("[1]"), null);
});

test("choice answers: the answer text beats a miscounted index, option letters are dropped", () => {
  const L = start().LearnStore;
  const q = x => L.cleanQuestion({ type: "choice", prompt: "Q", explanation: "", ...x });
  assert.equal(q({ options: ["V divides", "V differs", "Same V"], answer: "Same V.", correct: 1 }).correct, 2);
  assert.equal(q({ options: ["a1", "b1"], answer: "B", correct: 1 }).correct, 1);
  assert.equal(q({ options: ["a1", "b1"], answer: "b1", correct: 9 }).type, "choice");
  const leaky = q({ options: ["", "x1", "x1", "x2", "explanation", "Correct: x2 because"], answer: "", correct: 3 });
  assert.deepEqual([plain(leaky.options), leaky.correct], [["x1", "x2"], 1]);
  const lettered = q({ options: ["A: -IR", "B: +IR", "C: 0"], answer: "B: +IR", correct: 0 });
  assert.deepEqual(plain(lettered.options), ["-IR", "+IR", "0"]);
  assert.equal(lettered.correct, 1);
  assert.deepEqual(plain(q({ options: ["A. C. supply", "dc"], correct: 0 }).options), ["A. C. supply", "dc"]);
  const order = Object.keys(L.SCHEMAS.teach.properties.question.properties);
  assert.ok(order.indexOf("correct") > order.indexOf("answer") && order.indexOf("answer") > order.indexOf("explanation") && order.indexOf("explanation") > order.indexOf("options"));
});

test("measuring keeps no plan, fragments do not replace a plan, and the goal waits for the last step", () => {
  const L = start().LearnStore;
  const s = L.createSession({ kind: "teach", title: "KVL" });
  const plan = ["s1", "s2", "s3"].map((id, i, a) => ({ id, label: id, needs: i ? [a[i - 1]] : [] }));
  const say = x => L.applyReply(s, L.cleanTeach({ message: "m", question: { type: "open", prompt: "why" }, ...x }));
  say({ plan, step: "s1", goal_reached: true });
  assert.equal(s.plan.length, 0);
  assert.equal(s.goalReached, false);
  assert.equal(say({ probe_done: true, start_point: "knows Ohm" }).data.question, null);
  assert.equal(s.phase, "teach");
  const first = say({ plan, step: "s1", probe_done: true, start_point: "again" });
  assert.equal(first.data.start_point, "");
  say({ plan: [plan[0]], step: "s2", goal_reached: true });
  assert.equal(s.plan.length, 3);
  assert.equal(s.step, "s2");
  assert.equal(s.goalReached, false);
  say({ step: "s3", goal_reached: true });
  assert.equal(s.goalReached, true);
});

test("a summarised practice session still knows its open problem and solution", () => {
  const L = start().LearnStore;
  const s = L.createSession({ kind: "practice", title: "P" });
  s.messages.push({ role: "user", text: "go", auto: true });
  L.applyReply(s, L.cleanPractice({ problem: { statement: "Find I", solution: "I = 2 A" } }));
  assert.doesNotMatch(L.systemFor(s), /I = 2 A/);
  s.compactedUpTo = 1;
  assert.match(L.systemFor(s), /committed solution.*I = 2 A/);
});

test("Ollama Cloud ids get the cloud tag; the summary index follows dropped messages", () => {
  const L = start().LearnStore;
  assert.equal(L.cloudModelId("gpt-oss:120b"), "gpt-oss:120b-cloud");
  assert.equal(L.cloudModelId("glm-5.3"), "glm-5.3:cloud");
  assert.equal(L.cloudModelId("glm-5.3:cloud"), "glm-5.3:cloud");
  const s = L.createSession({ kind: "teach", title: "Long" });
  for (let i = 0; i < 250; i++) s.messages.push({ role: "user", text: "m" + i });
  s.compactedUpTo = 240;
  const saved = L.putSession(s);
  assert.equal(saved.messages.length, 240);
  assert.equal(saved.messages[saved.compactedUpTo].text, "m240");
});

test("practice: a new problem stays hidden, and showing the solution never counts as solved", () => {
  const L = start().LearnStore;
  let s = L.createSession({ kind: "practice", title: "P" });
  const ask = (text, extra) => s.messages.push({ role: "user", text, ...extra });
  const reply = x => L.applyReply(s, L.cleanPractice(x)).data;
  ask("go");
  assert.equal(reply({ problem: { statement: "A", solution: "a!" }, conclude: { done: true, outcome: "solved", feedback: "" } }).conclude, null);
  assert.equal(s.problem.open, true);
  ask("show it", { gaveUp: true });
  s = L.putSession(s);
  const shown = reply({ message: "Here.", conclude: { done: true, outcome: "solved", feedback: "ok" } });
  assert.equal(shown.conclude.outcome, "unsolved");
  assert.equal(shown.revealed, "a!");
  ask("next");
  const next = reply({ problem: { statement: "B", solution: "b!" }, conclude: { done: true, outcome: "solved", feedback: "" } });
  assert.equal(next.revealed, undefined);
  assert.equal(s.problem.open, true);
  ask("show it", { gaveUp: true });
  assert.equal(reply({ message: "The model forgot to conclude." }).revealed, "b!");
  assert.deepEqual(plain(s.results), ["unsolved", "unsolved"]);
});

test("saved sessions with a demo, diagram, side question and files survive a restart", () => {
  const w = start();
  const L = w.LearnStore;
  const s = L.createSession({ kind: "teach", title: "Sine" });
  s.messages.push({ role: "user", text: "go", files: [{ name: "a.txt", text: "t" }] });
  const m = L.applyReply(s, L.cleanTeach({ message: "m", question: { type: "none" } }));
  m.demos = [L.cleanDemo({ title: "D", xmin: 0, xmax: 1, params: [{ name: "a", min: 0, max: 2, step: 1, value: 1 }], curves: [{ expr: "a*sin(x)", label: "y" }] })];
  m.visuals = [{ svg: "<svg></svg>", caption: "c" }];
  m.side = [{ role: "user", text: "why?" }];
  L.putSession(s);
  const again = start({ bsd_learn_sessions_v1: w.localStorage.getItem("bsd_learn_sessions_v1") }).LearnStore;
  assert.deepEqual(plain(again.getSession(s.id)), plain(L.getSession(s.id)));
  assert.equal(again.getSession(s.id).messages[1].demos.length, 1);
});

test("full browser storage: notes go back to what is stored, lessons stay with a warning flag", () => {
  const w = start();
  const L = w.LearnStore, ls = w.localStorage, set = ls.setItem.bind(ls);
  const src = { kind: "notes", ref: "file:a", title: "a" };
  const id = L.addClaims(src, [{ text: "First note" }]).props[0];
  const s = L.createSession({ kind: "teach", title: "Phasors", goal: "g" });
  ls.setItem = () => { throw Object.assign(new Error("quota"), { name: "QuotaExceededError" }); };

  assert.equal(L.addClaims(src, [{ text: "Second note" }]), null);
  assert.equal(L.editProp(id, "Changed"), false);
  assert.equal(L.deleteProp(id), false);
  assert.deepEqual(plain(L.getGraph().props.map(p => p.text)), ["First note"]);
  assert.equal(L.deleteSession(s.id), false);
  assert.ok(L.getSession(s.id));
  s.messages.push({ role: "user", text: "my answer" });
  L.putSession(s);
  assert.equal(L.getSession(s.id).messages.length, 1);
  assert.equal(L.hasUnsavedSessions(), true);

  ls.setItem = set;
  assert.equal(L.saveSessions(), true);
  assert.equal(L.hasUnsavedSessions(), false);
  assert.match(ls.getItem("bsd_learn_sessions_v1"), /my answer/);
});

test("old tutor chats are not marked as moved when they could not be saved", () => {
  const w = start();
  const L = w.LearnStore, ls = w.localStorage, set = ls.setItem.bind(ls);
  const old = { "L2T2/EEE 205/1.1": { mode: "guided", messages: [{ role: "user", content: "hi" }] } };
  ls.setItem = (k, v) => { if (k === "bsd_learn_sessions_v1") throw new Error("quota"); set(k, v); };
  assert.equal(L.migrateOldSessions(old), 0);
  ls.setItem = set;
  assert.equal(L.migrateOldSessions(old), 1);
  assert.equal(L.listSessions().length, 1);
});

test("Blood tutor settings retain cloud choices and reset prompt overrides", () => {
  const w = start();
  const L = w.LearnStore;
  assert.ok(L.setSettings({ main: "  openai:gpt-x ", cheap: "local:7b", vision: "q-CLOUD", effort: "bad", shuffle: false }));
  assert.deepEqual(plain(L.getSettings()), { main: "openai:gpt-x", cheap: "", vision: "q-CLOUD", effort: "low", shuffle: false });
  assert.ok(L.setPrompt("base", "  Test prompt   "));
  assert.equal(L.prompt("base"), "Test prompt");
  assert.equal(L.setPrompt("other", "unknown"), false);
  assert.ok(L.setPrompt("base", L.DEFAULT_PROMPTS.base));
  assert.deepEqual(plain(L.getBackup().prompts), {});
});

test("legacy practice transcripts keep roles and course context", () => {
  const L = start().LearnStore;
  const old = { "L2T2/EEE 205/1.1": { mode:"practice", messages:[
    {role:"user", content:"Explain"}, {role:"assistant", content:"First step"},
  ] } };
  assert.equal(L.migrateOldSessions(old), 1);
  const [s] = L.listSessions();
  assert.equal(s.kind, "practice");
  assert.deepEqual(plain(s.section), { course:"EEE 205", section:"1.1" });
  assert.equal(s.messages[0].text, "Explain");
  assert.equal(s.messages[1].data.message, "First step");
  assert.equal(L.migrateOldSessions(old), 0);
});

test("review edits retain only earlier premises and persist folder and text edits", () => {
  const w = start();
  const L = w.LearnStore;
  const draft = [{ text:"A" }, { text:"B", from:[0] }, { text:"C", from:[0,1] }];
  const rows = w.LearnKnowledge.reviewedClaims(draft, ["B", "A", "C"]);
  assert.deepEqual(plain(rows.map(r => r.from)), [[], [], [1, 0]]);
  const added = L.addClaims({ kind:"notes", title:"Source" }, rows);
  const id = L.getGraph().sources[0].id;
  assert.equal(L.setSourceFolder(id, "  Field   theory "), true);
  assert.equal(L.editProp(added.props[0], "  "), false);
  assert.equal(L.editProp(added.props[0], " Updated  claim "), true);
  const restored = start({ bsd_learn_graph_v1:w.localStorage.getItem("bsd_learn_graph_v1") }).LearnStore.getGraph();
  assert.equal(restored.sources[0].folder, "Field theory");
  assert.equal(restored.props[0].text, "Updated claim");
});
