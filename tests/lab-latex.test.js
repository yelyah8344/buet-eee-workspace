"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window: { LabLatex } } = boot({ scripts: ["lab-latex.js"] });
const list = x => JSON.parse(JSON.stringify(x));
const plain = { title: "", aim: "", method: "", discussion: "", conclusion: "" };
const build = over => LabLatex.build({ report: plain, cover: null, readings: null, graph: false, logo: false, ...over });

test("escapes every special character", () => {
  const out = LabLatex.escapeText("\\{}&%#_$^~<>|\"'`");
  for (const want of ["\\textbackslash{}", "\\{", "\\}", "\\&", "\\%", "\\#", "\\_",
    "\\textasciicircum{}", "\\textasciitilde{}", "\\$", "\\textless{}", "\\textgreater{}",
    "\\textbar{}", "\\textquotedbl{}", "\\textquotesingle{}", "\\textasciigrave{}"]) assert.ok(out.includes(want), want);
  assert.equal(LabLatex.escapeText("[1]\n*a"), "{}[1] \\\\\n{}*a"); // not read as an option of the line break
});

test("maths passes through, unbalanced $ is a plain dollar", () => {
  assert.equal(LabLatex.escapeText("$x^2$ and \\(a+b\\) and \\[c\\]"), "$x^2$ and \\(a+b\\) and \\[c\\]");
  assert.equal(LabLatex.escapeText("5 $ 6"), "5 \\$ 6");
  assert.equal(LabLatex.escapeText("$a \\(b"), "\\$a \\textbackslash{}(b");
});

test("blank lines break paragraphs, single newlines break lines", () => {
  assert.equal(LabLatex.escapeText("one\ntwo\n\nthree"), "one \\\\\ntwo\n\nthree");
  assert.ok(!/\\\\\s*$/.test(LabLatex.escapeText("one\ntwo")));
});

test("unicode prints, unsupported characters are listed once", () => {
  const out = LabLatex.escapeText("Ω μ ° ± × ÷ − – — “ ” … ≤ ≥ ≠ ≈ ∞ √ ∑ ∫ ∂ Δ → ← ⁰⁻⁺ ₀ ½ ¼ ¾ é α β");
  for (const want of ["\\ensuremath{\\Omega}", "\\ensuremath{\\mu}", "\\textdegree{}", "\\ensuremath{\\pm}",
    "\\ensuremath{\\times}", "\\ensuremath{\\div}", "\\ensuremath{-}", "\\textendash{}", "\\textemdash{}", "\\textquotedblleft{}",
    "\\textellipsis{}", "\\ensuremath{\\leq}", "\\ensuremath{\\infty}", "\\textonehalf{}", "\\textsuperscript{0}",
    "\\textsubscript{0}", "\\ensuremath{\\alpha}"]) assert.ok(out.includes(want), want);
  const { unsupported } = LabLatex.build({ report: { ...plain, aim: "漢 字 漢" }, cover: null, readings: null, graph: false, logo: false });
  assert.deepEqual(list(unsupported), ["漢", "字"]);
});

test("Bangla makes the report a XeLaTeX one with its font, and its words are never broken", () => {
  const word = "বিদ্যুৎপ্রবাহের।";
  const { source, unsupported } = LabLatex.build({ report: { ...plain, aim: word }, cover: null, readings: null, graph: false, logo: false });
  assert.deepEqual(list(unsupported), []);
  assert.ok(source.startsWith("% !TEX program = xelatex\n"));
  assert.ok(source.includes(LabLatex.BANGLA) && source.includes(word));
  assert.ok(!LabLatex.build({ report: plain, cover: null, readings: null }).source.includes("fontspec"));
});

test("empty parts are left out and an empty title becomes Lab report", () => {
  const { source } = build({});
  assert.ok(source.includes("\\bfseries Lab report\\par}"));
  for (const name of ["Aim", "Method", "Readings", "Results", "Discussion", "Conclusion"]) assert.ok(!source.includes("\\section*{" + name + "}"), name);
  assert.ok(!source.includes("helvet") && !source.includes("titlepage"));
  const full = build({ report: { title: "T", aim: "a", method: "m", discussion: "d", conclusion: "c" },
    readings: { labels: ["x"], typed: [["1", "2"]], results: [["Slope", "1"]], caption: "g" }, graph: true, logo: true,
    cover: { courseNo: "C", level: "1", term: "2", section: "3", performed: "28 December 2026", name: "N" } });
  for (const want of ["\\bfseries T\\par}", "\\section*{Aim}", "\\section*{Method}", "\\section*{Readings}",
    "\\section*{Results}", "\\section*{Discussion}", "\\section*{Conclusion}", "graph.png", "logo.png",
    "\\begin{titlepage}", "helvet", "28 December 2026"]) assert.ok(full.source.includes(want), want);
  assert.ok(full.source.indexOf("\\section*{Readings}") < full.source.indexOf("\\section*{Results}"));
});

test("1000 rows use a longtable with a repeated head", () => {
  const rows = Array.from({ length: 1000 }, (_, i) => [String(i), "2.5e-3"]);
  const { source } = build({ readings: { labels: ["Current (A)"], typed: rows, results: [], caption: "" } });
  assert.equal(source.split(" \\\\").length - 1, 1001);
  assert.ok(source.includes("\\begin{longtable}") && source.includes("\\endhead") && source.includes("\\endfoot"));
  assert.ok(source.includes("Current (A)") && source.includes("2.5e-3"));
});

test("braces balance and every begin has an end", () => {
  const nasty = { title: "A {b} & $c$", aim: "100% _ ^ ~ \\ d", method: "e $ f", discussion: "g\n\nh", conclusion: "i" };
  for (const src of [build({}).source, build({ report: nasty, cover: { courseTitle: "X & Y", partners: "1,2,3" },
    readings: { labels: ["A (B)"], typed: [["3.0", "2.5e-3"]], results: [["R²", "1"]], caption: "c" }, graph: true, logo: true }).source]) {
    let depth = 0;
    for (const ch of src) { if (ch === "{") depth++; if (ch === "}") depth--; assert.ok(depth >= 0); }
    assert.equal(depth, 0);
    assert.equal((src.match(/\\begin\{/g) || []).length, (src.match(/\\end\{/g) || []).length);
  }
});
