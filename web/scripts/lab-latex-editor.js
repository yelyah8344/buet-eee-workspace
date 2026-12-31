/* Overleaf-style LaTeX editor dialog for the laboratory report. */
(function () {
  "use strict";
  const MAX_HIGHLIGHT = 200000, MIN_SPLIT = 25, MAX_SPLIT = 75, SPLIT_STEP = 2, AUTO_MS = 1500;
  const isDesktop = () => !window.PLANNER_WEB && !!(window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__ || location.hostname === "tauri.localhost");

  // Builds DOM text nodes only (never raw user HTML). The rules are in blood/latex.blood.
  function highlightLatex(text) {
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const [kind, length] of window.PlannerBlood.ask("pages_tool", "latexColours", { code: text }) || [["", text.length]]) {
      const chunk = text.slice(at, at += length);
      if (!kind) { frag.append(document.createTextNode(chunk)); continue; }
      const span = document.createElement("span");
      span.className = "lt-" + kind;
      span.textContent = chunk;
      frag.append(span);
    }
    frag.append(document.createTextNode("\n"));
    return frag;
  }

  function downloadBlob(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const link = document.createElement("a");
    link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function createEditor() {
    const dialog = document.getElementById("lab-tex");
    if (!dialog) return null;
    const $ = id => document.getElementById(id);
    const body = dialog.querySelector(".lab-tex-body");
    const tabs = dialog.querySelector(".lab-tex-tabs");
    const pdfBar = dialog.querySelector(".lab-tex-pdf-bar");
    const backBtn = $("lab-tex-back"), fillBtn = $("lab-tex-fill"), compileBtn = $("lab-tex-compile");
    const tabCode = $("lab-tex-tab-code"), tabPdf = $("lab-tex-tab-pdf");
    const gutter = $("lab-tex-gutter"), highlight = $("lab-tex-highlight"), codeEl = highlight.firstChild;
    const input = $("lab-tex-input"), divider = $("lab-tex-divider");
    const autoCheck = $("lab-tex-auto"), downloadBtn = $("lab-tex-download"), sourceBtn = $("lab-tex-source");
    const zoomOutBtn = $("lab-tex-zoom-out"), zoomInBtn = $("lab-tex-zoom-in"), fitBtn = $("lab-tex-fit");
    const zoomLabel = $("lab-tex-zoom-label"), logsBtn = $("lab-tex-logs-btn");
    const statusEl = $("lab-tex-status"), pdfScroll = $("lab-tex-pdf-scroll"), emptyEl = $("lab-tex-empty");
    const pagesEl = $("lab-tex-pages"), logsPane = $("lab-tex-logs"), errorsEl = $("lab-tex-errors");
    const logTextEl = $("lab-tex-log-text");

    const narrow = window.matchMedia("(max-width: 759px)");
    let opts = null, split = 50, lineCount = 0, tabLeaves = false;
    let compiling = false, edited = false, compileSeq = 0, autoTimer = 0, unsupported = [];
    let pdfBytes = null, pdfTask = null, pdfDoc = null, baseWidth = 0;
    let renderSeq = 0, scale = 1, fitMode = true, logsOpen = false, dragId = null;

    const placeCompile = () => (narrow.matches ? tabs.append(compileBtn) : pdfBar.prepend(compileBtn));
    const setPane = pane => {
      dialog.dataset.pane = pane;
      tabCode.setAttribute("aria-selected", String(pane === "code"));
      tabPdf.setAttribute("aria-selected", String(pane === "pdf"));
    };
    const setSplit = pct => {
      split = Math.max(MIN_SPLIT, Math.min(MAX_SPLIT, Math.round(pct * 10) / 10));
      body.style.setProperty("--lab-tex-split", split + "%");
      divider.setAttribute("aria-valuenow", String(Math.round(split)));
    };
    const setStatus = message => {
      const note = unsupported.length
        ? " These characters cannot be printed and show as ?: " + [...new Set(unsupported)].join(" ")
        : "";
      statusEl.textContent = message + note;
    };
    const syncScroll = () => {
      highlight.scrollTop = input.scrollTop;
      highlight.scrollLeft = input.scrollLeft;
      gutter.scrollTop = input.scrollTop;
    };
    const syncCode = () => {
      const text = input.value;
      const count = text.split("\n").length;
      if (count !== lineCount) {
        gutter.textContent = Array.from({ length: count }, (_, i) => i + 1).join("\n");
        lineCount = count;
      }
      const plain = text.length > MAX_HIGHLIGHT;
      input.classList.toggle("is-plain", plain);
      highlight.hidden = plain;
      if (!plain) codeEl.replaceChildren(highlightLatex(text));
      syncScroll();
    };
    const showLogs = open => {
      logsOpen = !!open;
      logsPane.hidden = !logsOpen;
      pdfScroll.hidden = logsOpen;
      logsBtn.setAttribute("aria-pressed", String(logsOpen));
    };
    const setCompiling = active => { compiling = active; compileBtn.textContent = active ? "Stop" : "Recompile"; };
    const fitScale = () => (baseWidth && pdfScroll.clientWidth ? Math.max(0.3, Math.min(3, (pdfScroll.clientWidth - 32) / baseWidth)) : scale);
    const destroyPdf = () => {
      renderSeq++;
      const task = pdfTask;
      pdfTask = pdfDoc = null; baseWidth = 0;
      pagesEl.replaceChildren();
      if (task) void task.destroy().catch(() => {});
    };

    async function renderPages() {
      if (!pdfDoc) return;
      const seq = ++renderSeq, doc = pdfDoc;
      const keepTop = pdfScroll.scrollTop, keepLeft = pdfScroll.scrollLeft;
      if (fitMode) scale = fitScale();
      zoomLabel.textContent = Math.round(scale * 100) + "%";
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const frag = document.createDocumentFragment();
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        if (seq !== renderSeq) return;
        const viewport = page.getViewport({ scale: scale * dpr });
        const canvas = document.createElement("canvas");
        canvas.className = "lab-tex-page";
        canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
        canvas.style.width = Math.round(viewport.width / dpr) + "px";
        canvas.style.height = Math.round(viewport.height / dpr) + "px";
        canvas.setAttribute("aria-label", "Page " + n);
        await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
        if (seq !== renderSeq) return;
        frag.append(canvas);
      }
      pagesEl.replaceChildren(frag);
      pdfScroll.scrollTop = keepTop; pdfScroll.scrollLeft = keepLeft;
    }

    const refit = () => { if (dialog.open && pdfDoc && fitMode && !logsOpen && pdfScroll.clientWidth) void renderPages(); };

    async function loadPdf(bytes) {
      const seq = ++renderSeq;
      const keepTop = pdfScroll.scrollTop, keepLeft = pdfScroll.scrollLeft;
      const task = await window.PlannerHandbookReader.loadDocument(bytes.slice());
      let doc, first;
      try { doc = await task.promise; first = await doc.getPage(1); }
      catch (error) { void task.destroy().catch(() => {}); throw error; }
      if (seq !== renderSeq) { void task.destroy().catch(() => {}); return; }
      const old = pdfTask;
      pdfTask = task; pdfDoc = doc; baseWidth = first.getViewport({ scale: 1 }).width;
      if (old) void old.destroy().catch(() => {});
      emptyEl.hidden = true;
      await renderPages();
      if (seq === renderSeq) { pdfScroll.scrollTop = keepTop; pdfScroll.scrollLeft = keepLeft; }
    }

    function goToLine(line) {
      const lines = input.value.split("\n");
      const row = Math.min(lines.length, Math.max(1, Math.trunc(Number(line) || 1)));
      const start = lines.slice(0, row - 1).reduce((sum, text) => sum + text.length + 1, 0);
      setPane("code");
      input.focus();
      input.setSelectionRange(start, start + lines[row - 1].length);
      input.scrollTop = Math.max(0, (row - 3) * (parseFloat(getComputedStyle(input).lineHeight) || 21));
      syncScroll();
    }

    function renderLogs(errors, log) {
      errorsEl.replaceChildren();
      for (const error of errors) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "planner-button lab-tex-error-item";
        button.textContent = error.line ? "Line " + error.line + ": " + error.message : error.message;
        button.addEventListener("click", () => goToLine(error.line || 1));
        errorsEl.append(button);
      }
      if (!errors.length) {
        const ok = document.createElement("p");
        ok.className = "lab-tex-no-errors";
        ok.textContent = log ? "No errors reported." : "No log yet.";
        errorsEl.append(ok);
      }
      logTextEl.textContent = log || "";
      logsBtn.textContent = errors.length ? "Logs (" + errors.length + ")" : "Logs";
      logsBtn.classList.toggle("is-error", errors.length > 0);
    }

    function invalidatePdf() {
      pdfBytes = null;
      downloadBtn.disabled = true;
      destroyPdf();
      emptyEl.hidden = false;
      emptyEl.textContent = "The source changed. Recompile to preview and download the current PDF.";
      setStatus("Recompile to update the PDF.");
    }

    function scheduleAuto() {
      clearTimeout(autoTimer); autoTimer = 0;
      if (autoCheck.checked && dialog.open && !compiling) {
        autoTimer = setTimeout(() => { autoTimer = 0; void compile(true); }, AUTO_MS);
      }
    }

    async function compile(byItself = false) {
      if (compiling) { window.LatexCompiler?.stop(); return; }
      if (!opts || !dialog.open) return;
      clearTimeout(autoTimer); autoTimer = 0;
      if (narrow.matches && !byItself) setPane("pdf"); // auto compile must not pull the code away while typing
      edited = false;
      const seq = ++compileSeq, started = performance.now();
      setCompiling(true);
      setStatus("Starting...");
      try {
        const images = opts.images ? await opts.images() : {};
        if (seq !== compileSeq || !dialog.open || edited) return;
        const result = await window.LatexCompiler.compile(input.value, images, event => {
          if (seq !== compileSeq || !dialog.open || edited) return;
          if (event.stage === "download") setStatus("Getting the LaTeX files, first time only: " + Math.round(event.bytes / 1e6) + " MB");
          else if (event.stage === "open") setStatus("Opening the LaTeX compiler...");
          else if (event.stage === "compile") setStatus("Compiling...");
        });
        if (seq !== compileSeq || !dialog.open || edited) return;
        const errors = result.errors || [];
        renderLogs(errors, result.log || "");
        if (result.pdf) {
          pdfBytes = result.pdf;
          downloadBtn.disabled = false;
          showLogs(false);
          await loadPdf(result.pdf);
          if (seq !== compileSeq || !dialog.open || edited) return;
        } else {
          pdfBytes = null;
          downloadBtn.disabled = true;
          showLogs(true);
        }
        const secs = ((performance.now() - started) / 1000).toFixed(1);
        setStatus(errors.length ? errors.length + (errors.length === 1 ? " error. Open Logs to see it." : " errors. Open Logs to see them.") : "Done in " + secs + " s.");
      } catch (error) {
        if (seq === compileSeq && dialog.open && !edited) setStatus(error?.message || "Could not compile.");
      } finally {
        if (seq === compileSeq) { setCompiling(false); if (edited) scheduleAuto(); }
      }
    }

    function stopAll() {
      clearTimeout(autoTimer); autoTimer = 0;
      compileSeq++; tabLeaves = false;
      if (compiling) { setCompiling(false); window.LatexCompiler?.stop(); }
      destroyPdf();
      pdfBytes = null; downloadBtn.disabled = true;
    }

    backBtn.addEventListener("click", () => dialog.close());
    fillBtn.addEventListener("click", () => {
      if (!opts) return;
      const built = opts.build();
      if (input.value !== built.source && !confirm("Replace this LaTeX with a fresh copy from your report? Your changes here will be lost.")) return;
      unsupported = Array.isArray(built.unsupported) ? built.unsupported : [];
      invalidatePdf();
      input.value = built.source;
      syncCode();
      opts.onChange?.(input.value);
      if (compiling) { compileSeq++; setCompiling(false); window.LatexCompiler?.stop(); }
      void compile();
    });
    compileBtn.addEventListener("click", () => void compile());
    tabCode.addEventListener("click", () => setPane("code"));
    tabPdf.addEventListener("click", () => { setPane("pdf"); refit(); });
    logsBtn.addEventListener("click", () => { showLogs(!logsOpen); refit(); });
    autoCheck.addEventListener("change", () => (autoCheck.checked ? scheduleAuto() : (clearTimeout(autoTimer), autoTimer = 0)));
    downloadBtn.addEventListener("click", () => { if (pdfBytes) downloadBlob("report.pdf", pdfBytes.slice(), "application/pdf"); });
    sourceBtn.addEventListener("click", () => downloadBlob("report.tex", input.value, "text/plain;charset=utf-8"));
    zoomOutBtn.addEventListener("click", () => { fitMode = false; scale = Math.max(0.3, scale / 1.2); void renderPages(); });
    zoomInBtn.addEventListener("click", () => { fitMode = false; scale = Math.min(4, scale * 1.2); void renderPages(); });
    fitBtn.addEventListener("click", () => { fitMode = true; void renderPages(); });

    input.addEventListener("input", () => {
      unsupported = [];
      if (pdfBytes || (compiling && !edited)) invalidatePdf();
      edited = true;
      syncCode();
      opts?.onChange?.(input.value);
      scheduleAuto();
    });
    input.addEventListener("scroll", syncScroll);
    input.addEventListener("blur", () => { tabLeaves = false; });
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        if (tabLeaves) { tabLeaves = false; return; }
        tabLeaves = true; event.preventDefault(); event.stopPropagation();
      } else if (event.key === "Tab") {
        if (tabLeaves) { tabLeaves = false; return; }
        if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        // execCommand keeps the browser's native undo history intact.
        if (!document.execCommand("insertText", false, "  ")) {
          input.setRangeText("  ", input.selectionStart, input.selectionEnd, "end");
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      } else if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) {
        tabLeaves = false;
      }
    });

    dialog.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && (event.key === "Enter" || event.key.toLowerCase() === "s")) {
        event.preventDefault();
        void compile();
      }
    });
    dialog.addEventListener("close", stopAll);

    divider.addEventListener("pointerdown", event => { dragId = event.pointerId; divider.setPointerCapture(dragId); });
    divider.addEventListener("pointermove", event => {
      if (event.pointerId !== dragId) return;
      const rect = body.getBoundingClientRect();
      if (rect.width > 0) setSplit(((event.clientX - rect.left) / rect.width) * 100);
    });
    const endDrag = event => { if (event.pointerId === dragId) { dragId = null; refit(); } };
    divider.addEventListener("pointerup", endDrag);
    divider.addEventListener("pointercancel", endDrag);
    divider.addEventListener("keydown", event => {
      const next = { ArrowLeft: split - SPLIT_STEP, ArrowRight: split + SPLIT_STEP, Home: MIN_SPLIT, End: MAX_SPLIT }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      setSplit(next);
      refit();
    });

    narrow.addEventListener("change", placeCompile);
    window.addEventListener("resize", refit);
    placeCompile();
    setSplit(50);

    return function open(next) {
      stopAll();
      opts = next; unsupported = next.unsupported || []; tabLeaves = false; fitMode = true; scale = 1; autoCheck.checked = false;
      if (next.maxLength > 0) input.maxLength = next.maxLength;
      else input.removeAttribute("maxlength");
      input.value = next.source || "";
      lineCount = 0; syncCode(); renderLogs([], ""); showLogs(false);
      emptyEl.hidden = false;
      emptyEl.textContent = isDesktop()
        ? "Press Recompile to see your PDF."
        : "Press Recompile to see your PDF. The first time, this gets the LaTeX compiler (about 38 MB), and Bangla or fontspec needs 15 MB more. After that it works without a download.";
      setStatus(""); zoomLabel.textContent = "100%";
      setPane("code"); placeCompile();
      if (!dialog.open) dialog.showModal();
      input.focus();
    };
  }

  const opener = createEditor();
  window.LabLatexEditor = Object.freeze({ open: opts => opener?.(opts) });
})();
