/* Use your own AI: the student's own Claude, ChatGPT or Antigravity can add and change classes, tests
   and deadlines. The server holds a small readable copy and a queue of changes; this device applies the
   queue and sends the copy. Off until the student turns it on.
   - PlannerAI.prepare is called by applyAssistantEdits (app.js), which saves the records and the log together.
     A change id already in the log is never applied again, so two devices or a lost reply can't double it.
   - A delete waits here until the student presses Delete. */
(function () {
  "use strict";
  const LOG = "bsd_ai_log_v1"; // synced, left out of JSON exports
  const core = window.PlannerBlood;
  const { ask, draw, replace, create } = window.PlannerView;
  const page = (part, data) => ask("connector", { part, ...data });
  const msg = (key, data) => page("aiMessage", { key, ...data });
  const ID = /^[\w-]{1,100}$/;

  function readLog() {
    try { const log = JSON.parse(BSDStore.getItem(LOG)); return Array.isArray(log) ? log : []; } catch { return []; }
  }
  const logWrite = entries => ({ key: LOG, before: BSDStore.getItem(LOG), after: JSON.stringify(entries.slice(0, 100)) });

  function undoEntry(snapshot, id) {
    const log = readLog(), entry = log.find(x => x.id === id);
    if (!entry?.undo || entry.undone) throw new Error(msg("cantUndo"));
    if (entry.sem !== snapshot.sem) throw new Error(msg("switchSem"));
    const draft = core.records(core.undo_changes, { draft: snapshot, undo: entry.undo });
    if (!draft) throw new Error(msg("changedAgain"));
    entry.undone = true;
    return { draft, log: logWrite(log), entry };
  }

  function prepare(snapshot, remote, env) {
    if (remote.undo) return undoEntry(snapshot, remote.undo);
    if (remote.ids) { // the AI names records by id, and old records may have none
      const draft = structuredClone(snapshot);
      const bare = ["routine", "events", "assignments"].flatMap(field => draft[field].filter(row => !row.id));
      for (const row of bare) row.id = env.uid();
      return bare.length ? { draft } : undefined;
    }
    const { change } = remote, log = readLog();
    if (log.some(entry => entry.id === change.id)) return;
    const entry = { id: change.id, app: change.app, sem: change.sem, receipt: change.receipt, time: Date.now() };
    let draft = snapshot;
    if (remote.keep) entry.kept = true;
    else try {
      if (change.sem !== snapshot.sem) throw new Error(msg("otherSem"));
      const result = window.PlannerActions.apply(snapshot, snapshot.changes, change.actions,
        { ...env, uid: window.PlannerActions.changeIds(change.id), confirmDelete: remote.confirmed === true });
      draft = result.draft;
      entry.receipt = result.receipt.join("; ");
      entry.undo = core.records(core.record_changes, { before: snapshot, after: draft });
    } catch (error) { entry.error = error.message; }
    return { draft, log: logWrite([entry, ...log]), entry };
  }

  // Only these fields leave the device, and the server refuses any other.
  function buildCopy({ sem, courses, routine, events, assignments }) {
    return core.records(core.ai_copy, { sem, courses, routine, events, assignments,
      changes: window.PlannerTools.getBackup().changes, dates: window.TermCalendar?.saved()[sem] });
  }

  const baseUrl = () => (window.PLANNER_WEB ? location.origin : "https://workspace.bueteee.workers.dev");
  const addressFor = access => baseUrl() + (access === "planner" ? "/mcp" : "/study");
  let connectorState = () => ({ signedIn: false, syncing: false, on: false, status: "" });
  let setConnectorEnabled = async () => {};
  let refreshConnector = async () => {};

  window.PlannerAI = Object.freeze({
    prepare,
    buildCopy,
    baseUrl,
    addressFor,
    state: () => connectorState(),
    setEnabled: enabled => setConnectorEnabled(enabled),
    refresh: () => refreshConnector(),
  });

  const card = document.getElementById("ai-connector"), account = window.PlannerAccount;
  if (!card) return;
  const $ = id => document.getElementById("ai-" + id);
  function address(prefix, path) {
    const field = $(prefix + "address"), status = $(prefix + "status"), copy = $(prefix + "copy");
    if (field) field.textContent = baseUrl() + path;
    copy?.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(field.textContent); if (status) status.textContent = msg("copied"); }
      catch { if (status) status.textContent = msg("copyManual"); }
    });
  }
  address("study-", "/study");
  if (!account) return;
  const DEVICE = "planner:ai-device"; // this browser only: not a planner key, so never synced
  let device;
  try { device = localStorage.getItem(DEVICE); } catch { /* one for this visit */ }
  if (!ID.test(device || "")) {
    device = crypto.randomUUID();
    try { localStorage.setItem(DEVICE, device); } catch { /* one for this visit */ }
  }
  let planner, on = false, busy = false, sent = "", timer;
  let asking = [], news = [], problem = "";
  let session = 0; // goes up at every sign-in and sign-out, so a running exchange never continues in another account
  document.addEventListener("planner:account-session", () => { session++; sent = ""; });
  document.addEventListener("planner:assistant-data", event => { planner = event.detail; });
  const edit = remote => planner.apply(planner.snapshot().sem, [], remote);

  // ── the box shown on every page ──
  const box = create(["div", { class: "ai-box", role: "status", hidden: true }, []]);
  document.body.append(box);
  function show() {
    const undoIds = news.filter(entry => entry.undo).map(entry => entry.id);
    const tree = page("aiBox", {
      asking: asking.map(c => ({ id: c.id, app: c.app, receipt: c.receipt })),
      news: news.map(e => ({ id: e.id, app: e.app, receipt: e.receipt, error: e.error || "", undoable: !!e.undo })),
      problem,
    });
    replace(box, tree, ([action, id]) => {
      if (action === "confirm" || action === "keep") {
        const change = asking.find(c => c.id === id);
        if (change) answer(change, action === "confirm" ? { change, confirmed: true } : { change, keep: true });
      } else if (action === "undoNews") undo(undoIds);
      else if (action === "closeNews") { news = []; show(); }
      else if (action === "closeProblem") { problem = ""; show(); }
    });
    box.hidden = !tree.length;
    history();
  }
  function answer(change, remote) {
    try {
      const entry = edit(remote);
      asking = asking.filter(x => x.id !== change.id);
      if (entry && !entry.kept) news = [entry];
    } catch (error) { problem = error.message; }
    show();
    void run();
  }
  // Newest first, so a later change to the same record is taken back before the earlier one.
  function undo(ids) {
    try {
      for (const id of ids) edit({ undo: id });
      news = [];
    } catch (error) { problem = error.message; }
    show();
  }

  // ── collect, apply, send ──
  async function upload(current) {
    edit({ ids: true });
    const copy = buildCopy(planner.snapshot()), text = JSON.stringify(copy);
    if (text === sent) return;
    await account.aiRequest("PUT", "/copy", copy);
    if (current()) sent = text;
  }
  async function run() {
    if (busy || !on || !planner || document.visibilityState !== "visible" || !account.syncing()) return;
    if (BSDStore.status().problem) return; // this tab cannot save, so another one collects the changes
    busy = true;
    const started = session, current = () => session === started;
    try {
      const rev = await account.syncForAI();
      if (!current()) return;
      if (rev === undefined || rev === null || BSDStore.status().problem) return;
      const { changes } = await account.aiRequest("POST", "/claim", { device, rev });
      if (!current()) return;
      const seen = new Set(readLog().map(entry => entry.id));
      asking = changes.filter(change => change.needsConfirm && !seen.has(change.id));
      const fresh = changes.filter(change => !change.needsConfirm).map(change => edit({ change })).filter(Boolean);
      if (fresh.length) news = [...fresh.reverse(), ...news];
      show();
      // Only what the synced copy now holds may leave the queue.
      const waiting = new Set(asking.map(change => change.id));
      const ids = changes.map(change => change.id).filter(id => !waiting.has(id));
      if (fresh.length && typeof await account.syncForAI() !== "number") return;
      if (!current()) return;
      if (ids.length) await account.aiRequest("POST", "/ack", { device, ids });
      if (current()) await upload(current);
    } catch (error) {
      if (error.status === 409) void refresh(false); // switched off on another device, or another sync came first
      else $("status").textContent = error.message;
    } finally { busy = false; }
  }

  // ── Settings ──
  function history() {
    const entries = readLog().slice(0, 20).map(e => ({
      id: e.id, app: e.app, receipt: e.receipt, error: e.error || "",
      kept: !!e.kept, undone: !!e.undone, undoable: !!e.undo,
    }));
    draw($("history"), page("aiHistory", { entries }), ([action, id]) => {
      if (action === "undo") undo([id]);
    });
  }
  function notifyState() {
    document.dispatchEvent(new CustomEvent("planner:ai-connector-state", { detail: connectorState() }));
  }
  async function refresh(again) {
    $("planner").hidden = !account.signedIn();
    if ($("planner").hidden) { on = false; asking = []; news = []; sent = ""; show(); notifyState(); return; }
    const ready = account.syncing();
    try {
      const state = await account.aiRequest("GET");
      on = state.on;
      $("status").textContent = on ? "" : ready ? "" : msg("turnOnSync");
      draw($("apps"), page("aiApps", { apps: state.apps.map(a => ({ id: a.id, name: a.name })) }), ([action, id]) => {
        if (action === "disconnect") void change("DELETE", "/apps/" + id);
      });
    } catch (error) { $("status").textContent = error.message; }
    if (!on) { asking = []; sent = ""; }
    $("switch").checked = on;
    $("switch").disabled = !on && !ready;
    $("setup").hidden = !on;
    show();
    notifyState();
    if (again !== false) void run();
  }
  async function change(method, path) {
    $("switch").disabled = true;
    let failed = "";
    try { await account.aiRequest(method, path); } catch (error) { failed = error.message; }
    await refresh();
    if (failed) { $("status").textContent = failed; notifyState(); }
    return failed;
  }
  connectorState = () => ({ signedIn: Boolean(account.signedIn()), syncing: Boolean(account.syncing()), on, status: $("status")?.textContent || "" });
  setConnectorEnabled = enabled => change(enabled ? "POST" : "DELETE");
  refreshConnector = () => refresh(false);
  $("switch").addEventListener("change", event => change(event.target.checked ? "POST" : "DELETE"));
  address("", "/mcp");
  for (const name of ["planner:account-session", "planner:sync-state"]) document.addEventListener(name, refresh);
  document.addEventListener("planner:view", event => { if (event.detail === "settings") void refresh(); });
  document.addEventListener("planner:store-change", () => { clearTimeout(timer); if (on) timer = setTimeout(run, 5000); });
  document.addEventListener("visibilitychange", run);
  window.addEventListener("focus", run);
  setInterval(run, 60000);
  void refresh();
})();
