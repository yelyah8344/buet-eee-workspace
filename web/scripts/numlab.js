(function () {
  "use strict";
  const { numeric, el, editor, textDownload, download } = window.ProgrammingLabs;
  const byId = id => document.getElementById("num-" + id);
  const examples = {
    "RC step response": { code: `R = 1000;
C = 10e-6;
H = tf(1, [R*C 1]);
close all
step(H, linspace(0, .05, 300))
title('RC step response'); ylabel('Voltage (V)');` },
    "Second-order low-pass Bode plot": { code: `w0 = 2*pi*1000;
Q = 0.707;
H = tf(w0^2, [1 w0/Q w0^2]);
close all
bode(H)` },
    "Node-voltage matrix": { code: `% Conductance matrix (S) and injected node currents (A)
A = [0.003 -0.001; -0.001 0.005];
b = [0.010; 0.004];
v = A\\b
residual = A*v - b` },
    "FFT of a noisy sine": { code: `fs = 1024; N = 1024;
t = (0:N-1)/fs;
y = sin(2*pi*80*t) + 0.2*randn(1,N);
Y = fft(y);
f = (0:N/2-1)*fs/N;
close all
plot(f, abs(Y(1:N/2))*2/N);
title('Single-sided spectrum'); xlabel('Frequency (Hz)'); ylabel('Amplitude');
grid on` },
    "RLC transient with ode45": { code: `R = 12; L = .05; C = 100e-6;
f = @(t,y) [y(2)/C; (1 - y(1) - R*y(2))/L];
[t,y] = ode45(f, [0 .05], [0; 0]);
close all
plot(t, y(:,1), 'b-o');
title('Series RLC step'); xlabel('Time (s)'); ylabel('Capacitor voltage (V)');
grid on` },
    "Polynomial fit": { code: `x = 0:5;
y = [1 1.7 3.9 7.1 12.4 18.2];
p = polyfit(x, y, 2)
xx = linspace(0, 5, 200);
close all
plot(x, y, 'ro', xx, polyval(p,xx), 'b-');
legend('Samples','Quadratic fit');
xlabel('x'); ylabel('y');
grid on` }
  };
  const pagesTool = (op, input) => window.PlannerBlood.ask("pages_tool", op, input);
  let ruler;
  function renderFigure(canvas, { grid, axes }, space) {
    if (!canvas.clientWidth) return;
    const widths = {};
    for (const [index, axis] of Object.entries(axes)) {
      if (!axis.legend?.length) continue;
      ruler ??= document.createElement("canvas").getContext("2d");
      ruler.font = "11px system-ui";
      widths[index] = axis.legend.map(label => ruler.measureText(label).width);
    }
    window.PlannerPlots.replay(canvas, { kind: "numlab", grid, axes }, {
      space, widths, dark: document.documentElement.dataset.theme === "dark",
    });
  }

  // Splits a script into [kind, text] runs that join back to the exact source.
  function highlight(code) {
    let at = 0;
    return pagesTool("colours", { code }).map(([kind, length]) => [kind, code.slice(at, at += length)]);
  }

  // The Windows app saves only names made of these characters (is_valid_script_filename in lib.rs).
  const exportName = name => (name.replace(/\.m$/i, "").replace(/[^\p{Alphabetic}\p{N}_ -]/gu, "_") || "script") + ".m";

  // The %% section that holds a character position. `line` counts the lines above it.
  function sectionAt(code, position) {
    const starts = pagesTool("sections", { code });
    const index = starts.findLastIndex(start => start <= position);
    const start = starts[index];
    return { start, end: starts[index + 1] ?? code.length, line: code.slice(0, start).split("\n").length - 1, starts };
  }

  // Section title, then columns. A column with one entry is a large button. [action, label, icon, opens a menu]
  const strips = {
    Home: [
      ["File", [["new", "New Script", "script"]], [["openMenu", "Open", "folder", true]], [["save", "Save", "save"]],
        [["importFile", "Open from Computer", "import"], ["exportFile", "Export .m File", "export"], ["findFiles", "Find Files", "search"]]],
      ["Variable", [["newVariable", "New Variable", "newvar"]],
        [["openVariable", "Open Variable", "grid", true], ["clearWorkspace", "Clear Workspace", "clear", true]]],
      ["Code", [["examples", "Examples", "star", true]], [["runTime", "Run and Time", "timer"], ["clearCommands", "Clear Commands", "clear", true]]],
      ["Environment", [["layout", "Layout", "layout", true]], [["settings", "Settings", "gear"]]],
      ["Resources", [["help", "Help", "help"]]]
    ],
    Plots: [
      ["Selection", []],
      ["Plots", ...["plot", "bar", "semilogx", "semilogy", "loglog", "stem"].map(kind => [["plot:" + kind, kind, ["plot", "bar", "stem"].includes(kind) ? kind : "log"]])],
      ["Options", []]
    ],
    Editor: [
      ["File", [["new", "New", "script"]], [["openMenu", "Open", "folder", true]], [["saveMenu", "Save", "save", true]]],
      ["Navigate", [["goTo", "Go To", "goto"]], [["find", "Find", "search"]]],
      ["Code", [["comment", "Comment", "comment"], ["uncomment", "Uncomment", "uncomment"]], [["indent", "Indent", "indent"], ["outdent", "Decrease Indent", "outdent"]]],
      ["Section", [["runSection", "Run Section", "section"]],
        [["sectionBreak", "Section Break", "break"], ["runAdvance", "Run and Advance", "advance"], ["runToEnd", "Run to End", "toend"]]],
      ["Run", [["run", "Run", "run"]], [["stop", "Stop", "stop"]]]
    ]
  };
  const shortcuts = [
    ["F5", "run", "Run the script"], ["Shift+F5", "stop", "Stop the run"],
    ["Ctrl+Enter", "runSection", "Run the current section"], ["Ctrl+Shift+Enter", "runAdvance", "Run the section and advance"],
    ["F9", "evaluate", "Run the selected code"], ["Ctrl+Alt+Enter", "sectionBreak", "Insert a section break"],
    ["Ctrl+ArrowUp", "previousSection", "Go to the previous section"], ["Ctrl+ArrowDown", "nextSection", "Go to the next section"],
    ["Ctrl+N", "new", "New script"], ["Ctrl+O", "importFile", "Open a file from this computer"], ["Ctrl+S", "save", "Save"],
    ["Ctrl+W", "closeFile", "Close the file"], ["Ctrl+G", "goTo", "Go to a line"],
    ["Ctrl+F", "find", "Find and replace"], ["Ctrl+H", "find", ""], ["F3", "findNext", "Find next"], ["Shift+F3", "findPrevious", "Find previous"],
    ["Ctrl+R", "comment", "Comment lines"], ["Ctrl+Shift+R", "uncomment", "Uncomment lines"],
    ["Ctrl+]", "indent", "Increase indent"], ["Ctrl+[", "outdent", "Decrease indent"], ["Ctrl+Shift+C", "duplicate", "Duplicate the line"],
    ["Ctrl+Shift+ ", "search", "Search toolstrip actions"]
  ];
  const editorOnly = new Set(["evaluate", "previousSection", "nextSection", "comment", "uncomment", "indent", "outdent", "duplicate", "sectionBreak"]);

  let readyView = false;
  function init() {
    const panel = byId("panel");
    if (!panel) return;
    const { ask: askView, draw: drawView, create: createView, mount: mountView } = window.PlannerView;
    const screen = (part, data) => askView("numlab", { part, ...data });
    const msg = (key, data) => screen("message", { key, ...data });
    const log = byId("output"), consoleBox = byId("console"), prompt = byId("command"), marker = prompt.previousElementSibling;
    const status = byId("status"), progress = byId("progress"), canvas = byId("canvas");
    const pane = name => panel.querySelector(`[data-nl-pane="${name}"]`);
    const say = text => { byId("file-status").textContent = text; };
    const fileName = name => /\.m$/i.test(name) ? name : name + ".m";

    /* Menus */
    let shown;
    function closeMenu() {
      shown?.box.remove();
      shown?.anchor.removeAttribute("aria-expanded");
      shown = null;
    }
    function menu(anchor, items, focus = true) {
      const again = focus && shown?.anchor === anchor;
      closeMenu();
      if (again || !items.length) return;
      const tree = screen("menu", {
        items: items.map(([label, run, checked], index) => ({
          label, index, isTitle: !run, hasCheck: checked !== undefined, checked: !!checked
        }))
      });
      const box = mountView(panel, tree, ([action, index]) => {
        if (action !== "pick") return;
        const run = items[Number(index)]?.[1];
        closeMenu();
        run?.();
      });
      box.onkeydown = event => {
        const all = [...box.querySelectorAll("button")], at = all.indexOf(document.activeElement);
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
        } else if (event.key === "Escape") { event.stopPropagation(); closeMenu(); anchor.focus(); }
        else if (event.key === "Tab") closeMenu();
      };
      const from = anchor.getBoundingClientRect(), base = panel.getBoundingClientRect();
      box.style.left = Math.max(0, Math.min(from.left - base.left, base.width - box.offsetWidth - 4)) + "px";
      box.style.top = Math.max(0, Math.min(from.bottom - base.top, base.height - box.offsetHeight - 4)) + "px";
      anchor.setAttribute("aria-expanded", "true");
      shown = { box, anchor };
      if (focus) box.querySelector("button")?.focus();
    }
    document.addEventListener("pointerdown", event => {
      if (shown && !shown.box.contains(event.target) && !shown.anchor.contains(event.target)) closeMenu();
    });

    /* Saved files and open documents */
    const docs = [];
    let doc = null, fileChoice = null;
    function library() {
      try { return numeric.getBackup(); }
      catch (error) { say(error.message); return null; }
    }
    function update(change) {
      const state = library();
      if (!state) return false;
      try { change(state); numeric.restoreBackup(state); return true; }
      catch (error) {
        say(error.name === "QuotaExceededError" ? msg("quotaFull") : error.message);
        return false;
      }
    }
    const dirty = item => item.code.value !== item.baseline;
    const freeNumber = () => { let n = 1; while (docs.some(item => item.name === null && item.number === n)) n++; return n; };
    const title = item => item.name === null ? "Untitled" + (item.number > 1 ? item.number : "") + ".m" : fileName(item.name);
    function showTabs() {
      const view = screen("docTabs", {
        docs: docs.map(item => ({ label: title(item), dirty: dirty(item), active: item === doc })),
        activeTitle: doc ? title(doc) : ""
      });
      drawView(byId("doc-tabs"), view.tabs, ([action, index]) => {
        if (action === "new") actions.new();
        else if (action === "select") activate(docs[Number(index)]);
        else if (action === "close") closeFile(docs[Number(index)]);
      });
      byId("editor-title").textContent = view.editorTitle;
      byId("path-file").textContent = view.pathFile;
    }
    function paint(item) {
      // shortcut: scripts over 60,000 characters stay uncolored, color only visible lines if students write longer ones.
      const plain = item.code.value.length > 60000;
      item.box.classList.toggle("nl-plain", plain);
      item.colors.replaceChildren(...plain ? [] : highlight(item.code.value).map(([kind, text]) => kind ? el("span", text, "nl-" + kind + (/^%%(\s|$)/.test(text) ? " nl-heading" : "")) : text), "\n");
    }
    function changed(item) {
      item.edit.sync();
      paint(item);
      if (item === doc) position();
      const text = title(item) + (dirty(item) ? "*" : "");
      const label = byId("doc-tabs").children[docs.indexOf(item)]?.firstChild;
      if (label && label.textContent !== text) label.textContent = text;
    }
    function position() {
      if (!doc) { byId("position").textContent = screen("position", { hasDoc: false }); return; }
      const before = doc.code.value.slice(0, doc.code.selectionStart).split("\n");
      const { start, end, line } = sectionAt(doc.code.value, doc.code.selectionStart);
      doc.box.style.setProperty("--from", line);
      doc.box.style.setProperty("--rows", /^\s*%%(\s|$)/m.test(doc.code.value) ? doc.code.value.slice(start, end).replace(/\n$/, "").split("\n").length : 0);
      byId("position").textContent = screen("position", { hasDoc: true, line: before.length, col: before.at(-1).length + 1 });
    }
    function createDoc(name, code) {
      const box = el("div", undefined, "nl-doc"), gutter = el("pre", undefined, "nl-lines"), body = el("div", undefined, "nl-code");
      const colors = el("pre"), area = el("textarea");
      gutter.setAttribute("aria-hidden", "true");
      colors.setAttribute("aria-hidden", "true");
      Object.assign(area, { spellcheck: false, autocapitalize: "off", autocomplete: "off", wrap: "off", value: code });
      area.setAttribute("aria-label", "Script editor");
      body.append(colors, area);
      box.append(gutter, body);
      byId("docs").append(box);
      const item = { name, number: name === null ? freeNumber() : 0, baseline: name === null ? "" : code, box, colors, code: area };
      item.edit = editor(area, gutter);
      area.addEventListener("input", () => changed(item));
      area.addEventListener("scroll", () => { colors.scrollTop = area.scrollTop; colors.scrollLeft = area.scrollLeft; });
      // The shared Tab handler edits without an input event.
      area.addEventListener("keydown", event => { if (event.key === "Tab") changed(item); });
      for (const type of ["keyup", "click", "focus"]) area.addEventListener(type, position);
      docs.push(item);
      paint(item);
      return item;
    }
    function activate(item) {
      doc = item;
      for (const other of docs) other.box.hidden = other !== item;
      showTabs();
      position();
      layout();
      if (!item) return;
      item.edit.sync();
      showStrip("Editor");
      const name = item.name;
      if (library()?.lastOpen !== name) update(state => { state.lastOpen = name; });
    }
    function openFile(name) {
      const open = docs.find(item => item.name === name);
      const file = library()?.scripts.find(item => item.name === name);
      if (open) activate(open);
      else if (file) activate(createDoc(name, file.code));
      doc?.code.focus();
    }
    function openDraft(code) { activate(createDoc(null, code)); doc.code.focus(); }
    function dropDoc(item) {
      const index = docs.indexOf(item);
      docs.splice(index, 1);
      item.box.remove();
      if (doc === item) activate(docs[Math.min(index, docs.length - 1)] ?? null);
      else showTabs();
    }
    function closeFile(item = doc) {
      if (item && (!dirty(item) || confirm(msg("closeUnsaved", { name: title(item) })))) dropDoc(item);
    }
    function askName(question, value) {
      const name = window.prompt(question, value)?.trim().replace(/\.m$/i, "");
      return name || null;
    }
    function saveFile(item = doc, as = false) {
      if (!item) return false;
      const name = !as && item.name !== null ? item.name : askName("Save file as", item.name ?? title(item));
      if (!name) return false;
      if (name !== item.name && library()?.scripts.some(file => file.name === name)) { say(msg("nameExists")); return false; }
      return storeFile(item, name);
    }
    function storeFile(item, name) {
      const code = item.code.value;
      const saved = update(state => {
        const entry = { name, code, updated: Date.now() }, index = state.scripts.findIndex(file => file.name === name);
        if (index < 0) state.scripts.push(entry); else state.scripts[index] = entry;
        if (item === doc) state.lastOpen = name;
      });
      if (!saved) return false;
      Object.assign(item, { name, baseline: code });
      showTabs(); showFiles();
      say(msg("saved", { name: fileName(name) }));
      return true;
    }
    function renameFile(name) {
      const next = askName("Rename file", name);
      if (!next || next === name) return;
      if (library()?.scripts.some(file => file.name === next)) { say(msg("nameExists")); return; }
      if (!update(state => {
        state.scripts.find(file => file.name === name).name = next;
        if (state.lastOpen === name) state.lastOpen = next;
      })) return;
      const open = docs.find(item => item.name === name);
      if (open) open.name = next;
      fileChoice = next;
      showTabs(); showFiles();
    }
    function deleteFile(name) {
      if (!confirm(msg("deleteConfirm", { name: fileName(name) }))) return;
      if (!update(state => {
        state.scripts = state.scripts.filter(file => file.name !== name);
        if (state.lastOpen === name) state.lastOpen = null;
      })) return;
      const open = docs.find(item => item.name === name);
      if (open) dropDoc(open);
      fileChoice = null;
      showFiles();
      say(msg("deleted", { name: fileName(name) }));
    }
    function exportFile(name = doc?.name, code = doc?.code.value) {
      if (code !== undefined) textDownload(exportName(name ?? "script"), code);
    }
    const fileActions = name => [
      ["Open", () => openFile(name)], ["Rename", () => renameFile(name)], ["Delete", () => deleteFile(name)],
      ["Export .m File", () => { const file = library()?.scripts.find(item => item.name === name); if (file) exportFile(name, file.code); }]
    ];
    const filesBox = byId("files");
    function selectFileRow(name) {
      fileChoice = name;
      for (const other of filesBox.querySelectorAll("[data-nl-file]")) other.setAttribute("aria-pressed", String(other.dataset.nlFile === name));
    }
    filesBox.addEventListener("click", event => {
      const row = event.target.closest("[data-nl-file]");
      if (!row) return;
      selectFileRow(row.dataset.nlFile);
      if (event.detail === 0 || event.pointerType === "touch") openFile(row.dataset.nlFile);
    });
    filesBox.addEventListener("dblclick", event => {
      const row = event.target.closest("[data-nl-file]");
      if (row) openFile(row.dataset.nlFile);
    });
    filesBox.addEventListener("contextmenu", event => {
      const row = event.target.closest("[data-nl-file]");
      if (!row) return;
      event.preventDefault();
      selectFileRow(row.dataset.nlFile);
      menu(row, fileActions(row.dataset.nlFile));
    });
    function showFiles() {
      const find = byId("find-files").value.trim().toLowerCase();
      const files = (library()?.scripts ?? []).filter(file => (file.name + "\n" + file.code).toLowerCase().includes(find))
        .sort((a, b) => a.name.localeCompare(b.name));
      if (!files.some(file => file.name === fileChoice)) fileChoice = null;
      drawView(filesBox, screen("files", {
        files: files.map(file => ({ name: file.name, displayName: fileName(file.name), selected: file.name === fileChoice })),
        query: find
      }), () => {});
    }
    byId("find-files").oninput = showFiles;
    byId("import").onchange = event => {
      const file = event.target.files[0];
      event.target.value = "";
      if (!file) return;
      if (file.size > 200 * 1024) { say(msg("tooLarge")); return; }
      file.text().then(text => openDraft(text.replace(/\r\n?/g, "\n"))).catch(error => say(error.message));
    };
    document.addEventListener("planner:unsaved-work", event => {
      for (const item of docs.filter(dirty)) event.detail.unsaved.push("your Numeric Lab script " + title(item));
    });
    // Before the app restarts for an update: scripts without a name get a free one.
    document.addEventListener("planner:save-work", event => {
      for (const item of docs.filter(dirty)) {
        let name = item.name;
        for (let n = 1; name === null; n++) {
          const free = "Untitled" + (n > 1 ? n : "");
          if (!library()?.scripts.some(file => file.name === free)) name = free;
        }
        if (!storeFile(item, name)) event.detail.unsaved.push("your Numeric Lab script " + title(item));
      }
    });
    // A restored backup replaces the saved files. Unsaved edits stay open.
    document.addEventListener(numeric.key + "-restored", () => {
      const scripts = library()?.scripts;
      if (!scripts) return;
      for (const item of [...docs]) {
        if (item.name === null) continue;
        const file = scripts.find(file => file.name === item.name), edited = dirty(item);
        if (!file && !edited) dropDoc(item);
        else if (!file) Object.assign(item, { name: null, number: freeNumber(), baseline: "" });
        else {
          if (!edited) item.code.value = file.code;
          item.baseline = file.code;
          changed(item);
        }
      }
      showTabs(); showFiles();
    });

    /* Text editing. execCommand keeps the browser's undo history. */
    function insert(from, to, text) {
      doc.code.focus();
      doc.code.setSelectionRange(from, to);
      if (!document.execCommand(text ? "insertText" : "delete", false, text)) doc.code.setRangeText(text, from, to, "end");
      changed(doc);
    }
    function mapLines(change) {
      if (!doc) return;
      const { value, selectionStart, selectionEnd } = doc.code;
      const from = value.lastIndexOf("\n", selectionStart - 1) + 1;
      const last = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n" ? selectionEnd - 1 : selectionEnd;
      const next = value.indexOf("\n", last), to = next < 0 ? value.length : next;
      const text = value.slice(from, to).split("\n").map(change).join("\n");
      if (text === value.slice(from, to)) return;
      insert(from, to, text);
      doc.code.setSelectionRange(from, from + text.length);
    }
    function jump(offset) {
      if (!doc) return;
      const before = doc.code.value.slice(0, offset).split("\n");
      doc.edit.jump(before.length);
      doc.code.setSelectionRange(offset, offset);
      position();
    }
    const finder = byId("find"), findBox = finder.querySelector("[name=find]"), replaceBox = finder.querySelector("[name=replace]");
    function find(direction = 1) {
      const query = findBox.value.toLowerCase();
      if (!doc || !query) { actions.find(); return false; }
      const text = doc.code.value.toLowerCase();
      let at = direction > 0 ? text.indexOf(query, doc.code.selectionEnd)
        : doc.code.selectionStart > 0 ? text.lastIndexOf(query, doc.code.selectionStart - 1) : -1;
      if (at < 0) at = direction > 0 ? text.indexOf(query) : text.lastIndexOf(query);
      if (at < 0) { say(msg("noMatches")); return false; }
      jump(at);
      doc.code.setSelectionRange(at, at + query.length);
      return true;
    }
    finder.onkeydown = event => {
      if (event.key === "Escape") { finder.hidden = true; doc?.code.focus(); }
      else if (event.key === "Enter" && event.target === findBox) { event.preventDefault(); find(); }
    };
    finder.onclick = event => {
      const kind = event.target.dataset.find;
      if (!kind || !doc) return;
      const query = findBox.value, replacement = replaceBox.value;
      const { value, selectionStart, selectionEnd } = doc.code;
      if (kind === "close") { finder.hidden = true; doc.code.focus(); }
      else if (kind === "next") find();
      else if (kind === "previous") find(-1);
      else if (!query) findBox.focus();
      else if (kind === "replace") {
        if (value.slice(selectionStart, selectionEnd).toLowerCase() === query.toLowerCase()) insert(selectionStart, selectionEnd, replacement);
        find();
      } else {
        const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        const count = value.match(pattern)?.length ?? 0;
        if (count) insert(0, value.length, value.replace(pattern, () => replacement));
        say(msg("replaced", { count }));
      }
    };

    /* Engine */
    let worker, pending, timer, phase = "idle", plots = [], vars = [], currentFigure = 0, openVars = [], currentVar = null;
    let inputRequest, remaining, deadline, started;
    let selected = [];
    const history = [];
    let historyIndex = 0, typed = "";
    const busy = () => ["running", "loading", "input"].includes(phase);
    function append(text) {
      if (text.startsWith("\f")) { log.textContent = ""; text = text.slice(1); }
      log.textContent = (log.textContent + text).slice(-200000);
      consoleBox.scrollTop = consoleBox.scrollHeight;
    }
    function draw() {
      const fig = plots.find(item => item.id === currentFigure);
      if (!fig) return;
      canvas.setAttribute("aria-label", Object.values(fig.axes).map(axis => axis.title || axis.ylabel).filter(Boolean).join(", ") || "Figure " + fig.id);
      renderFigure(canvas, fig, canvas.parentElement.clientHeight);
    }
    function showPlots(next) {
      if (next.length > plots.length) currentFigure = next.at(-1).id;
      plots = next;
      if (!plots.some(fig => fig.id === currentFigure)) currentFigure = plots[0]?.id;
      drawView(byId("figures"), screen("figureTabs", {
        figures: plots.map(fig => ({ id: fig.id, active: fig.id === currentFigure }))
      }), ([action, id]) => {
        const figId = Number(id);
        if (action === "select") { currentFigure = figId; showPlots(plots); }
        else if (action === "close") execute(`close(${figId})`);
      });
      layout();
      draw();
    }
    function showVariables() {
      openVars = openVars.filter(name => vars.some(item => item.name === name));
      if (!openVars.includes(currentVar)) currentVar = openVars.at(-1) ?? null;
      drawView(byId("var-tabs"), screen("varTabs", {
        vars: openVars.map(name => ({ name, active: name === currentVar }))
      }), ([action, name]) => {
        if (action === "select") openVariable(name);
        else if (action === "close") { openVars = openVars.filter(other => other !== name); showVariables(); }
      });
      byId("value").textContent = vars.find(item => item.name === currentVar)?.display ?? "";
      layout();
    }
    function openVariable(name) {
      if (!openVars.includes(name)) openVars.push(name);
      currentVar = name;
      showVariables();
    }
    const varsBox = byId("vars");
    function showSelection(selectionText) {
      panel.querySelector("[data-nl-selection]").textContent = selectionText ?? screen("workspace", { vars: [], selected }).selectionText;
      refresh();
    }
    varsBox.addEventListener("click", event => {
      const btn = event.target.closest("[data-nl-var]");
      if (!btn) return;
      const name = btn.dataset.nlVar, on = selected.includes(name);
      selected = event.ctrlKey || event.metaKey ? (on ? selected.filter(item => item !== name) : [...selected, name]) : [name];
      [...varsBox.rows].forEach((other, i) => other.querySelector("button")?.setAttribute("aria-pressed", String(selected.includes(vars[i].name))));
      showSelection();
      if (event.detail === 0 || event.pointerType === "touch") openVariable(name);
    });
    varsBox.addEventListener("dblclick", event => {
      const btn = event.target.closest("[data-nl-var]");
      if (btn) openVariable(btn.dataset.nlVar);
    });
    varsBox.addEventListener("keydown", event => {
      const btn = event.target.closest("[data-nl-var]");
      if (btn && event.key === "Delete") command("clear " + btn.dataset.nlVar);
    });
    function showWorkspace(next) {
      vars = next;
      selected = selected.filter(name => vars.some(item => item.name === name));
      const view = screen("workspace", {
        vars: vars.map(variable => ({
          name: variable.name,
          preview: window.PlannerBlood.ask("pages_tool", "workspace", { variable }),
          size: variable.size.replace(/ /g, ""),
          className: variable.class,
          selected: selected.includes(variable.name)
        })),
        selected
      });
      drawView(varsBox, view.rows, () => {});
      showSelection(view.selectionText);
      showVariables();
    }
    function refresh() {
      const nodes = [...panel.querySelectorAll("[data-nl]")];
      const view = screen("refresh", { phase, selectedCount: selected.length, names: nodes.map(node => node.dataset.nl) });
      nodes.forEach((node, i) => { node.disabled = view.disabled[i]; });
    }
    function state(next, text) {
      phase = next;
      const view = screen("state", { phase: next, text });
      status.textContent = view.statusText;
      progress.hidden = view.hideProgress;
      prompt.readOnly = view.promptReadOnly;
      panel.classList.toggle("nl-busy", view.busyClass);
      refresh();
    }
    function resetPrompt() {
      prompt.value = inputRequest.draft;
      inputRequest = undefined;
      marker.textContent = ">>";
      prompt.setAttribute("aria-label", "Command");
    }
    function startRunTimer() {
      deadline = performance.now() + remaining;
      timer = setTimeout(() => shutdown(msg("timeLimit")), remaining);
    }
    function shutdown(text) {
      clearTimeout(timer);
      if (inputRequest) { append("\n"); resetPrompt(); }
      worker?.terminate(); worker = null; pending = null;
      showWorkspace([]); showPlots([]);
      state("idle", text);
    }
    function start() {
      if (worker) return;
      state("loading", msg("loading"));
      const current = new Worker("scripts/numlab-worker.js");
      worker = current;
      timer = setTimeout(() => shutdown(msg("loadTimeout")), 30000);
      current.onmessage = ({ data }) => {
        if (current !== worker) return;
        clearTimeout(timer);
        if (data.type === "ready") {
          state("ready", msg("ready"));
          if (pending) { const next = pending; pending = null; execute(...next); }
        } else if (data.type === "load-error") shutdown(data.message);
        else if (data.type === "input-request") {
          remaining = Math.max(0, deadline - performance.now());
          append(data.out + data.prompt);
          inputRequest = { id: data.id, draft: prompt.value };
          prompt.value = "";
          prompt.setAttribute("aria-label", data.prompt.trim() || "Script input");
          marker.textContent = "";
          state("input", msg("waitingInput"));
          prompt.focus();
        } else if (data.type === "result") {
          append(data.out + (data.err ? data.err + "\n" : ""));
          if (started) append(`Elapsed time is ${((performance.now() - started) / 1000).toFixed(6)} seconds.\n`);
          showWorkspace(data.vars); showPlots(data.plots);
          state("ready", data.err ? msg("errorStop") : msg("ready"));
        }
      };
      current.onerror = event => shutdown(event.message || msg("unableStart"));
    }
    function execute(source, offset = 0, timed = false) {
      if (!source.trim() || phase === "running" || phase === "input") return;
      if (!worker || phase === "loading") { pending = [source, offset, timed]; start(); return; }
      started = timed ? performance.now() : 0;
      worker.postMessage({ type: "run", code: source, offset });
      state("running", msg("busy"));
      remaining = Math.min(60, Math.max(1, Number(byId("limit").value) || 10)) * 1000;
      startRunTimer();
    }
    function runDoc(timed) {
      if (!doc || busy()) return;
      if (doc.name !== null && dirty(doc)) saveFile(doc);
      append(">> " + title(doc).replace(/\.m$/i, "") + "\n");
      execute(doc.code.value, 0, timed);
    }
    function runRange(from, to) {
      if (doc && !busy()) execute(doc.code.value.slice(from, to), doc.code.value.slice(0, from).split("\n").length - 1);
    }
    const historyBox = byId("history");
    historyBox.addEventListener("click", event => {
      const row = event.target.closest("[data-nl-hist]");
      if (row && (event.detail === 0 || event.pointerType === "touch")) command(history[Number(row.dataset.nlHist)]);
    });
    historyBox.addEventListener("dblclick", event => {
      const row = event.target.closest("[data-nl-hist]");
      if (row) command(history[Number(row.dataset.nlHist)]);
    });
    function showHistory() {
      drawView(historyBox, screen("history", { items: history }), () => {});
      historyBox.scrollTop = historyBox.scrollHeight;
    }
    function command(text) {
      if (busy()) return;
      append(">> " + text + "\n");
      history.push(text);
      if (history.length > 100) history.shift();
      historyIndex = history.length;
      showHistory();
      // A saved script runs by name, unless a variable has that name.
      const name = text.trim();
      const script = !vars.some(item => item.name === name) && library()?.scripts.find(file => file.name.replace(/\.m$/i, "") === name);
      execute(script ? script.code : text);
    }
    prompt.addEventListener("keydown", event => {
      if (phase === "input") {
        if (event.key === "Enter") {
          event.preventDefault();
          const answer = prompt.value, id = inputRequest.id;
          append(answer + "\n");
          resetPrompt();
          worker.postMessage({ type: "input-response", id, answer });
          state("running", "Busy");
          startRunTimer();
        }
        return;
      }
      if (event.key === "Enter" && !event.ctrlKey && prompt.value.trim() && !busy()) {
        event.preventDefault();
        const text = prompt.value;
        prompt.value = "";
        command(text);
      } else if (!event.ctrlKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
        // Up and Down recall only commands that start with what was typed.
        event.preventDefault();
        if (historyIndex === history.length) typed = prompt.value;
        const step = event.key === "ArrowUp" ? -1 : 1;
        let at = historyIndex + step;
        while (at >= 0 && at < history.length && !history[at].startsWith(typed)) at += step;
        if (at < 0) return;
        historyIndex = Math.min(at, history.length);
        prompt.value = history[historyIndex] ?? typed;
      } else if (event.key === "Escape") { prompt.value = ""; historyIndex = history.length; }
    });
    prompt.addEventListener("input", () => { historyIndex = history.length; });
    consoleBox.addEventListener("click", event => { if (event.target !== prompt && !String(getSelection())) prompt.focus(); });

    /* Layout */
    const panes = { files: true, workspace: true, history: false, command: true };
    const names = { files: "Files", workspace: "Workspace", history: "Command History", command: "Command Window" };
    function layout() {
      const editorTab = byId("strip-tabs").querySelector('[data-nl-strip="Editor"]');
      const view = screen("layout", {
        docs: docs.length, plots: plots.length, openVars: openVars.length, panes,
        editorTabSelected: editorTab.getAttribute("aria-selected") === "true"
      });
      pane("editor").hidden = view.hideEditor;
      pane("figures").hidden = view.hideFigures;
      pane("variables").hidden = view.hideVariables;
      byId("documents").hidden = view.hideDocuments;
      editorTab.hidden = view.hideEditorTab;
      if (view.switchToHome) showStrip("Home");
      for (const name in panes) pane(name).hidden = !panes[name];
      for (const node of panel.querySelectorAll("[data-nl-toggle]")) node.setAttribute("aria-pressed", String(panes[node.dataset.nlToggle]));
      byId("left").hidden = view.hideLeft;
      panel.querySelector('[data-nl-grip="left"]').hidden = view.hideLeftGrip;
      panel.querySelector('[data-nl-grip="command"]').hidden = view.hideCommandGrip;
      panel.classList.toggle("nl-command-only", view.commandOnly);
    }
    const toggle = name => { panes[name] = !panes[name]; layout(); draw(); };
    const toggleView = screen("toggles", {
      items: [["files", "files"], ["workspace", "grid"], ["history", "history"], ["command", "command"]].map(([name, icon]) => ({ name, label: names[name], icon }))
    });
    drawView(byId("side"), toggleView.side, ([action, name]) => { if (action === "toggle") toggle(name); });
    drawView(byId("bottom"), toggleView.bottom, ([action, name]) => { if (action === "toggle") toggle(name); });
    for (const grip of panel.querySelectorAll("[data-nl-grip]")) {
      const side = grip.dataset.nlGrip === "left";
      const target = side ? byId("left") : pane("command");
      const resize = size => {
        const limit = side ? panel.clientWidth * .6 : target.parentElement.clientHeight - 120;
        target.style.flexBasis = Math.max(side ? 140 : 80, Math.min(limit, size)) + "px";
        draw();
      };
      const now = () => side ? target.offsetWidth : target.offsetHeight;
      grip.onpointerdown = event => {
        event.preventDefault();
        grip.setPointerCapture(event.pointerId);
        const from = side ? event.clientX : event.clientY, size = now();
        grip.onpointermove = move => resize(size + (side ? move.clientX - from : from - move.clientY));
        grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; };
      };
      grip.onkeydown = event => {
        const step = side ? { ArrowLeft: -20, ArrowRight: 20 }[event.key] : { ArrowUp: 20, ArrowDown: -20 }[event.key];
        if (step) { event.preventDefault(); event.stopPropagation(); resize(now() + step); }
      };
    }

    /* Actions */
    const showStrip = name => {
      for (const node of byId("strip-tabs").children) {
        const on = node.dataset.nlStrip === name;
        node.setAttribute("aria-selected", String(on));
        node.tabIndex = on ? 0 : -1;
      }
      for (const node of byId("strip").children) node.hidden = node.dataset.nlStrip !== name;
    };
    const openItems = () => [["From this computer", () => actions.importFile()],
      ...(library()?.scripts ?? []).map(file => [fileName(file.name), () => openFile(file.name)])];
    const examplesItems = () => Object.entries(examples).map(([label, item]) => [label, () => openDraft(item.code)]);
    const section = () => sectionAt(doc.code.value, doc.code.selectionStart);
    const actions = {
      new: () => openDraft(""),
      openMenu: anchor => menu(anchor, openItems()),
      save: () => saveFile(),
      saveMenu: anchor => menu(anchor, [["Save", () => saveFile()], ["Save As", () => saveFile(doc, true)], ["Export .m File", () => exportFile()]]),
      closeFile: () => closeFile(),
      importFile: () => byId("import").click(),
      exportFile: () => exportFile(),
      findFiles() {
        const box = byId("find-files");
        if (!panes.files) toggle("files");
        box.hidden = !box.hidden;
        if (box.hidden) { box.value = ""; showFiles(); } else box.focus();
      },
      newVariable() {
        const name = window.prompt("New variable name", "unnamed")?.trim();
        if (!name) return;
        if (/^[A-Za-z]\w*$/.test(name) && !keywords.test(name)) command(name + " = 0;");
        else say(msg("badVarName"));
      },
      openVariable: anchor => menu(anchor, vars.length ? vars.map(item => [item.name, () => openVariable(item.name)]) : [["No variables"]]),
      clearWorkspace: anchor => menu(anchor, [["All Variables", () => command("clear")],
        ...vars.map(item => [item.name, () => command("clear " + item.name)])]),
      examples: anchor => menu(anchor, examplesItems()),
      runTime: () => runDoc(true),
      clearCommands: anchor => menu(anchor, [["Command Window", () => { log.textContent = ""; }],
        ["Command History", () => { history.length = historyIndex = 0; showHistory(); }]]),
      layout: anchor => menu(anchor, [
        ["Two Column (Default)", () => {
          Object.assign(panes, { files: true, workspace: true, history: false, command: true });
          byId("left").style.flexBasis = pane("command").style.flexBasis = "";
          layout(); draw();
        }],
        ["Show"], ...Object.keys(panes).map(name => [names[name], () => toggle(name), panes[name]])]),
      settings: () => byId("settings").showModal(),
      help: () => byId("help").showModal(),
      goTo() {
        const line = doc && parseInt(window.prompt("Go to line", ""), 10);
        if (line > 0) { doc.edit.jump(line); position(); }
      },
      find() {
        if (!doc) return;
        const picked = doc.code.value.slice(doc.code.selectionStart, doc.code.selectionEnd);
        finder.hidden = false;
        if (picked && !picked.includes("\n")) findBox.value = picked;
        findBox.select();
      },
      findNext: () => find(1),
      findPrevious: () => find(-1),
      comment: () => mapLines(line => "% " + line),
      uncomment: () => mapLines(line => line.replace(/^(\s*)% ?/, "$1")),
      indent: () => mapLines(line => line && "    " + line),
      outdent: () => mapLines(line => line.replace(/^(?: {1,4}|\t)/, "")),
      duplicate() {
        if (!doc) return;
        const { value, selectionStart } = doc.code;
        const from = value.lastIndexOf("\n", selectionStart - 1) + 1, next = value.indexOf("\n", selectionStart), to = next < 0 ? value.length : next;
        insert(to, to, "\n" + value.slice(from, to));
      },
      evaluate() {
        const { value, selectionStart, selectionEnd } = doc.code;
        if (selectionStart === selectionEnd || busy()) return;
        append(">> " + value.slice(selectionStart, selectionEnd).trimEnd() + "\n");
        runRange(selectionStart, selectionEnd);
      },
      sectionBreak() {
        if (!doc) return;
        const at = doc.code.value.lastIndexOf("\n", doc.code.selectionStart - 1) + 1;
        insert(at, at, "%% \n");
        doc.code.setSelectionRange(at + 3, at + 3);
      },
      runSection() { if (doc) { const { start, end } = section(); runRange(start, end); } },
      runAdvance() { if (doc && !busy()) { actions.runSection(); actions.nextSection(); } },
      runToEnd() { if (doc) runRange(section().start, doc.code.value.length); },
      previousSection() { const { start, starts } = section(); jump(starts.findLast(at => at < start) ?? 0); },
      nextSection() { const { end } = section(); if (end < doc.code.value.length) jump(end); },
      run: () => runDoc(false),
      stop: () => { if (busy()) shutdown(msg("stopped")); },
      search: () => byId("search").focus(),
      undo: () => { doc?.code.focus(); document.execCommand("undo"); },
      redo: () => { doc?.code.focus(); document.execCommand("redo"); },
      png() {
        if (!plots.some(fig => fig.id === currentFigure)) return;
        draw();
        const name = "figure-" + currentFigure + ".png";
        canvas.toBlob(blob => {
          if (!blob) { say(msg("saveFigFailed")); return; }
          const url = URL.createObjectURL(blob);
          download(name, url);
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, "image/png");
      }
    };
    for (const kind of ["plot", "stem", "bar", "semilogx", "semilogy", "loglog"])
      actions["plot:" + kind] = () => command((panel.querySelector("[data-nl-new-figure]").checked ? "figure; " : "") + `${kind}(${selected.slice(0, 2).join(", ")})`);

    const keysFor = name => shortcuts.filter(([, action]) => action === name).map(([keys]) => keys.replace("Arrow", "").replace("+ ", "+Space")).join(", ");
    const stripView = screen("strips", {
      strips: Object.entries(strips).map(([name, sections]) => ({
        name,
        sections: sections.map(([label, ...columns]) => ({
          label,
          columns: columns.map(col => col.map(([act, lbl, img, opensMenu]) => ({
            name: act, label: lbl, icon: img, opensMenu: !!opensMenu, keys: keysFor(act)
          })))
        }))
      }))
    });
    drawView(byId("strip-tabs"), stripView.tabs, ([action, name]) => { if (action === "strip") showStrip(name); });
    drawView(byId("strip"), stripView.pages, ([action, name], event) => {
      if (action === "action") actions[name]?.(event.target.closest("button"));
    });
    byId("strip-tabs").onkeydown = event => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!step) return;
      const all = [...byId("strip-tabs").children].filter(node => !node.hidden), next = all[(all.indexOf(event.target) + step + all.length) % all.length];
      showStrip(next.dataset.nlStrip);
      next.focus();
    };
    drawView(byId("quick"), screen("quick", {
      items: [["save", "Save"], ["undo", "Undo"], ["redo", "Redo"], ["help", "Help"]].map(([name, label]) => ({
        name, label, icon: name, keys: keysFor(name)
      }))
    }), ([action, name], event) => {
      if (action === "action") actions[name]?.(event.target.closest("button"));
    });
    for (const name of ["undo", "redo"]) {
      const node = byId("quick").querySelector(`[data-nl="${name}"]`);
      if (node) node.onpointerdown = event => event.preventDefault();
    }
    const paneMenus = {
      files: () => [["New Script", actions.new], ...fileChoice === null ? [] : [[fileName(fileChoice)], ...fileActions(fileChoice)]],
      workspace: () => [["New Variable", actions.newVariable], ...selected.map(name => ["Open " + name, () => openVariable(name)]),
        ...selected.map(name => ["Clear " + name, () => command("clear " + name)]), ["Clear Workspace", () => command("clear")]],
      history: () => [["Clear Command History", () => { history.length = historyIndex = 0; showHistory(); }]],
      editor: () => [["Save", () => saveFile()], ["Save As", () => saveFile(doc, true)],
        ...doc?.name == null ? [] : [["Rename", () => renameFile(doc.name)], ["Delete", () => deleteFile(doc.name)]],
        ["Export .m File", () => exportFile()], ["Close", () => closeFile()]],
      figures: () => [["Export PNG", actions.png], ["Close All Figures", () => execute("close all")]],
      variables: () => [["Close All Variables", () => { openVars = []; showVariables(); }]],
      command: () => [["Clear Command Window", () => { log.textContent = ""; }]]
    };
    for (const [name, items] of Object.entries(paneMenus)) {
      const heading = pane(name).querySelector("h3");
      const controls = screen("paneControls", { title: heading.textContent });
      const node = createView(controls.more);
      node.onclick = () => menu(node, [...items(), ...name in panes ? [["Hide Panel", () => toggle(name)]] : []]);
      pane(name).querySelector(".nl-title").append(node);
      if (!["files", "workspace", "history"].includes(name)) continue;
      const fold = createView(controls.fold);
      fold.onclick = () => {
        const closed = pane(name).classList.toggle("nl-folded");
        fold.textContent = closed ? "▸" : "▾";
        fold.setAttribute("aria-expanded", String(!closed));
      };
      heading.before(fold);
    }
    const search = byId("search");
    const matches = () => {
      const query = search.value.trim().toLowerCase(), seen = new Set();
      if (!query) return [];
      return [...byId("strip").querySelectorAll("[data-nl]")].filter(node => {
        const label = node.textContent;
        return !node.disabled && (docs.length || node.closest("[data-nl-strip]").dataset.nlStrip !== "Editor") && label.toLowerCase().includes(query) && !seen.has(label) && seen.add(label);
      }).map(node => [node.textContent, () => {
        search.value = "";
        showStrip(node.closest("[data-nl-strip]").dataset.nlStrip);
        node.click();
      }]);
    };
    search.oninput = () => menu(search, matches(), false);
    search.onkeydown = event => {
      if (event.key === "Escape") { search.value = ""; closeMenu(); }
      else if (event.key === "ArrowDown" && shown) { event.preventDefault(); shown.box.querySelector("button").focus(); }
      else if (event.key === "Enter") { const first = matches()[0]; closeMenu(); first?.[1](); }
    };
    drawView(byId("shortcuts"), screen("shortcuts", {
      items: shortcuts.map(([keys, , desc]) => ({ keys: keys.replace("Arrow", "").replace("+ ", "+Space"), desc }))
    }), () => {});
    for (const node of panel.querySelectorAll("[data-nl-close]")) node.onclick = () => node.closest("dialog").close();
    for (const node of panel.querySelectorAll("[data-nl-icon]")) node.append(createView(screen("icon", { name: node.dataset.nlIcon })));
    byId("docs").addEventListener("focusin", () => showStrip("Editor"));
    panel.addEventListener("keydown", event => {
      const key = event.key.length === 1 ? event.key.toUpperCase() : event.key;
      const chord = (event.ctrlKey || event.metaKey ? "Ctrl+" : "") + (event.altKey ? "Alt+" : "") + (event.shiftKey ? "Shift+" : "") + key;
      const name = shortcuts.find(([keys]) => keys === chord)?.[1];
      if (!name || panel.querySelector("dialog[open]") || editorOnly.has(name) && event.target !== doc?.code) return;
      event.preventDefault();
      event.stopPropagation();
      actions[name]();
    });

    new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-theme-palette"] });
    new ResizeObserver(draw).observe(canvas.parentElement);
    showHistory();
    showWorkspace([]);
    showFiles();
    const last = library()?.scripts.find(file => file.name === library().lastOpen);
    activate(createDoc(last?.name ?? null, last?.code ?? ""));
    state("idle", "");
    window.NumericCodeLab.open = () => { if (!readyView) { readyView = true; start(); } doc?.edit.sync(); draw(); };
  }
  window.NumericCodeLab = { open() {}, highlight, sectionAt, exportName };
  document.addEventListener("DOMContentLoaded", init);
})();
