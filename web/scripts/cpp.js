(function () {
  "use strict";
  const { cpp, editor, library } = window.ProgrammingLabs;
  const { ask, draw, replace, create } = window.PlannerView;
  const page = (part, data) => ask("programming", { part, ...data });
  const msg = (key, data) => page("cppMessage", { key, ...data });
  const byId = id => document.getElementById("cpp-" + id);
  const examples = window.PlannerBlood.ask("screen_tool", "fixed", { name: "cppExamples" });

  window.CppCodeLab = { open() {} };
  document.addEventListener("DOMContentLoaded", () => {
    const panel = byId("panel");
    if (!panel) return;
    if (document.documentElement.dataset.platform !== "web") {
      byId("desktop").hidden = false;
      byId("website").addEventListener("click", event => {
        const invoke = window.__TAURI__?.core?.invoke;
        if (!invoke) return;
        event.preventDefault();
        invoke("learn_open_link", { link: "programming" }).catch(error => { byId("desktop-status").textContent = String(error); });
      });
      return;
    }
    byId("web").hidden = false;
    const code = byId("code"), lang = byId("lang"), stdin = byId("stdin"), standard = byId("standard");
    const run = byId("run"), compile = byId("compile"), stop = byId("stop"), status = byId("status");
    const diagnostics = byId("diagnostics"), output = byId("output"), progress = byId("progress");
    const edit = editor(code, byId("lines"));
    function changeLang() {
      const next = page("cppStandards", { lang: lang.value });
      byId("filename").textContent = next.filename;
      draw(standard, next.options, () => {});
    }
    lang.onchange = changeLang;
    library({
      store: cpp, panel: byId("web"), examples, status: text => { byId("file-status").textContent = text; },
      current: () => ({ code: code.value, lang: lang.value, stdin: stdin.value }),
      open: item => {
        code.value = item?.code ?? "";
        lang.value = item?.lang ?? "c";
        stdin.value = item?.stdin ?? "";
        changeLang(); edit.sync();
      }
    });

    let compiler, runner, timer, phase = "idle", pending, entered = false;
    let outputBytes = 0;
    const seconds = ms => (ms / 1000).toFixed(2) + " s";
    const mb = bytes => (bytes / 1e6).toFixed(1);
    function state(next, text) {
      phase = next;
      const view = page("cppState", { phase: next });
      status.textContent = text;
      run.disabled = compile.disabled = view.busy;
      stop.disabled = !view.busy;
      stop.textContent = view.stopText;
      progress.hidden = view.hideProgress;
    }
    function append(text, stream) {
      if (outputBytes >= 550000) return;
      outputBytes += text.length;
      const node = page("cppOutput", { stream, text });
      output.append(typeof node === "string" ? document.createTextNode(node) : create(node));
      output.scrollTop = output.scrollHeight;
    }
    function showDiagnostics(log) {
      const rows = log.trimEnd().split("\n").slice(0, 500).filter(Boolean).map(text => {
        const hit = text.match(/(?:^|\/)main\.(?:cpp|c):(\d+):(\d+):/);
        return { text, line: hit ? Number(hit[1]) : 0, col: hit ? Number(hit[2]) : 0 };
      });
      replace(diagnostics, page("cppDiagnostics", { rows }), ([action, line, col]) => {
        if (action === "jump") edit.jump(Number(line), Number(col));
      });
    }
    function shutdown(text) {
      clearTimeout(timer);
      if (phase === "running") { runner?.terminate(); runner = null; }
      else { compiler?.terminate(); compiler = null; }
      pending = null;
      state(compiler ? "ready" : "idle", text);
    }
    function runWasm(wasm, job, compileTime) {
      const current = new Worker("cpp-run-worker.js");
      runner = current;
      state("running", msg("running", { secs: seconds(compileTime) }));
      timer = setTimeout(() => shutdown(msg("timeLimit")), job.limit * 1000);
      current.onmessage = ({ data }) => {
        if (runner !== current) return;
        if (data.type === "output") append(data.text, data.stream);
        if (data.type === "exit") shutdown(msg("exit", { code: String(data.code), secs: seconds(compileTime) }));
        if (data.type === "run-error") shutdown(data.message);
      };
      current.onerror = event => shutdown(event.message || msg("runError"));
      current.postMessage({ wasm, stdin: job.stdin, name: job.lang === "cpp" ? "main.cpp" : "main.c" }, [wasm.buffer]);
    }
    function start() {
      if (compiler) return;
      state("loading", msg("loading"));
      progress.removeAttribute("value");
      const current = new Worker("cpp-compile-worker.mjs", { type: "module" });
      compiler = current;
      timer = setTimeout(() => shutdown(msg("loadTimeout")), 180000);
      current.onmessage = ({ data }) => {
        if (current !== compiler) return;
        if (data.type === "progress") {
          progress.max = data.total || 1; progress.value = data.bytes;
          status.textContent = msg("loadProgress", { bytes: mb(data.bytes), total: mb(data.total) });
          return;
        }
        clearTimeout(timer);
        if (data.type === "load-error") { shutdown(data.message); return; }
        if (data.type === "ready") {
          panel.dataset.loadMs = String(Math.round(data.elapsed));
          panel.dataset.networkBytes = String(data.networkBytes);
          state("ready", msg(data.networkBytes ? "readyNet" : "readyCache", { secs: seconds(data.elapsed) }));
          if (pending) submit();
          return;
        }
        const job = pending;
        pending = null;
        showDiagnostics(data.log || "");
        panel.dataset.compileMs = String(Math.round(data.elapsed));
        if (data.type === "compile-error") state("ready", data.log ? msg("compileFailed") : data.message || msg("compileFailed"));
        else if (data.type === "compiled" && job?.run) runWasm(data.wasm, job, data.elapsed);
        else if (data.type === "compiled") state("ready", msg("compiled", { secs: seconds(data.elapsed) }));
      };
      current.onerror = event => shutdown(event.message || msg("workerError"));
      current.postMessage({ type: "load" });
    }
    function submit() {
      state("compiling", msg("compiling", { filename: byId("filename").textContent }));
      timer = setTimeout(() => shutdown(msg("compileTimeout")), 60000);
      compiler.postMessage(pending);
    }
    function makeJob(runProgram) {
      if (!code.value.trim() || ["compiling", "running", "loading"].includes(phase)) return;
      diagnostics.replaceChildren(); output.replaceChildren(); outputBytes = 0;
      pending = { type: "compile", code: code.value, lang: lang.value, stdin: stdin.value,
        standard: standard.value, optimized: byId("opt").value === "O2", warnings: byId("warnings").checked,
        run: runProgram, limit: Math.min(30, Math.max(1, Number(byId("limit").value) || 5)) };
      if (compiler) submit(); else start();
    }
    compile.onclick = () => makeJob(false);
    run.onclick = () => makeJob(true);
    stop.onclick = () => shutdown(msg("stopped"));
    code.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        makeJob(true);
      }
    });
    window.CppCodeLab.open = () => { if (!entered) { entered = true; start(); } };
  });
})();
