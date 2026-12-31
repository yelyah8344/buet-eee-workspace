"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub } = require("./harness");
const { window: { LatexCompiler } } = boot({ scripts: ["latex-compiler.js"] });
const errors = log => JSON.parse(JSON.stringify(LatexCompiler.readErrors(log)));

test("LaTeX errors are read with their line numbers, once each", () => {
  assert.deepEqual(errors("./report.tex:12: Undefined control sequence.\nl.12 \\nosuch\n./report.tex:12: Undefined control sequence.\n"),
    [{ line: 12, message: "Undefined control sequence." }]);
  assert.deepEqual(errors("! LaTeX Error: File `tikz.sty' not found.\n./report.tex:2: Emergency stop.\n./report.tex:2:  ==> Fatal error occurred, no output PDF file produced!\n"),
    [{ line: null, message: "File `tikz.sty' not found." }]);
  assert.deepEqual(errors("This is pdfTeX\nOutput written on report.pdf (1 page)."), []);
});

test("a message that TeX folded at 79 characters is joined again", () => {
  const long = "./report.tex:3: Package amsmath Error: " + "x".repeat(60);
  assert.deepEqual(errors(long.slice(0, 79) + "\n" + long.slice(79) + "\n"), [{ line: 3, message: "x".repeat(60) }]);
});

test("XeLaTeX runs only for reports that need it", () => {
  const engine = source => { const { xe, addBangla } = LatexCompiler.engine(source); return [xe, addBangla]; };
  assert.deepEqual(engine("\\usepackage{amsmath}\n% \\usepackage{fontspec} বাংলা"), [false, false]);
  assert.deepEqual(engine("\\usepackage[no-math]{amsmath, fontspec}"), [true, false]);
  assert.deepEqual(engine("% !TEX program = xelatex\nx"), [true, false]);
  assert.deepEqual(engine("5\\% বাংলা"), [true, true]);
  assert.deepEqual(engine("\\newfontfamily\\bn{X}[Script=Bengali] বাংলা"), [true, false]);
  assert.deepEqual(engine("% !TEX program = pdflatex\nবাংলা"), [false, false]);
});

test("compiler retries after synchronous worker construction and message failures", async () => {
  let attempt = 0;
  class Worker {
    constructor() { if (++attempt === 1) throw Error("startup failed"); }
    postMessage() {
      if (attempt === 2) throw Error("send failed");
      this.onmessage({ data: { done: true, pdf: "ready", log: "" } });
    }
    terminate() {}
  }
  const { window } = boot({ scripts: ["latex-compiler.js"], globals: { Worker, URL, document: { baseURI: "https://example.org/" } } });
  const run = () => window.LatexCompiler.compile("report");
  await assert.rejects(run(), /startup failed/);
  await assert.rejects(run(), /send failed/);
  assert.equal((await run()).pdf, "ready");
});

test("a changed report cannot download the old PDF or a late compilation", async () => {
  const document = stub(), nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) {
      const el = id === "lab-tex-download" ? {} : stub();
      el.on = {};
      el.addEventListener = (name, handler) => { el.on[name] = handler; };
      nodes.set(id, el);
    }
    return nodes.get(id);
  };
  document.getElementById = node;
  const get = name => node("lab-tex-" + name);
  let finish;
  const { window } = boot({ scripts: ["lab-latex-editor.js"], globals: { document, performance,
    LatexCompiler: { compile: () => new Promise(resolve => { finish = resolve; }) },
    PlannerHandbookReader: { loadDocument: () => ({
      promise: Promise.resolve({ numPages: 0, getPage: () => ({ getViewport: () => ({ width: 200 }) }) }),
      destroy: async () => {},
    }) },
  } });
  window.LabLatexEditor.open({ source: "first" });
  const download = get("download");
  const compile = () => get("compile").on.click();
  const complete = async () => {
    finish({ pdf: new Uint8Array([1]) });
    await new Promise(resolve => setImmediate(resolve));
  };
  function edit(text) { get("input").value = text; get("input").on.input(); }
  compile();
  await complete();
  assert.equal(download.disabled, false);
  edit("second");
  assert.equal(download.disabled, true);
  compile();
  edit("third");
  await complete();
  assert.equal(download.disabled, true);
  assert.match(get("status").textContent, /Recompile/);
  compile();
  await complete();
  assert.equal(download.disabled, false);
});

test("LaTeX colours cover the exact source", () => {
  const { window: { PlannerBlood } } = boot({ scripts: ["latex-compiler.js"] });
  const runs = code => { let at = 0; return JSON.parse(JSON.stringify(PlannerBlood.ask("pages_tool", "latexColours", { code }))).map(([kind, n]) => [kind, code.slice(at, at += n)]); };
  assert.deepEqual(runs("\\begin{x}বাং 5\\% $$a$$ % no\n\\(b\\)"), [["cmd", "\\begin"], ["brace", "{"], ["env", "x"], ["brace", "}"],
    ["", "বাং 5"], ["cmd", "\\%"], ["", " "], ["math", "$$a$$"], ["", " "], ["comment", "% no"], ["", "\n"], ["math", "\\(b\\)"]]);
  assert.deepEqual(runs("$open % to the end"), [["math", "$open % to the end"]]);
});
