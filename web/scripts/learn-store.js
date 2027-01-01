(function () {
  "use strict";

  // Learn workspace data and pure logic: sessions (teach / practice), the knowledge graph,
  // saved flashcards, editable tutor prompts and the reply schemas.
  // No DOM here, so tests can run it in Node. UI: learn.js, learn-knowledge.js.
  const isRecord = v => v && typeof v === "object" && !Array.isArray(v);
  const check = (op, raw, extra) => window.PlannerBlood.records(window.PlannerBlood.tutor_tool, { op, raw, ...extra });
  const nowIso = () => new Date().toISOString();
  let idSeq = 0;
  const newId = prefix => prefix + Date.now().toString(36) + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 6);

  function load(key) { try { return JSON.parse(BSDStore.getItem(key)); } catch { return null; } }
  function save(key, value) {
    try { BSDStore.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  }

  // ── Prompts (editable in Study → Tutor settings) ──
  const PROMPTS_KEY = "bsd_learn_prompts_v1";
  const DEFAULT_PROMPTS = window.PlannerBlood.ask("screen_tool", "fixed", { name: "tutorPrompts" });
  const PROMPT_LABELS = window.PlannerBlood.ask("screen_tool", "fixed", { name: "tutorPromptLabels" });

  const promptNames = Object.keys(DEFAULT_PROMPTS);
  const cleanPrompts = raw => check("prompts", raw, { names: promptNames });
  let promptOverrides = cleanPrompts(load(PROMPTS_KEY));
  const prompt = k => promptOverrides[k] || DEFAULT_PROMPTS[k];
  function setPrompt(k, text) {
    if (!Object.hasOwn(DEFAULT_PROMPTS, k)) return false;
    const next = check("prompts", promptOverrides, {
      names: promptNames, key: k, value: text, original: DEFAULT_PROMPTS[k],
    });
    if (!save(PROMPTS_KEY, next)) return false;
    promptOverrides = next;
    return true;
  }

  // ── Reply schemas ──
  // Models fill the fields in this order (serde_json keeps it, see Cargo.toml), so a field
  // that judges something comes after the text it judges: working (not shown)
  // and answer before correct.
  const SCHEMAS = window.PlannerBlood.ask("screen_tool", "fixed", { name: "tutorSchemas" });

  const schemaHint = name => check("hint", SCHEMAS[name], { name });
  const isCloudModel = model => check("cloud", model);
  const cloudModelId = id => check("cloudId", id);
  const cloudOnly = id => check("allowed", id);
  const formatFor = (model, name) => check("schema", model) ? SCHEMAS[name] : null;

  // Checks on tutor replies, saved lessons and plots are in Blood (blood/tutor.blood).
  // Each returns null when it finds nothing usable.
  // Tolerates thinking text, code fences, text around the JSON object and unescaped LaTeX.
  function parseJson(text) {
    if (typeof text !== "string") return null;
    try { const v = JSON.parse(check("reply", text)); return isRecord(v) ? v : null; } catch { return null; }
  }
  const cleanQuestion = q => check("question", q);
  const cleanTeach = raw => check("teach", raw);
  const cleanPractice = raw => check("practice", raw);
  const cleanClaims = (raw, most) => check("claims", raw, { most });
  const cleanDemo = raw => check("demo", raw);
  const demoPlot = (demo, values, width, height, edge) => check("plot", null, { demo, values, width, height, edge });
  const sideNote = asked => check("sideNote", null, { asked });
  const sampleDemo = (demo, values, count = 200) => check("sample", null, { demo, values, count });
  const cleanSessions = list => check("sessions", list, { now: nowIso() });

  // ── Sessions ──
  const SESSIONS_KEY = "bsd_learn_sessions_v1";
  const MAX_SESSIONS = check("limit");
  const CONFIDENCE = ["Guessing", "Unsure", "Fairly sure", "Certain"];

  function storedSessions() {
    const raw = load(SESSIONS_KEY);
    const list = Array.isArray(raw?.sessions) ? cleanSessions(raw.sessions) : [];
    return list.slice(-MAX_SESSIONS);
  }
  let sessions = storedSessions();

  // A failed save keeps the lesson in memory (undoing it would wipe the chat in progress);
  // learn.js shows a warning until a later save works.
  let sessionsUnsaved = false;
  function persistSessions() {
    const ok = save(SESSIONS_KEY, { sessions });
    sessionsUnsaved = !ok;
    return ok;
  }
  const hasUnsavedSessions = () => sessionsUnsaved;
  const listSessions = () => [...sessions].sort((a, b) => b.updated.localeCompare(a.updated));
  const getSession = id => sessions.find(s => s.id === id) || null;

  function createSession(init) {
    const s = cleanSessions([{ ...init, id: newId("s"), created: nowIso(), updated: nowIso(), messages: [] }])[0];
    sessions.push(s);
    while (sessions.length > MAX_SESSIONS) sessions.shift();
    persistSessions();
    return s;
  }

  // Replaces a session with its cleaned copy (call after changing it). Returns the stored copy.
  function putSession(s, touch = true) {
    const clean = cleanSessions([{ ...s, updated: touch ? nowIso() : s.updated }])[0];
    if (!clean) return null;
    const i = sessions.findIndex(x => x.id === clean.id);
    if (i < 0) sessions.push(clean); else sessions[i] = clean;
    persistSessions();
    return clean;
  }

  function deleteSession(id) {
    const before = sessions;
    sessions = sessions.filter(s => s.id !== id);
    if (before.length === sessions.length) return false;
    if (persistSessions()) return true;
    sessions = before;
    return false;
  }

  // Older Study tutor sessions (bsd_study_sessions_v1, plain chat) become teach sessions once.
  function migrateOldSessions(old, titleFor) {
    if (!isRecord(old) || load("bsd_learn_migrated_v1")) return 0;
    const before = [...sessions];
    let n = 0;
    for (const [key, rec] of Object.entries(old)) {
      const [, course, section] = key.split("/");
      if (!isRecord(rec) || !Array.isArray(rec.messages)) continue;
      const s = check("legacy", rec, {
        id: newId("s"), now: nowIso(), section: { course, section },
        title: (titleFor && titleFor(course, section)) || course + " " + section,
      });
      if (s) { sessions.push(s); n++; }
    }
    if (!persistSessions()) { sessions = before; sessionsUnsaved = false; return 0; } // tries again next launch
    save("bsd_learn_migrated_v1", true);
    return n;
  }

  // ── Turning a session into model messages ──
  // The wording and the rules for what a reply changes are in Blood (blood/lesson.blood).
  const lessonTool = (op, input) => window.PlannerBlood.records(window.PlannerBlood.lesson_tool, { op, ...input });
  const choiceLetter = i => String.fromCharCode(65 + i);
  const answerText = (question, answer, extra) => lessonTool("answer", { question, answer, extra });

  function lastQuestion(s) {
    for (let i = s.messages.length - 1; i >= 0; i--) {
      const m = s.messages[i];
      if (m.role === "user" && m.answer) return null;
      if (m.role === "assistant") return m.data.question || null;
    }
    return null;
  }

  const modelMessages = s => lessonTool("messages", { lesson: s });
  function systemFor(s, extras) {
    const kind = s.kind === "practice" ? "practice" : "teach";
    return lessonTool("system", { lesson: { ...s, messages: [] }, base: prompt("base"), phase: prompt(kind === "teach" && s.phase === "probe" ? "probe" : kind), shape: schemaHint(kind), known: extras?.known, excerpt: extras?.excerpt });
  }

  // Applies a tutor reply to a session (plan, step, phase, problem state). Returns the message.
  function applyReply(s, data) {
    const result = lessonTool("apply", { lesson: { ...s, messages: [] }, data, gaveUp: s.messages[s.messages.length - 1]?.gaveUp === true });
    Object.assign(s, result.lesson);
    const msg = { role: "assistant", data: Object.assign(data, result.data), at: nowIso() };
    s.messages.push(msg);
    return msg;
  }

  // Index to compact up to (exclusive), or 0 when the session is short enough.
  const compactionCut = s => lessonTool("cut", { roles: s.messages.map(m => m.role[0]).join(""), done: s.compactedUpTo });
  const transcriptText = (s, from, to, { hideOpen = false } = {}) => lessonTool("transcript", { messages: s.messages.slice(from || 0, to ?? s.messages.length), hideOpen, open: s.problem?.open === true });
  const exportMarkdown = s => lessonTool("markdown", { lesson: s });

  // Plan map: each step's column and row.
  function planLayout(plan) {
    const { places, cols, rows } = lessonTool("plan", { plan });
    return { pos: new Map(plan.map((p, i) => [p.id, { col: places[i][0], row: places[i][1] }])), cols, rows };
  }

  // ── Knowledge graph: propositions, reasoning chains (premises → conclusion), sources. ──
  const GRAPH_KEY = "bsd_learn_graph_v1";
  // Checks, wording and layout are in Blood (blood/knowledge.blood).
  const knowledgeTool = (op, input) => window.PlannerBlood.records(window.PlannerBlood.knowledge_tool, { op, ...input });
  const cleanGraph = raw => knowledgeTool("clean", { graph: raw });

  let graph = cleanGraph(load(GRAPH_KEY));
  // A failed save goes back to the stored notes.
  function persistGraph() {
    if (save(GRAPH_KEY, graph)) return true;
    graph = cleanGraph(load(GRAPH_KEY));
    return false;
  }
  const getGraph = () => graph;

  // Adds reviewed claims ({text, from:[earlier indexes]}) under one source. Identical claims
  // already in the graph gain the source instead of being duplicated. Returns the prop ids, or null when they could not be saved.
  function addClaims(source, claims) {
    const ids = [newId("src"), ...claims.flatMap(() => [newId("p"), newId("c")])];
    const added = knowledgeTool("add", { graph, source, claims, ids, now: nowIso() });
    graph = added.graph;
    return persistGraph() ? { source: added.source, props: added.props } : null;
  }

  function editGraph(action, id, value, removing = false) {
    const next = knowledgeTool("edit", { graph, action, id, value });
    if (!next) return false;
    graph = next;
    if (!persistGraph()) return false;
    // Save the deletion before removing flashcards that referenced those notes.
    if (removing) {
      cards = cleanCards(cards);
      persistCards();
    }
    return true;
  }
  const editProp = (id, text) => editGraph("edit", id, text);
  const deleteProp = id => editGraph("deleteProp", id, null, true);
  const deleteSource = id => editGraph("deleteSource", id, null, true);
  const setSourceFolder = (id, folder) => editGraph("folder", id, folder);

  // The given notes with their premises and conclusions one step away.
  const propsText = (ids, most = 4000) => knowledgeTool("words", { graph, ids, most });
  // Known text for a course section: graph claims saved from sessions on that section.
  const sectionKnown = (course, section, most = 1500) => knowledgeTool("section", { graph, section: course + "/" + section, most });
  function graphLayout(props, chains, width, height) {
    const { pts, edges } = knowledgeTool("layout", { props: props.map(p => p.id), chains, width, height });
    return { pts: pts.map(([x, y]) => ({ x, y })), edges };
  }
  // Notes import: parts of about 2500 characters, cut at blank lines.
  const chunkText = (text, size = 2500, most = 40) => knowledgeTool("parts", { text: String(text || ""), size, most });

  // ── Flashcards saved by older versions: nothing shows them now, but they are kept and backed up. ──
  const CARDS_KEY = "bsd_learn_cards_v1";

  const cleanCards = raw => knowledgeTool("cards", { cards: raw, props: graph.props.map(p => p.id) });

  let cards = cleanCards(load(CARDS_KEY));
  function persistCards() {
    if (save(CARDS_KEY, cards)) return true;
    cards = cleanCards(load(CARDS_KEY));
    return false;
  }

  // ── SVG sanitizer allowlist (used by the UI with DOMParser) ──
  const SVG_TAGS = ["svg", "g", "path", "line", "polyline", "polygon", "rect", "circle", "ellipse", "text", "tspan", "defs", "marker", "title", "desc"];
  const SVG_ATTRS = ["viewbox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "d", "points", "fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "stroke-opacity", "transform", "font-size", "font-family", "font-weight", "font-style", "text-anchor", "dominant-baseline", "id", "marker-end", "marker-start", "marker-mid", "refx", "refy", "markerwidth", "markerheight", "orient", "markerunits", "dx", "dy", "xmlns", "preserveaspectratio"];

  // ── Model roles: main (new sessions), cheap (background tasks), vision (turns with images) ──
  const SETTINGS_KEY = "bsd_learn_settings_v1";
  const cleanSettings = raw => check("settings", raw);
  let settings = cleanSettings(load(SETTINGS_KEY));
  const getSettings = () => ({ ...settings });
  function setSettings(next) { const clean = cleanSettings({ ...settings, ...next }); if (!save(SETTINGS_KEY, clean)) return false; settings = clean; return true; }

  // ── Backup ──
  function getBackup() { return { sessions, graph, cards, prompts: promptOverrides, settings }; }
  function restoreBackup(raw) {
    if (!isRecord(raw)) return true;
    if (Array.isArray(raw.sessions)) { sessions = cleanSessions(raw.sessions).slice(-MAX_SESSIONS); if (!persistSessions()) { sessions = storedSessions(); sessionsUnsaved = false; } }
    if (isRecord(raw.graph)) { graph = cleanGraph(raw.graph); persistGraph(); }
    if (isRecord(raw.cards)) { cards = cleanCards(raw.cards); persistCards(); }
    if (isRecord(raw.settings)) { const next = cleanSettings(raw.settings); if (save(SETTINGS_KEY, next)) settings = next; }
    if (isRecord(raw.prompts)) {
      const next = cleanPrompts(raw.prompts);
      if (save(PROMPTS_KEY, next)) promptOverrides = next;
    }
    return true;
  }

  window.LearnStore = {
    DEFAULT_PROMPTS, PROMPT_LABELS, SCHEMAS, CONFIDENCE, SVG_TAGS, SVG_ATTRS,
    prompt, setPrompt, parseJson, schemaHint, isCloudModel, cloudModelId, cloudOnly, formatFor, cleanTeach, cleanPractice, cleanClaims, cleanQuestion,
    listSessions, getSession, createSession, putSession, deleteSession, migrateOldSessions, hasUnsavedSessions, saveSessions: persistSessions,
    modelMessages, systemFor, applyReply, answerText, lastQuestion, choiceLetter, compactionCut, transcriptText, exportMarkdown, planLayout,
    getGraph, addClaims, editProp, deleteProp, deleteSource, setSourceFolder, propsText, sectionKnown, graphLayout, chunkText,
    cleanDemo, sampleDemo, demoPlot, sideNote,
    getSettings, setSettings, getBackup, restoreBackup, newId,
  };
})();
