(function () {
  "use strict";
  const say = (key, data) => window.PlannerBlood.ask("screen_tool", "words", { key, ...data });

  // Notes › From lessons.
  // Knowledge: claims (propositions) and reasoning chains from sessions and imported notes,
  // grouped by source and folder, as a list or a graph; pick claims to teach, practise or card.
  const L = window.LearnStore;
  const byId = id => document.getElementById(id);
  const U = () => window.LearnUI;
  const { ask, draw, replace } = window.PlannerView;
  const page = (part, data) => ask("learn", { part, ...data });
  const msg = (key, data) => page("knowledgeMessage", { key, ...data });
  const IMPORT_EXT = /\.(txt|md|markdown|rst|org|adoc|tex|pdf)$/i;

  let picked = new Set();
  let query = "";
  let view = "list";
  let focusProp = "";
  const setStatus = text => { const s = byId("knowledge-status"); if (s) s.textContent = text || ""; };

  // ── Review dialog: edit drafted claims (one per line) before they are saved ──
  let reviewing = null;
  function review({ title, claims, confusions, onSave, showConfusions = true }) {
    reviewing = { claims, onSave };
    byId("learn-review-heading").textContent = title;
    byId("learn-review-claims").value = claims.map(c => c.text).join("\n");
    byId("learn-review-confusions").value = (confusions || []).join("\n");
    byId("learn-review-confusions-wrap").hidden = !showConfusions;
    byId("learn-review-hint").textContent = msg("reviewHint", { count: claims.length });
    // Study and Notes share this dialog. Neither hidden view can host it.
    const dialog = byId("learn-review");
    document.body.append(dialog);
    dialog.showModal();
  }
  const knowledge = (op, input) => window.PlannerBlood.ask("knowledge_tool", op, input);
  const reviewedClaims = (drafted, texts) => knowledge("reviewed", { drafted, texts });
  // onSave returns false when the notes could not be saved; the dialog then stays open with the edits.
  function saveReview(event) {
    if (!reviewing) return;
    const lines = (id, confusions = false) => knowledge("lines", { value: byId(id).value, confusions });
    const claims = reviewedClaims(reviewing.claims, lines("learn-review-claims"));
    if (claims.length && reviewing.onSave(claims, lines("learn-review-confusions", true)) === false) {
      event.preventDefault();
      byId("learn-review-hint").textContent = msg("reviewSaveError");
      return;
    }
    reviewing = null;
    renderKnowledge();
  }

  // ── Notes import ──
  let importing = false;
  async function importFiles(files) {
    if (importing) return;
    const list = [...files].filter(f => {
      if (!IMPORT_EXT.test(f.name)) { setStatus(msg("badExt", { name: f.name })); return false; }
      if (f.size > 25 * 1024 * 1024) { setStatus(msg("fileTooLarge", { name: f.name })); return false; }
      return true;
    });
    importing = true;
    try {
      for (const file of list) {
        setStatus(msg("reading", { name: file.name }));
        let text;
        if (/\.pdf$/i.test(file.name)) text = await U().pdfText(await file.arrayBuffer());
        else { text = await file.text(); if (text.slice(0, 8192).includes("\u0000")) { setStatus(msg("notTextFile", { name: file.name })); continue; } }
        const chunks = L.chunkText(text);
        if (!chunks.length) { setStatus(msg("noReadableText", { name: file.name })); continue; }
        const all = [];
        for (const [i, chunk] of chunks.entries()) {
          setStatus(msg("readingPart", { name: file.name, index: i + 1, total: chunks.length }));
          try {
            const raw = await U().chatJson({ system: L.prompt("notes"), schema: "claims", model: U().modelFor("cheap"), messages: [{ role: "user", content: say("notesFrom", { name: file.name }) + ":\n\n" + chunk }] });
            const got = L.cleanClaims(raw, 20).claims;
            const offset = all.length;
            all.push(...got.map(c => ({ text: c.text, from: c.from.map(f => f + offset) })));
          } catch (error) { setStatus(msg("partError", { name: file.name, index: i + 1, error: String(error?.message || error) })); }
        }
        setStatus("");
        await new Promise(resolve => review({
          title: msg("importTitle", { name: file.name }), claims: all, showConfusions: false,
          onSave: claims => {
            if (!L.addClaims({ kind: "notes", ref: "file:" + file.name, title: file.name, folder: byId("knowledge-folder-in")?.value.trim() || "" }, claims)) return false;
            setStatus(msg("imported", { count: claims.length, name: file.name }));
            return true;
          },
        }) || byId("learn-review").addEventListener("close", resolve, { once: true }));
      }
    } finally { importing = false; renderKnowledge(); }
  }

  // ── Knowledge pane ──
  function fillMdSlots(root, slots) {
    for (const node of root.querySelectorAll?.("[data-md-slot]") || []) {
      const entry = slots.get(node.dataset.mdSlot);
      if (entry) node.replaceWith(U().md(entry.text, entry.className));
    }
  }

  function propData(g, p, mdSlots) {
    const slot = String(mdSlots.size);
    mdSlots.set(slot, { text: p.text, className: "learn-prop-text" });
    const chains = g.chains
      .filter(c => c.conclusion === p.id)
      .map(c => c.premises.map(x => g.props.find(q => q.id === x)?.text || "?").join(" + "));
    return { id: p.id, focus: p.id === focusProp, picked: picked.has(p.id), slot, chains };
  }

  function matches(p) { return !query || p.text.toLowerCase().includes(query.toLowerCase()); }

  function handleAction([action, id], event) {
    const g = L.getGraph();
    if (action === "pick") {
      if (event.target.checked) picked.add(id); else picked.delete(id);
      renderPickBar();
    } else if (action === "editProp") {
      const p = g.props.find(x => x.id === id);
      if (!p) return;
      const t = prompt(msg("editNotePrompt"), p.text);
      if (t && L.editProp(id, t)) renderKnowledge();
    } else if (action === "deleteProp") {
      if (confirm(msg("deleteNoteConfirm"))) { L.deleteProp(id); picked.delete(id); renderKnowledge(); }
    } else if (action === "pickSource") {
      g.props.filter(p => p.sources.includes(id) && matches(p)).forEach(p => picked.add(p.id));
      renderKnowledge();
    } else if (action === "openLesson") {
      window.PlannerNav?.open("study");
      window.Learn.showTab("sessions");
      window.Learn.open(id);
    } else if (action === "folderSource") {
      const s = g.sources.find(x => x.id === id);
      if (!s) return;
      const f = prompt(msg("folderPrompt", { title: s.title }), s.folder);
      if (f !== null) { L.setSourceFolder(id, f); renderKnowledge(); }
    } else if (action === "deleteSource") {
      const s = g.sources.find(x => x.id === id);
      if (s && confirm(msg("deleteSourceConfirm", { title: s.title }))) { L.deleteSource(id); renderKnowledge(); }
    }
  }

  function renderList(box) {
    const g = L.getGraph();
    const mdSlots = new Map();
    const grouped = new Map();
    for (const s of g.sources) {
      const f = s.folder || "No folder";
      if (!grouped.has(f)) grouped.set(f, []);
      grouped.get(f).push(s);
    }
    const folders = [];
    for (const [name, sources] of [...grouped].sort((a, b) => a[0] === "No folder" ? 1 : b[0] === "No folder" ? -1 : a[0].localeCompare(b[0]))) {
      const shown = [];
      for (const s of sources) {
        const props = g.props.filter(p => p.sources.includes(s.id) && matches(p));
        if (query && !props.length) continue;
        shown.push({
          id: s.id, kind: s.kind, ref: s.ref, title: s.title,
          open: !!query || g.sources.length <= 6 || props.some(p => p.id === focusProp),
          confusions: s.confusions || [],
          props: props.map(p => propData(g, p, mdSlots)),
        });
      }
      if (shown.length) folders.push({ name, sources: shown });
    }
    replace(box, page("knowledgeList", { folders, hasProps: g.props.length > 0 }), handleAction);
    fillMdSlots(box, mdSlots);
  }

  function renderGraph(box) {
    const g = L.getGraph();
    const props = g.props.filter(matches).slice(-400);
    if (!props.length) {
      replace(box, page("knowledgeGraph", { nodes: [] }), () => {});
      return;
    }
    const ids = new Set(props.map(p => p.id));
    const chains = g.chains.filter(c => ids.has(c.conclusion));
    const width = Math.max(640, Math.min(1400, 120 * Math.sqrt(props.length) * 2));
    const height = Math.round(width * 0.62);
    const { pts, edges } = L.graphLayout(props, chains, width, height);
    const sourceIndex = new Map(g.sources.map((s, i) => [s.id, i]));
    const data = {
      width, height,
      edges: edges.map(([a, b]) => ({ x1: pts[a].x, y1: pts[a].y, x2: pts[b].x, y2: pts[b].y })),
      nodes: props.map((p, i) => ({
        id: p.id, x: pts[i].x, y: pts[i].y, text: p.text,
        picked: picked.has(p.id), hue: (sourceIndex.get(p.sources[0]) || 0) % 6,
      })),
    };
    const showProp = id => {
      const p = props.find(x => x.id === id);
      const detail = box.querySelector?.(".learn-graph-detail");
      if (!p || !detail) return;
      focusProp = p.id;
      const mdSlots = new Map();
      replace(detail, page("knowledgeProp", { prop: propData(g, p, mdSlots) }), handleAction);
      fillMdSlots(detail, mdSlots);
    };
    replace(box, page("knowledgeGraph", data), ([action, id], event) => {
      if (action === "node") showProp(id);
      else if (action === "nodeKey") { if (event.key === "Enter") showProp(id); }
    });
  }

  function renderPickBar() {
    const bar = byId("knowledge-pick");
    if (!bar) return;
    bar.hidden = !picked.size;
    if (!picked.size) return;
    const text = () => L.propsText([...picked]);
    draw(bar, page("knowledgePick", { count: picked.size }), ([action]) => {
      if (action === "teach") window.Learn.startFromMaterial({ kind: "teach", text: text(), goal: say("teachGoal") });
      else if (action === "practice") window.Learn.startFromMaterial({ kind: "practice", text: text(), goal: say("practiceGoal") });
      else if (action === "clear") { picked.clear(); renderKnowledge(); }
    });
  }

  function renderKnowledge() {
    const box = byId("knowledge-body");
    if (!box) return;
    const g = L.getGraph();
    query = String(byId("notebooks-search").value).trim();
    byId("notes-lesson-count").textContent = msg("countBadge", { count: g.props.filter(matches).length });
    if (byId("learn-pane-knowledge").hidden) return;
    picked = new Set([...picked].filter(id => g.props.some(p => p.id === id)));
    byId("knowledge-counts").textContent = msg("countLine", { count: g.props.length });
    for (const b of document.querySelectorAll("[data-kview]")) b.classList.toggle("is-on", b.dataset.kview === view);
    if (view === "graph") renderGraph(box); else renderList(box);
    renderPickBar();
  }

  function init() {
    if (!byId("knowledge-body")) return;
    for (const b of document.querySelectorAll("[data-kview]")) b.addEventListener("click", () => { view = b.dataset.kview; renderKnowledge(); });
    const input = byId("knowledge-file");
    byId("knowledge-import").addEventListener("click", () => input.click());
    input.addEventListener("change", () => { const files = [...input.files]; input.value = ""; void importFiles(files); });
    const drop = byId("learn-pane-knowledge");
    drop.addEventListener("dragover", e => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); drop.classList.add("is-drop"); } });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-drop"));
    drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("is-drop"); void importFiles(e.dataTransfer.files); });
    byId("learn-review-form").addEventListener("submit", saveReview);
    byId("learn-review-cancel").addEventListener("click", () => { reviewing = null; byId("learn-review").close(); });
    // Older per-section Study notes join the graph once, as section sources.
    try {
      if (!BSDStore.getItem("bsd_learn_notes_migrated_v1")) {
        const old = JSON.parse(BSDStore.getItem("bsd_study_notes_v1")) || {};
        for (const [key, entry] of Object.entries(old)) {
          const [, code, section] = key.split("/");
          if (!entry?.claims?.length) continue;
          const c = window.BUET_STUDY?.L2T2?.find(x => x.code === code);
          const t = c?.topics.find(x => x.section === section);
          const added = L.addClaims({ kind: "section", ref: "section:" + code + "/" + section, title: code + " " + section + (t ? " " + t.title : ""), folder: code, section: code + "/" + section, confusions: entry.confusions || [] },
            entry.claims.map(x => ({ text: x.text, from: x.from || [] })));
          if (!added) throw new Error("not saved"); // no flag, so the next launch tries again
        }
        BSDStore.setItem("bsd_learn_notes_migrated_v1", "true");
      }
    } catch { /* nothing to migrate, or no room yet */ }
    document.addEventListener("planner:backup-restored", () => renderKnowledge());
  }

  window.LearnKnowledge = { render: renderKnowledge, review, reviewedClaims };
  init();
})();
