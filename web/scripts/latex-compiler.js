/* Compiles LaTeX to PDF on this device: LatexCompiler.compile(source, { "logo.png": bytes }, onProgress). */
(function () {
  "use strict";
  const LIMIT = 60000; // a runaway loop in the LaTeX, not a slow download
  let worker = null, job = null;

  // Which compiler a report needs and what a log complains about are decided in blood/latex.blood.
  const readErrors = log => window.PlannerBlood.ask("pages_tool", "latexErrors", { log }) || [];
  const engine = code => window.PlannerBlood.ask("pages_tool", "latexEngine", { code }) || { xe: false, addBangla: false };

  function stop(reason) {
    worker?.terminate();
    worker = null;
    clearTimeout(job?.timer);
    job?.reject(new Error(reason));
    job = null;
  }

  function compile(source, images = {}, onProgress = () => {}) {
    if (job) return Promise.reject(new Error("It is already compiling."));
    return new Promise((resolve, reject) => {
      job = { resolve, reject };
      try {
        if (!worker) {
          worker = new Worker(new URL("scripts/latex-worker.js", document.baseURI));
          worker.onerror = event => { event.preventDefault(); stop("The LaTeX compiler could not start."); };
        }
        worker.onmessage = ({ data }) => {
          if (!job) return;
          if (data.failure) { stop(data.failure); return; }
          if (data.done) {
            clearTimeout(job.timer);
            job = null;
            resolve({ pdf: data.pdf, log: data.log, errors: readErrors(data.log) });
            return;
          }
          if (data.progress === -1) job.timer = setTimeout(() => stop("This took more than a minute, so it was stopped. Look for a loop in the LaTeX."), LIMIT);
          onProgress(data.progress === -1 ? { stage: "compile" } : { stage: data.kept ? "open" : "download", bytes: data.progress });
        };
        const { xe, addBangla } = engine(source);
        if (addBangla) images = { ...images, "bangla.tex": window.LabLatex.BANGLA };
        worker.postMessage({ source, images, xe, hook: addBangla ? "\\AddToHook{begindocument/before}{\\input{bangla}}" : "" });
      } catch (error) {
        stop(error.message || "The LaTeX compiler could not start.");
      }
    });
  }

  window.LatexCompiler = Object.freeze({ compile, stop: () => stop("Stopped."), readErrors, engine });
})();
