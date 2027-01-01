(function () {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });

  // Study tab › Sessions: Guided teaching and practice sessions.
  // Teach: measure (probe) → plan (dependency map) → teach with question cards.
  // Practice: committed problem + hidden solution, hints, conclude, next problem.
  // Also: side questions on selected text, Cite, attachments, drawings, diagrams, interactive
  // demos, stop/retry, long-session summaries, per-session model, find, Markdown export.
  // Data and prompts: learn-store.js. Knowledge graph: learn-knowledge.js.
  const L = window.LearnStore;
  const invoke = window.__TAURI__?.core?.invoke;
  const byId = id => document.getElementById(id);
  const { ask, draw, replace } = window.PlannerView;
  const page = (part, data) => ask("learn", { part, ...data });
  const msg = (key, data) => page("message", { key, ...data });

  // ── Small DOM helpers (shared with learn-knowledge.js) ──
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, onClick, className, title) {
    const b = el("button", className || "planner-button", label);
    b.type = "button";
    if (title) b.title = title;
    b.addEventListener("click", onClick);
    return b;
  }
  // A help-page link. The desktop app asks Windows to open it in the default browser (only
  // the pages learn_open_link knows); the website opens it in a new tab.
  const HELP_LINKS = { "gemini-key": "https://aistudio.google.com/apikey", ollama: "https://ollama.com/" };
  function helpLink(key, text, onError = setStatus) {
    const a = el("a", "learn-help-link", text);
    a.href = HELP_LINKS[key];
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    if (!window.PLANNER_WEB && invoke) a.addEventListener("click", e => {
      e.preventDefault();
      invoke("learn_open_link", { link: key }).catch(error => onError(String(error)));
    });
    return a;
  }
  const escapeHtml = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  // Safe Markdown: blood/markdown.blood escapes the text first, so only its own tags can appear.
  const MATH_DELIMS = [
    { left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true },
    { left: "\\(", right: "\\)", display: false }, { left: "$", right: "$", display: false },
  ];
  const mdHtml = text => window.PlannerBlood.ask("pages_tool", "markdown", { text: String(text || "") });
  function md(text, className) {
    const box = el("div", "learn-md" + (className ? " " + className : ""));
    box.innerHTML = mdHtml(text);
    if (typeof window.renderMathInElement === "function") {
      try { window.renderMathInElement(box, { delimiters: MATH_DELIMS, throwOnError: false }); } catch { /* keep LaTeX text */ }
    }
    return box;
  }

  function svgNode(tag, attrs, text) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Copies an SVG from the model through an element/attribute allowlist (no scripts, links,
  // images, styles or foreignObject). Returns an <svg> element or null.
  function safeSvg(source) {
    let doc;
    try { doc = new DOMParser().parseFromString(String(source).replace(/^[\s\S]*?(<svg[\s>])/i, "$1"), "image/svg+xml"); } catch { return null; }
    const root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length) return null;
    const copy = node => {
      const name = node.nodeName.toLowerCase();
      if (!L.SVG_TAGS.includes(name)) return null;
      const out = document.createElementNS("http://www.w3.org/2000/svg", name);
      for (const attr of [...node.attributes]) {
        const a = attr.name.toLowerCase(), v = attr.value;
        if (!L.SVG_ATTRS.includes(a) || /url\((?!#)|javascript:|expression/i.test(v)) continue;
        out.setAttribute(attr.name, v);
      }
      for (const child of node.childNodes) {
        if (child.nodeType === 3) out.append(document.createTextNode(child.nodeValue));
        else if (child.nodeType === 1) { const c = copy(child); if (c) out.append(c); }
      }
      return out;
    };
    const svg = copy(root);
    if (!svg) return null;
    svg.removeAttribute("width"); svg.removeAttribute("height");
    svg.setAttribute("class", "learn-visual-svg");
    return svg;
  }

  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: type || "text/markdown" }));
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ── Model calls ──
  let ticket = Date.now(); // stays ahead of tickets used before a page reload
  const modelFor = role => {
    const s = L.getSettings();
    return (role === "cheap" && s.cheap) || s.main || models.fallback || "";
  };

  const KEY_MODEL = /^(openai|anthropic|gemini|openrouter):(.+)$/s;
  const rules = (op, input) => window.PlannerBlood.ask("provider_tool", op, input);

  // One call; returns the reply text. `schema` names a LearnStore schema (or null for text).
  async function chat({ system, messages, schema, model, onTicket }) {
    if (!invoke) throw new Error(msg("noAnswerTurn"));
    const t = ++ticket;
    onTicket?.(t);
    if (!model && !modelFor("main")) await loadModels();
    const m = model || modelFor("main");
    if (!m) throw new Error(msg("noModel"));
    const full = schema ? system + "\n" + L.schemaHint(schema) : system;
    const own = KEY_MODEL.exec(m);
    if (!own && window.PLANNER_WEB) throw new Error(msg("webKeyOnly"));
    if (!own) {
      // The learner's ChatGPT or Claude program, or Ollama Cloud: Blood writes the prompt and reads what comes back.
      const plan = /^(chatgpt|claude):(.+)$/s.exec(m), provider = plan?.[1] || "ollama";
      const input = rules("prompt", { provider, model: plan?.[2] || m, system: full, messages, format: schema ? L.formatFor(m, schema) : null });
      return rules("reply", { provider, data: await invoke("learn_chat", { model: m, effort: L.getSettings().effort, system: full, input,
        images: messages.flatMap(x => x.images || []), ticket: t }) });
    }
    // The learner's own key: Blood makes the body and reads the answer, the app or website adds the key and sends it.
    const body = JSON.stringify(rules("body", { provider: own[1], model: own[2], system: full, messages, json: !!schema }));
    return rules("reply", { provider: own[1], data: await invoke("learn_send", { model: m, body, ticket: t }) });
  }
  const stop = t => { if (invoke && t) invoke("learn_cancel", { ticket: t }).catch(() => {}); };

  async function chatJson(opts) {
    const text = await chat(opts);
    let data = L.parseJson(text);
    if (data) return data;
    const retry = await chat({ ...opts, messages: [...opts.messages, { role: "assistant", content: text.slice(0, 4000) }, { role: "user", content: "That was not a complete JSON object. Reply again, shorter, with the JSON object only." }] });
    data = L.parseJson(retry);
    if (!data) throw new Error(msg("badJson"));
    return data;
  }

  // ── State ──
  let current = null;       // session id on screen
  let pane = "list";        // "new" | "session" | "list"
  const live = new Map();   // id → { busy, ticket, error, images:[], files:[] }
  let pendingMaterial = null; // { text, title } from the knowledge pane
  let newDraft = null;      // survives teach/practice toggle redraw
  let models = { groups: {}, ollama: [], fallback: "" };
  let filter = "";
  let findText = "";
  let side = null;          // { sessionId, index, quote }
  const state = id => { if (!live.has(id)) live.set(id, { busy: false, ticket: 0, error: "", needsAI: false, images: [], files: [] }); return live.get(id); };
  const setStatus = text => { const s = byId("view-settings")?.classList.contains("active") ? byId("learn-settings-status") : byId("learn-status"); if (s) s.textContent = text || ""; };

  const PROVIDER_LABELS = { chatgpt: "ChatGPT", claude: "Claude", openai: "OpenAI key", anthropic: "Anthropic key", gemini: "Gemini key", openrouter: "OpenRouter key" };
  const modelLabel = id => msg("modelLabel", { id: id || "" });

  // The AI that answers study questions outside a lesson, or null when none is connected.
  // A saved choice whose sign-in or key is gone falls back to one that still works.
  const TUTOR_NAMES = { chatgpt: "ChatGPT", claude: "Claude", openai: "OpenAI", anthropic: "Claude", gemini: "Gemini", openrouter: "OpenRouter" };
  async function tutor(refresh) {
    await loadModels(refresh);
    const provider = id => /^([a-z]+):/.exec(id)?.[1];
    const main = L.getSettings().main;
    const usable = main && (TUTOR_NAMES[provider(main)] ? models.groups[provider(main)] : models.ollama.includes(main));
    const id = usable ? main : models.fallback;
    return id ? { id, name: TUTOR_NAMES[provider(id)] || "Ollama Cloud" } : null;
  }

  async function loadModels(refresh) {
    if (!invoke) return;
    try {
      const r = await invoke("learn_models", { refresh: !!refresh });
      const { groups, first } = rules("models", { lists: r.lists || {} });
      models = { ...r, groups, ollama: r.ollama || [], fallback: first };
    } catch { models = { groups: {}, ollama: [], fallback: "" }; }
  }

  function modelOptions(value) {
    const seen = new Set();
    const options = [];
    const add = (v, label) => { if (!v || seen.has(v)) return; seen.add(v); options.push({ value: v, label: label || modelLabel(v) }); };
    for (const [p, list] of Object.entries(models.groups)) {
      for (const m of list) add(p + ":" + m);
      if (p !== "claude") add(p + ":", PROVIDER_LABELS[p] + ": type a model id…");
    }
    for (const m of models.ollama) add(m);
    if (!window.PLANNER_WEB) add("cloud:", say("ollamaModel"));
    add(value);
    return options;
  }

  const wired = new WeakSet();
  function wireModelSelect(sel, getValue, onChange) {
    if (!sel || wired.has(sel)) return;
    wired.add(sel);
    sel.addEventListener("change", () => {
      let v = sel.value;
      if (/^[a-z]+:$/.test(v)) {
        const id = prompt(msg("modelPrompt", { provider: v }));
        if (!id || !id.trim()) { sel.value = getValue() || ""; return; }
        v = v === "cloud:" ? L.cloudModelId(id.trim()) : v + id.trim();
        sel.append(new Option(modelLabel(v), v));
        sel.value = v;
      }
      onChange(v);
    });
  }

  function fillMdSlots(root, slots) {
    for (const node of root.querySelectorAll?.("[data-md-slot]") || []) {
      const entry = slots.get(node.dataset.mdSlot);
      if (entry) node.replaceWith(md(entry.text, entry.className));
    }
  }

  function slotFor(slots, text, className) {
    const id = String(slots.size);
    slots.set(id, { text, className });
    return id;
  }

  // ── Sidebar ──
  function renderSidebar() {
    const list = byId("learn-session-list");
    if (!list) return;
    const q = filter.toLowerCase();
    const sessions = L.listSessions().filter(s => !q || (s.title + " " + s.goal + " " + s.folder).toLowerCase().includes(q));
    const groups = new Map();
    for (const s of sessions) { const f = s.folder || "No folder"; if (!groups.has(f)) groups.set(f, []); groups.get(f).push(s); }
    const folders = [...groups]
      .sort((a, b) => a[0] === "No folder" ? 1 : b[0] === "No folder" ? -1 : a[0].localeCompare(b[0]))
      .map(([name, items]) => ({
        name,
        items: items.map(s => ({
          id: s.id, title: s.title, kind: s.kind,
          updated: s.updated.slice(0, 16).replace("T", " "),
          current: s.id === current, busy: state(s.id).busy,
        })),
      }));
    replace(list, page("sidebar", { folders, filtered: !!filter }), ([action, id]) => {
      if (action === "open") open(id);
    });
    for (const b of list.querySelectorAll?.(".learn-session-link") || []) {
      const s = sessions.find(x => x.id === b.dataset.sessionId);
      if (s) b.addEventListener("contextmenu", e => { e.preventDefault(); lessonMenu(s, e.clientX, e.clientY); });
    }
  }

  // Right-click menu on a lesson in the sidebar: Open or Delete.
  function deleteLesson(s) {
    if (!confirm(msg("deleteLessonConfirm", { title: s.title }))) return;
    L.deleteSession(s.id);
    if (current === s.id) { current = null; pane = "list"; }
    render();
  }

  function lessonMenu(s, x, y) {
    document.querySelector(".learn-menu")?.remove();
    const wrap = document.createElement("div");
    let menu;
    const close = () => { menu?.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc, true); };
    const outside = e => { if (menu && !menu.contains(e.target)) close(); };
    const esc = e => { if (e.key === "Escape") close(); };
    menu = window.PlannerView.mount(document.body, page("lessonMenu", {}), ([action]) => {
      close();
      if (action === "open") open(s.id);
      else if (action === "delete") deleteLesson(s);
    });
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.min(x, innerWidth - r.width - 8) + "px";
    menu.style.top = Math.min(y, innerHeight - r.height - 8) + "px";
    menu.querySelector("button")?.focus();
    setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", esc, true); });
    void wrap;
  }

  // ── New-session form ──
  function renderNew(main) {
    if (!newDraft) {
      newDraft = {
        kind: pendingMaterial?.kind || "teach",
        goal: pendingMaterial?.goal || "",
        material: pendingMaterial?.text || "",
        folder: pendingMaterial?.folder || "",
        model: L.getSettings().main,
      };
    }
    const folders = [...new Set(L.listSessions().map(s => s.folder).filter(Boolean))];
    const renderForm = () => {
      draw(main, page("newForm", {
        ...newDraft,
        fallback: modelFor("main"),
        modelOptions: modelOptions(newDraft.model),
        folders,
      }), ([action, value], event) => {
        if (action === "kind") { newDraft.kind = value; renderForm(); }
        else if (action === "goal") newDraft.goal = event.target.value;
        else if (action === "material") newDraft.material = event.target.value;
        else if (action === "folder") newDraft.folder = event.target.value;
      });
      const form = main.querySelector("form");
      if (form && !wired.has(form)) {
        wired.add(form);
        form.addEventListener("submit", event => {
          event.preventDefault();
          const g = newDraft.goal.trim();
          if (!g) return;
          const chosen = newDraft.kind;
          const s = L.createSession({
            kind: chosen, title: g.split("\n")[0].slice(0, 120),
            goal: g, material: newDraft.material.trim(),
            folder: newDraft.folder.trim(), model: newDraft.model,
          });
          pendingMaterial = null;
          newDraft = null;
          current = s.id; pane = "session";
          render();
          void turn(s.id, { role: "user", auto: true, text: chosen === "practice" ? say("autoPractice") : say("autoTeach") });
        });
      }
      wireModelSelect(main.querySelector('[data-model-role="new"]'), () => newDraft.model, v => { newDraft.model = v; });
    };
    renderForm();
    main.querySelector("textarea")?.focus();
  }

  // ── Session view ──
  function open(id) { current = id; pane = "session"; findText = ""; newDraft = null; render(); }

  function render() {
    renderSidebar();
    const main = byId("learn-main");
    if (!main) return;
    const s = current && L.getSession(current);
    if (pane === "new") return renderNew(main);
    newDraft = null;
    if (!s) {
      const list = L.listSessions();
      const latest = list[0] ? { id: list[0].id, title: list[0].title } : null;
      draw(main, page("empty", { count: list.length, latest }), ([action, id]) => {
        if (action === "open") open(id);
      });
      return;
    }
    renderSession(main, s);
  }

  function sectionTopic(ref) {
    if (!ref?.course || !ref?.section || !window.BUET_STUDY) return null;
    for (const courses of Object.values(window.BUET_STUDY)) {
      const course = (courses || []).find(c => c.code === ref.course);
      const topic = course?.topics?.find(t => t.section === ref.section);
      if (topic) return { course, topic };
    }
    return null;
  }

  function problemNumber(s, index) {
    let n = 0;
    for (let i = 0; i <= index; i++) if (s.messages[i].role === "assistant" && s.messages[i].data.problem) n++;
    return n;
  }

  // Learner-visible option order, shuffled once per question and kept for the session view.
  const orders = new WeakMap();
  function optionOrder(q) {
    if (!orders.has(q)) {
      const idx = q.options.map((_, i) => i);
      if (L.getSettings().shuffle) for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
      orders.set(q, idx);
    }
    return orders.get(q);
  }

  function answeredData(q, a, mdSlots) {
    const meta = [];
    if (a.confidence >= 0) meta.push("Confidence: " + L.CONFIDENCE[a.confidence]);
    if (q.type === "choice") meta.push(a.correct ? "Correct" : "Not correct");
    return {
      type: q.type,
      options: q.type === "choice" ? q.options.map((o, i) => ({
        correct: i === q.correct, picked: i === a.choice,
        slot: slotFor(mdSlots, L.choiceLetter(i) + ") " + o, ""),
      })) : [],
      responseSlot: q.type !== "choice" && a.response ? slotFor(mdSlots, a.response, "") : "",
      answerSlot: q.type === "recall" && q.answer ? slotFor(mdSlots, q.answer, "") : "",
      explanationSlot: q.explanation && q.type !== "open" ? slotFor(mdSlots, q.explanation, "") : "",
      meta,
      thinkingSlot: a.thinking ? slotFor(mdSlots, a.thinking, "") : "",
    };
  }

  function messageData(s, m, index, mdSlots, svgSlots, demoSlots) {
    if (m.role === "user") {
      if (m.answer) return null; // shown inside the answered card
      return {
        role: "user", index: String(index),
        textSlot: slotFor(mdSlots, m.text, ""),
        files: (m.files || []).map(f => ({ image: !!f.image, name: f.name })),
        drawing: !!m.drawing,
      };
    }
    const d = m.data;
    const next = s.messages[index + 1];
    const hasAnswered = d.question && next?.role === "user" && next.answer;
    const showPrompt = d.question && (hasAnswered || index !== s.messages.length - 1);
    return {
      role: "assistant", index: String(index),
      messageSlot: d.message ? slotFor(mdSlots, d.message, "") : "",
      problem: d.problem ? { number: String(problemNumber(s, index) || ""), slot: slotFor(mdSlots, d.problem.statement, "") } : null,
      hintSlot: d.hint ? slotFor(mdSlots, d.hint, "") : "",
      conclude: d.conclude ? {
        outcome: d.conclude.outcome,
        slot: slotFor(mdSlots, d.conclude.feedback, ""),
        revealedSlot: d.revealed ? slotFor(mdSlots, d.revealed, "") : "",
      } : null,
      questionPromptSlot: showPrompt ? slotFor(mdSlots, d.question.prompt, "learn-q-prompt") : "",
      answered: hasAnswered ? answeredData(d.question, next.answer, mdSlots) : null,
      probeDoneSlot: d.probe_done && d.start_point ? slotFor(mdSlots, "Starting point found: " + d.start_point, "cgpa-hint") : "",
      visuals: (m.visuals || []).map(v => {
        const svg = safeSvg(v.svg);
        let svgSlot = "";
        if (svg) { svgSlot = String(svgSlots.size); svgSlots.set(svgSlot, svg); }
        return { svgSlot, caption: v.caption || "" };
      }),
      demoSlots: (m.demos || []).map(demo => {
        const id = String(demoSlots.size);
        demoSlots.set(id, demo);
        return id;
      }),
      sideCount: (m.side || []).filter(x => x.role === "user").length,
    };
  }

  function renderSession(main, s) {
    const st = state(s.id);
    const mdSlots = new Map();
    const svgSlots = new Map();
    const demoSlots = new Map();
    const drawBox = byId("study-draw");
    const topicTarget = s.kind === "teach" ? sectionTopic(s.section) : null;
    let planLayout = null;
    let startPointSlot = "";
    if (s.kind === "teach" && s.plan.length) {
      const laid = L.planLayout(s.plan);
      planLayout = { cols: laid.cols, rows: laid.rows, pos: Object.fromEntries(laid.pos) };
      if (s.startPoint) startPointSlot = slotFor(mdSlots, "Starting point: " + s.startPoint, "cgpa-hint");
    }
    const messages = [];
    s.messages.forEach((m, i) => {
      if (m.role === "user" && m.auto) return;
      const data = messageData(s, m, i, mdSlots, svgSlots, demoSlots);
      if (data) messages.push(data);
    });
    const last = s.messages[s.messages.length - 1];
    const openQuestion = !st.busy && last?.role === "assistant" && last.data.question ? last.data.question : null;
    let picked = -1, confidence = -1;
    const dock = openQuestion ? {
      type: openQuestion.type,
      promptSlot: slotFor(mdSlots, openQuestion.prompt, "learn-q-prompt"),
      options: openQuestion.type === "choice" ? optionOrder(openQuestion).map((i, shown) => ({
        index: String(i), key: String(shown + 1), picked: false, slot: slotFor(mdSlots, openQuestion.options[i], ""),
      })) : [],
      confidenceLabels: L.CONFIDENCE,
      confidence: -1,
    } : null;

    const countResult = r => s.results.filter(x => x === r).length;
    const view = page("session", {
      session: {
        kind: s.kind, phase: s.phase, goalReached: s.goalReached,
        goal: s.goal, title: s.title, model: s.model, summary: s.summary,
        plan: s.plan, step: s.step, visited: s.visited, startPointSlot,
        problemCount: s.problem?.count || 0,
        hasProblem: !!s.problem, problemOpen: !!s.problem?.open,
        solved: countResult("solved"), partial: countResult("partial"), unsolved: countResult("unsolved"),
      },
      fallback: modelFor("main"),
      modelOptions: modelOptions(s.model),
      hasTopicTarget: !!topicTarget,
      unsaved: L.hasUnsavedSessions(),
      findText,
      planLayout,
      messages,
      busy: st.busy,
      needsAI: st.needsAI,
      error: st.error,
      dock,
      hasDrawBox: !!drawBox,
      drawHidden: !drawBox || drawBox.hidden,
    });

    const rename = () => {
      const t = prompt(msg("renamePrompt"), s.title);
      if (t && t.trim()) { s.title = t.trim(); L.putSession(s, false); render(); }
    };

    replace(main, view, ([action, arg], event) => {
      if (action === "rename") rename();
      else if (action === "renameKey" && event.key === "Enter") rename();
      else if (action === "topicPractice" && topicTarget) startForSection(topicTarget.course, topicTarget.topic, "practice");
      else if (action === "folder") {
        const f = prompt(msg("folderPrompt"), s.folder);
        if (f !== null) { s.folder = f.trim(); L.putSession(s, false); renderSidebar(); }
      } else if (action === "find") {
        const box = byId("learn-find");
        box.hidden = !box.hidden;
        if (!box.hidden) box.querySelector("input")?.focus();
      } else if (action === "extract") void extract(s.id);
      else if (action === "notebook") window.Notebooks?.fromLesson(s);
      else if (action === "export") download(s.title.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 80) + ".md", L.exportMarkdown(L.getSession(s.id)));
      else if (action === "delete") {
        if (confirm(msg("deleteSessionConfirm", { title: s.title }))) { L.deleteSession(s.id); current = null; pane = "list"; render(); }
      } else if (action === "retrySave") { L.saveSessions(); render(); }
      else if (action === "nextProblem") void turn(s.id, { role: "user", text: "Next problem, please." });
      else if (action === "showSolution") void turn(s.id, { role: "user", text: say("autoGiveUp"), gaveUp: true });
      else if (action === "side") openSide(s.id, Number(arg), "");
      else if (action === "diagram") void makeVisual(s.id, Number(arg));
      else if (action === "demo") void makeDemo(s.id, Number(arg));
      else if (action === "connectAI") {
        window.ConnectAI?.open({
          onConnected: () => void retry(s.id),
          onLater: () => { if (current === s.id) render(); },
        });
      } else if (action === "retry") void retry(s.id);
      else if (action === "pickOption") {
        picked = Number(arg);
        for (const b of main.querySelectorAll(".learn-option")) b.classList.toggle("is-picked", b.dataset.index === String(picked));
      } else if (action === "pickConfidence") {
        confidence = Number(arg);
        main.querySelectorAll(".learn-confidence .learn-seg-btn").forEach((b, i) => b.classList.toggle("is-on", i === confidence));
      } else if (action === "stop") stop(st.ticket);
      else if (action === "attach") main.querySelector('.learn-composer input[type="file"]')?.click();
      else if (action === "drawToggle" && drawBox) {
        drawBox.hidden = !drawBox.hidden;
        event.target.textContent = msg("drawToggle", { hidden: drawBox.hidden });
        if (!drawBox.hidden) window.StudyDraw?.resize();
      } else if (action === "removeFile") {
        st.files.splice(Number(arg), 1);
        renderChips();
      }
    });

    fillMdSlots(main, mdSlots);
    for (const node of main.querySelectorAll?.("[data-svg-slot]") || []) {
      const svg = svgSlots.get(node.dataset.svgSlot);
      if (svg) node.replaceWith(svg);
    }
    for (const node of main.querySelectorAll?.("[data-demo-slot]") || []) {
      const demo = demoSlots.get(node.dataset.demoSlot);
      if (demo) node.replaceWith(demoView(demo));
    }
    const drawSlot = main.querySelector?.("[data-draw-slot]");
    if (drawSlot && drawBox) drawSlot.replaceWith(drawBox);

    wireModelSelect(main.querySelector('[data-model-role="session"]'), () => s.model, v => { s.model = v; L.putSession(s, false); });

    const find = byId("learn-find");
    const fi = find?.querySelector("input"), count = find?.querySelector("span");
    if (fi) {
      fi.addEventListener("input", () => { findText = fi.value; highlight(count); });
      fi.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); jumpFind(); }
        if (e.key === "Escape") { findText = ""; fi.value = ""; find.hidden = true; highlight(count); }
      });
    }

    const dockForm = main.querySelector?.(".learn-dock");
    if (dockForm && openQuestion) {
      const response = dockForm.querySelector(".learn-response");
      const thinking = dockForm.querySelector(".learn-thinking");
      dockForm.addEventListener("submit", event => {
        event.preventDefault();
        if (state(s.id).busy) return;
        const r = response ? response.value.trim() : "";
        if (openQuestion.type === "choice" && picked < 0) { setStatus(msg("pickOptionFirst")); return; }
        if (openQuestion.type !== "choice" && !r && !thinking.value.trim()) { setStatus(msg("writeAnswerFirst")); return; }
        const answer = { type: openQuestion.type, choice: picked, correct: openQuestion.type === "choice" ? picked === openQuestion.correct : null, confidence, thinking: thinking.value.trim(), response: r };
        setStatus("");
        void turn(s.id, { role: "user", text: L.answerText(openQuestion, answer), answer });
      });
      dockForm.addEventListener("keydown", event => {
        if (openQuestion.type !== "choice" || event.target.tagName === "TEXTAREA") return;
        const n = Number(event.key);
        if (n >= 1 && n <= openQuestion.options.length) { event.preventDefault(); dockForm.querySelectorAll(".learn-option")[n - 1]?.click(); }
      });
    }

    const comp = main.querySelector?.(".learn-composer");
    const chips = comp?.querySelector(".learn-chips");
    const renderChips = () => {
      if (!chips) return;
      draw(chips, page("chips", { files: st.files.map(f => ({ name: f.name, image: !!f.image })) }), ([action, i]) => {
        if (action === "removeFile") { st.files.splice(Number(i), 1); renderChips(); }
      });
    };
    if (comp) {
      renderChips();
      const ta = comp.querySelector(".learn-prompt");
      ta?.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); comp.requestSubmit(); } });
      const fileInput = comp.querySelector('input[type="file"]');
      fileInput?.addEventListener("change", async () => {
        for (const file of fileInput.files) {
          try { st.files.push(await readAttachment(file)); } catch (error) { setStatus(String(error.message || error)); }
        }
        fileInput.value = "";
        renderChips();
      });
      comp.addEventListener("submit", event => {
        event.preventDefault();
        if (st.busy) return;
        const image = window.StudyDraw?.hasInk() ? window.StudyDraw.exportPng() : null;
        const text = ta.value.trim() || (image ? say("autoWorking") : st.files.length ? say("autoFile") : "");
        if (!text) return;
        const images = [...st.files.filter(f => f.image).map(f => f.data), ...(image ? [image] : [])];
        const m = { role: "user", text, files: st.files.map(f => ({ name: f.name, text: f.text || "", image: !!f.image })), drawing: !!image };
        st.images = images;
        st.files = [];
        if (image) window.StudyDraw.reset();
        void turn(s.id, m);
      });
    }

    const log = byId("learn-log");
    if (findText) highlight(count);
    if (log) log.scrollTop = log.scrollHeight;
    if (side?.sessionId === s.id) renderSide();
  }

  function highlight(count) {
    const log = byId("learn-log");
    if (!log) return;
    let n = 0;
    for (const m of log.querySelectorAll(".learn-msg")) {
      const hit = !!findText && m.textContent.toLowerCase().includes(findText.toLowerCase());
      m.classList.toggle("is-found", hit);
      if (hit) n++;
    }
    if (count) count.textContent = msg("findCount", { query: findText, count: n });
  }
  let findPos = -1;
  function jumpFind() {
    const hits = [...document.querySelectorAll("#learn-log .is-found")];
    if (!hits.length) return;
    findPos = (findPos + 1) % hits.length;
    hits[findPos].scrollIntoView({ block: "center", behavior: "smooth" });
  }

  // Reads an attachment: images become downscaled JPEG/PNG base64; PDFs and text become text.
  async function readAttachment(file) {
    if (file.size > 25 * 1024 * 1024) throw new Error(msg("fileTooLarge", { name: file.name }));
    if (/^image\/(png|jpeg)$/.test(file.type)) return { name: file.name, image: true, data: await imageBase64(file) };
    if (/\.pdf$/i.test(file.name)) return { name: file.name, text: (await pdfText(await file.arrayBuffer())).slice(0, 12000) };
    const text = await file.text();
    if (text.slice(0, 8192).includes("\u0000")) throw new Error(msg("notTextFile", { name: file.name }));
    return { name: file.name, text: text.slice(0, 12000) };
  }

  async function imageBase64(file, max = 1600) {
    // Not an <img> with a blob: URL, which the app's content security policy blocks.
    let img;
    try { img = await createImageBitmap(file); } catch { throw new Error(msg("badImage", { name: file.name })); }
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    return c.toDataURL("image/jpeg", 0.88).split(",")[1];
  }

  // Plain text of a PDF (PDF.js, no OCR). Image-only pages give no text.
  async function pdfText(buffer, maxPages = 200) {
    const asset = p => new URL("vendor/pdfjs/" + p, location.href).href;
    const pdfjs = await import(asset("pdf.min.mjs"));
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = asset("pdf.worker.min.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer), cMapUrl: asset("cmaps/"), standardFontDataUrl: asset("standard_fonts/"), wasmUrl: asset("wasm/"), iccUrl: asset("iccs/"), isEvalSupported: false });
    const pdf = await task.promise;
    try {
      const pages = [];
      for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
        const content = await (await pdf.getPage(n)).getTextContent();
        let text = "", lastY = null;
        for (const it of content.items) {
          const y = it.transform?.[5];
          if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) text += "\n";
          text += it.str || "";
          if (it.hasEOL) text += "\n";
          lastY = y ?? lastY;
        }
        pages.push(text.trim());
      }
      return pages.join("\n\n");
    } finally { void task.destroy(); }
  }

  // ── One tutor turn ──
  async function extrasFor(s) {
    if (!s.section || !window.Study) return {};
    const out = { known: L.sectionKnown(s.section.course, s.section.section) || window.Study.knownText?.(s.section.course, s.section.section) || "" };
    const st = state(s.id);
    if (st.excerpt === undefined) {
      try { const found = await window.Study.excerptFor?.(s.section.course, s.section.section); st.excerpt = found?.text || ""; }
      catch { st.excerpt = ""; }
    }
    out.excerpt = st.excerpt;
    return out;
  }

  // Undelivered side questions become a note on the next main message.
  function takeSideNotes(s) {
    const asked = s.messages.flatMap(m => m.side || []).filter(x => !x.delivered);
    for (const x of asked) x.delivered = true;
    return L.sideNote(asked);
  }

  async function turn(id, userMsg) {
    const st = state(id);
    let s = L.getSession(id);
    if (!s || st.busy) return;
    const note = takeSideNotes(s);
    if (note) userMsg.side = note;
    userMsg.at = new Date().toISOString();
    s.messages.push(userMsg);
    s = L.putSession(s);
    st.error = ""; st.needsAI = false; st.busy = true;
    render();
    try {
      if (!s.model && !modelFor("main")) await loadModels();
      const images = st.images;
      const model = images.length && L.getSettings().vision ? L.getSettings().vision : s.model || modelFor("main");
      if (!model) {
        st.needsAI = true;
        st.busy = false;
        if (current === id) render(); else renderSidebar();
        window.ConnectAI?.open({
          onConnected: () => void retry(id),
          onLater: () => { if (current === id) render(); },
        });
        return;
      }
      await compactIfLong(id);
      s = L.getSession(id);
      const extras = await extrasFor(s);
      const messages = L.modelMessages(s);
      if (images.length && messages.length) messages[messages.length - 1].images = images;
      const schema = s.kind === "practice" ? "practice" : "teach";
      const raw = await chatJson({ system: L.systemFor(s, extras), messages, schema, model, onTicket: t => { st.ticket = t; } });
      const data = s.kind === "practice" ? L.cleanPractice(raw) : L.cleanTeach(raw);
      if (!data || (s.kind === "teach" && s.phase === "teach" && !data.message && !data.question)) throw new Error(msg("emptyReply"));
      s = L.getSession(id);
      const wasProbe = s.phase === "probe";
      L.applyReply(s, data);
      s = L.putSession(s);
      st.images = []; // kept until now so Retry sends them again
      st.busy = false;
      render();
      // Measure → teach handoff: the tutor builds the plan straight away.
      if (wasProbe && s.phase === "teach") await turn(id, { role: "user", auto: true, text: say("autoPlan") });
    } catch (error) {
      st.error = String(error?.message || error);
      if (st.error === "Stopped.") st.error = msg("stopped");
    } finally {
      st.busy = false;
      if (current === id) render(); else renderSidebar();
    }
  }

  async function retry(id) {
    const s = L.getSession(id);
    if (!s) return;
    const last = s.messages[s.messages.length - 1];
    if (!last || last.role !== "user") { state(id).error = ""; render(); return; }
    s.messages.pop();
    L.putSession(s, false);
    await turn(id, last);
  }

  // Summarises the older part of a long session so the model keeps the thread.
  async function compactIfLong(id) {
    const s = L.getSession(id);
    const cut = L.compactionCut(s);
    if (!cut) return;
    const text = L.transcriptText(s, s.compactedUpTo, cut);
    let summary;
    try { summary = await chat({
      system: L.prompt("compact"), model: modelFor("cheap") || s.model,
      messages: [{ role: "user", content: (s.summary ? "Earlier summary:\n" + s.summary + "\n\n" : "") + "Transcript:\n" + text.slice(-30000) }], onTicket: t => { state(id).ticket = t; },
    }); } catch (error) {
      if (String(error?.message || error) === "Stopped.") throw error;
      return; // the session still fits in a request; the next turn tries again
    }
    const fresh = L.getSession(id);
    fresh.summary = summary.slice(0, 2000);
    fresh.compactedUpTo = cut;
    L.putSession(fresh, false);
  }

  // ── Diagrams and demos ──
  function messageForTools(s, index) {
    const d = s.messages[index]?.data;
    return d ? [d.message, d.problem?.statement, d.question?.prompt, d.hint].filter(Boolean).join("\n\n") : "";
  }

  async function makeVisual(id, index) {
    const s = L.getSession(id);
    const st = state(id);
    if (!s || st.busy) return;
    st.busy = true; render(); setStatus(msg("drawingDiagram"));
    try {
      const raw = await chatJson({ system: L.prompt("visual"), schema: "visual", model: s.model || modelFor("main"),
        messages: [{ role: "user", content: "Topic: " + (s.goal || s.title) + "\n\nTutor message:\n" + messageForTools(s, index) }], onTicket: t => { st.ticket = t; } });
      const svg = typeof raw.svg === "string" ? raw.svg : "";
      if (!safeSvg(svg)) throw new Error(msg("badDiagram"));
      const fresh = L.getSession(id);
      const m = fresh.messages[index];
      m.visuals = [...(m.visuals || []), { svg, caption: String(raw.caption || "") }];
      L.putSession(fresh, false);
      setStatus("");
    } catch (error) { setStatus(String(error?.message || error)); }
    finally { st.busy = false; render(); }
  }

  async function makeDemo(id, index) {
    const s = L.getSession(id);
    const st = state(id);
    if (!s || st.busy) return;
    st.busy = true; render(); setStatus(msg("buildingDemo"));
    try {
      const raw = await chatJson({ system: L.prompt("demo"), schema: "demo", model: s.model || modelFor("main"),
        messages: [{ role: "user", content: "Topic: " + (s.goal || s.title) + "\n\nTutor message:\n" + messageForTools(s, index) }], onTicket: t => { st.ticket = t; } });
      const demo = L.cleanDemo(raw);
      if (!demo) throw new Error(msg("badDemo"));
      const fresh = L.getSession(id);
      const m = fresh.messages[index];
      m.demos = [...(m.demos || []), demo];
      L.putSession(fresh, false);
      setStatus("");
    } catch (error) { setStatus(String(error?.message || error)); }
    finally { st.busy = false; render(); }
  }

  function demoView(demo) {
    const values = Object.fromEntries(demo.params.map(p => [p.name, p.value]));
    const W = 520, H = 260, P = 40;
    let plot = null;
    try { plot = L.demoPlot(demo, values, W, H, P); } catch { plot = null; }
    const box = window.PlannerView.create(page("demo", { demo, plot }));
    const svg = box.querySelector("svg");
    for (const input of box.querySelectorAll?.('input[type="range"]') || []) {
      input.addEventListener("input", () => {
        values[input.dataset.param] = Number(input.value);
        const out = input.nextElementSibling;
        if (out) out.textContent = input.value;
        try {
          const nextPlot = L.demoPlot(demo, values, W, H, P);
          replace(svg, page("demoSvg", { demo, plot: nextPlot }), () => {});
        } catch { /* keep previous plot */ }
      });
    }
    return box;
  }

  // ── Side questions: a floating panel per tutor message ──
  function openSide(sessionId, index, quote) {
    side = { sessionId, index, quote: quote || "" };
    renderSide();
    byId("learn-side-input")?.focus();
  }

  function renderSide() {
    const panel = byId("learn-side");
    if (!panel) return;
    const s = side && L.getSession(side.sessionId);
    panel.hidden = !s;
    if (!s) return;
    const m = s.messages[side.index];
    if (!m || m.role !== "assistant") { panel.hidden = true; return; }
    const log = byId("learn-side-log");
    const mdSlots = new Map();
    const messages = (m.side || []).map(x => ({
      role: x.role, quote: x.quote || "", slot: slotFor(mdSlots, x.text, ""),
    }));
    replace(log, page("side", { messages, quote: side.quote || "", busy: !!side.busy }), () => {});
    fillMdSlots(log, mdSlots);
    log.scrollTop = log.scrollHeight;
  }

  async function askSide(text) {
    if (!side || side.busy) return;
    const s = L.getSession(side.sessionId);
    const m = s?.messages[side.index];
    if (!m) return;
    const q = { role: "user", text, quote: side.quote, delivered: false };
    m.side = [...(m.side || []), q];
    L.putSession(s, false);
    const { sessionId, index } = side;
    side.quote = ""; side.busy = true;
    renderSide();
    try {
      const lesson = L.transcriptText(s, 0, index + 1, { hideOpen: true }).slice(-12000);
      const thread = (m.side || []).map(x => ({ role: x.role, content: (x.quote ? "About this passage: \"" + x.quote + "\"\n" : "") + x.text }));
      const reply = await chat({ system: L.prompt("base") + "\n" + L.prompt("side") + "\n\nLesson so far (quoted reference data):\n\"\"\"\n" + lesson + "\n\"\"\"", messages: thread, model: s.model || modelFor("main") });
      const fresh = L.getSession(sessionId);
      const fm = fresh.messages[index];
      fm.side = [...(fm.side || []), { role: "assistant", text: reply, delivered: false }];
      L.putSession(fresh, false);
    } catch (error) { setStatus(String(error?.message || error)); }
    finally { if (side) side.busy = false; renderSide(); if (current === sessionId) render(); }
  }

  // Selection toolbar: Ask (side question with the quote) and Cite (quote into your answer).
  let lastField = null;
  function initSelection() {
    const bar = byId("learn-selbar");
    document.addEventListener("focusin", e => { if (e.target?.dataset?.cite) lastField = e.target; });
    document.addEventListener("mouseup", () => setTimeout(() => {
      const sel = window.getSelection();
      const text = sel ? String(sel).trim() : "";
      const log = byId("learn-log");
      if (!text || !log || !sel.anchorNode || !log.contains(sel.anchorNode)) { bar.hidden = true; return; }
      const msgNode = sel.anchorNode.parentElement?.closest(".learn-msg");
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      bar.style.left = Math.max(8, rect.left + rect.width / 2 - 60) + "px";
      bar.style.top = Math.max(8, rect.top - 40) + "px";
      bar.hidden = false;
      bar.dataset.quote = text.slice(0, 600);
      bar.dataset.index = msgNode?.classList.contains("is-assistant") ? msgNode.dataset.index : "";
    }, 0));
    byId("learn-sel-ask").addEventListener("click", () => {
      const s = L.getSession(current);
      let index = Number(bar.dataset.index);
      if (!s) return;
      if (!(index >= 0)) index = s.messages.map(m => m.role).lastIndexOf("assistant");
      bar.hidden = true;
      if (index >= 0) openSide(s.id, index, bar.dataset.quote);
    });
    byId("learn-sel-cite").addEventListener("click", () => {
      const field = lastField && document.contains(lastField) ? lastField : byId("learn-prompt");
      bar.hidden = true;
      if (!field) return;
      const quote = "> " + bar.dataset.quote.replace(/\n/g, "\n> ") + "\n";
      field.value = (field.value ? field.value.replace(/\s*$/, "\n") : "") + quote;
      field.focus();
    });
  }

  // ── Save to knowledge (claims + reasoning chains, reviewed before saving) ──
  async function extract(id) {
    const s = L.getSession(id);
    const st = state(id);
    if (!s || st.busy) return;
    if (s.messages.filter(m => m.role === "user" && !m.auto).length < 1) { setStatus(msg("needOneAnswer")); return; }
    st.busy = true; render(); setStatus(msg("extracting"));
    try {
      const raw = await chatJson({ system: L.prompt("extract"), schema: "claims", model: modelFor("cheap") || s.model,
        messages: [{ role: "user", content: "Goal: " + (s.goal || s.title) + (s.summary ? "\nEarlier summary: " + s.summary : "") + "\n\nTranscript:\n" + L.transcriptText(s).slice(-40000) }], onTicket: t => { st.ticket = t; } });
      const draft = L.cleanClaims(raw, 15);
      setStatus("");
      window.LearnKnowledge?.review({
        title: msg("savedNotesTitle", { title: s.title }), claims: draft.claims, confusions: draft.confusions,
        onSave: (claims, confusions) => {
          if (!L.addClaims({ kind: "session", ref: "session:" + s.id, title: s.title, folder: s.folder, section: s.section ? s.section.course + "/" + s.section.section : "", confusions }, claims)) return false;
          const fresh = L.getSession(id); fresh.extracted = true; L.putSession(fresh, false);
          window.Notebooks?.openLessons(true);
          setStatus(msg("savedNotesCount", { count: claims.length }));
          return true;
        },
      });
    } catch (error) { setStatus(String(error?.message || error)); }
    finally { st.busy = false; render(); }
  }

  // ── Settings pane: one Google step; every other AI choice is under Advanced ──
  async function renderSettings() {
    const box = byId("learn-settings");
    if (!box) return;
    const using = await tutor(true);
    const st = L.getSettings();
    let status = {};
    if (invoke) { try { status = await invoke("learn_keys_status"); } catch { /* none */ } }
    const saveKey = async (provider, key, message) => {
      if (!invoke) return;
      try { await invoke("learn_key_set", { provider, key }); setStatus(message); await renderSettings(); }
      catch (error) { setStatus(String(error?.message || error)); }
    };
    const currentTutor = byId("ai-current-tutor");
    if (currentTutor) {
      currentTutor.textContent = msg("tutorLine", {
        hasTutor: !!using, name: using?.name || "",
        badKey: !!(using && status.gemini && !models.groups.gemini?.length),
      });
    }
    const prompts = Object.entries(L.PROMPT_LABELS)
      .filter(([k]) => k !== "cards")
      .map(([key, label]) => ({
        key, label, value: L.prompt(key), edited: L.prompt(key) !== L.DEFAULT_PROMPTS[key],
      }));
    const clis = [["chatgpt", "ChatGPT", say("chatgptPlan")], ["claude", "Claude", say("claudePlan")]]
      .map(([provider, label, plan]) => ({
        provider, label, plan,
        installed: !!models[provider]?.installed,
        signedIn: !!models[provider]?.signedIn,
      }));
    const keys = [["openai", "OpenAI"], ["anthropic", "Anthropic"], ["openrouter", "OpenRouter"]]
      .map(([provider, label]) => ({ provider, label, saved: !!status[provider] }));
    const open = !!(byId("learn-set-advanced")?.open || advancedWanted);

    replace(box, page("settings", {
      open, isWeb: !!window.PLANNER_WEB, settings: st,
      fallback: models.fallback,
      modelOptions: modelOptions(""),
      clis, keys, prompts,
    }), async ([action, p, extra], event) => {
      if (action === "effort") L.setSettings({ effort: event.target.value });
      else if (action === "shuffle") L.setSettings({ shuffle: event.target.checked });
      else if (action === "refresh") void renderSettings();
      else if (action === "cli") {
        if (!invoke) return;
        const btn = event.target;
        const label = clis.find(c => c.provider === p)?.label || p;
        btn.disabled = true;
        setStatus(msg(extra === "install" ? "cliInstalling" : "cliSignin", { label }));
        try {
          await invoke("learn_cli_setup", { provider: p, action: extra });
          setStatus(msg(extra === "install" ? "cliInstalled" : "cliFinishSignin", { label }));
        } catch (error) { setStatus(String(error)); }
        if (extra === "install") void renderSettings(); else btn.disabled = false;
      } else if (action === "removeKey") void saveKey(p, "", msg("keyRemoved", { label: extra }));
      else if (action === "savePrompt") {
        const ta = box.querySelector?.(`[data-prompt-key="${p}"]`);
        if (ta && L.setPrompt(p, ta.value)) { setStatus(msg("promptSaved")); void renderSettings(); }
      } else if (action === "resetPrompt") { L.setPrompt(p, ""); void renderSettings(); }
    });

    const ollamaSlot = box.querySelector?.('[data-help-link="ollama"]');
    if (ollamaSlot) ollamaSlot.replaceWith(helpLink("ollama", "ollama.com"));

    for (const sel of box.querySelectorAll?.("[data-setting-model]") || []) {
      const key = sel.dataset.settingModel;
      wireModelSelect(sel, () => L.getSettings()[key], v => L.setSettings({ [key]: v }));
    }
    for (const form of box.querySelectorAll?.("[data-key-provider]") || []) {
      const p = form.dataset.keyProvider;
      const label = keys.find(k => k.provider === p)?.label || p;
      form.addEventListener("submit", e => {
        e.preventDefault();
        const input = form.querySelector("input");
        void saveKey(p, input.value, msg("keySaved", { label }));
      });
    }
    if (advancedWanted) byId("learn-set-advanced")?.scrollIntoView({ block: "start" });
    advancedWanted = false;
  }

  // Opens Settings at the ChatGPT and Claude sign-ins, which sit under Advanced.
  let advancedWanted = false;
  function openAdvanced() {
    advancedWanted = true;
    if (window.PlannerNav) window.PlannerNav.open("settings");
    else document.querySelector('[data-view="settings"]')?.click();
  }

  // ── Sub-tabs inside Study ──
  let tab = "sections";
  function showTab(name) {
    if (name === "knowledge") return window.Notebooks?.openLessons();
    tab = name;
    for (const b of document.querySelectorAll("[data-study-tab]")) { const on = b.dataset.studyTab === name; b.classList.toggle("is-on", on); b.setAttribute("aria-selected", String(on)); }
    for (const p of document.querySelectorAll("[data-study-pane]")) p.hidden = p.dataset.studyPane !== name;
    if (name === "sessions") { void loadModels().then(render); }
  }

  // ── Entry points for the Sections list and the Knowledge tab ──
  function startForSection(course, topic, mode) {
    const s = L.createSession({ kind: mode === "practice" ? "practice" : "teach", title: course.code + " " + topic.section + " " + topic.title, goal: topic.goal,
      folder: course.code, section: { course: course.code, section: topic.section }, model: L.getSettings().main });
    showTab("sessions");
    current = s.id; pane = "session";
    render();
    void turn(s.id, { role: "user", auto: true, text: mode === "practice" ? say("autoPractice") : say("autoTeach") });
  }
  function latestForSection(code, section) { return L.listSessions().find(s => s.section?.course === code && s.section?.section === section) || null; }
  function resumeSection(code, section) { const s = latestForSection(code, section); if (s) { showTab("sessions"); open(s.id); } }
  function startFromMaterial(info) { pendingMaterial = info; newDraft = null; window.PlannerNav?.open("study"); showTab("sessions"); pane = "new"; render(); }

  function init() {
    if (!byId("learn-main")) return;
    // Older plain-chat tutor sessions move into the session list once.
    try {
      const old = JSON.parse(BSDStore.getItem("bsd_study_sessions_v1"));
      const titleFor = (code, section) => { const c = window.BUET_STUDY?.L2T2?.find(x => x.code === code); const t = c?.topics.find(x => x.section === section); return t ? code + " " + section + " " + t.title : ""; };
      L.migrateOldSessions(old, titleFor);
    } catch { /* nothing to migrate */ }
    for (const b of document.querySelectorAll("[data-study-tab]")) b.addEventListener("click", () => showTab(b.dataset.studyTab));
    byId("learn-new").addEventListener("click", () => { pane = "new"; current = null; newDraft = null; render(); });
    byId("learn-search").addEventListener("input", e => { filter = e.target.value; renderSidebar(); });
    byId("learn-side-close").addEventListener("click", () => { side = null; renderSide(); });
    byId("learn-side-form").addEventListener("submit", e => {
      e.preventDefault();
      const input = byId("learn-side-input");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      void askSide(text);
    });
    byId("learn-side-input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); byId("learn-side-form").requestSubmit(); } });
    initSelection();
    document.addEventListener("keydown", e => {
      if (tab !== "sessions" || !byId("learn-main")?.offsetParent) return;
      if (e.key === "Escape" && side) { side = null; renderSide(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && current && pane === "session") {
        e.preventDefault();
        const box = byId("learn-find");
        if (box) { box.hidden = false; box.querySelector("input").focus(); }
      }
    });
    document.addEventListener("planner:view", e => {
      if (e.detail === "study") showTab(tab);
      if (e.detail === "settings") void renderSettings();
    });
    document.addEventListener("planner:backup-restored", () => render());
  }

  window.LearnUI = { tutor, geminiAccepted: () => Boolean(models.groups.gemini?.length), refreshSettings: renderSettings, helpLink, openAdvanced, el, button, md, mdHtml, svgNode, safeSvg, download, chat, chatJson, modelFor, pdfText, setStatus, escapeHtml, imageBase64, cancel: stop };
  window.Learn = { startForSection, resumeSection, latestForSection, startFromMaterial, showTab, render, open };
  init();
})();
