"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window } = boot({ scripts: ["bsd-store.js", "programming-labs.js", "numlab.js"], globals: { TextEncoder } });
const { highlight, sectionAt } = window.NumericCodeLab;
const plain = value => JSON.parse(JSON.stringify(value));
const kinds = code => plain(highlight(code).filter(([kind]) => kind).map(([kind, text]) => kind + ":" + text));

test("script coloring keeps the text and tells transposes from strings", () => {
  const code = "for k = 1:2 % loop\n  x = A(end,k)' + s.end;\n  disp('it''s %d'); y = [a' b'];\nend\n%{\nfor\n%}\nz = \"q\"";
  assert.equal(highlight(code).map(([, text]) => text).join(""), code);
  assert.deepEqual(kinds(code), ["keyword:for", "comment:% loop", "string:'it''s %d'", "keyword:end", "comment:%{", "comment:for", "comment:%}", "string:\"q\""]);
});

test("a position resolves to its %% section and first line", () => {
  const code = "a = 1;\n%% Two\nb = 2;\n%%% not a break\n%%\nc = 3;";
  const at = text => { const { start, end, line } = sectionAt(code, code.indexOf(text)); return [code.slice(start, end), line]; };
  assert.deepEqual(at("a = 1"), ["a = 1;\n", 0]);
  assert.deepEqual(at("b = 2"), ["%% Two\nb = 2;\n%%% not a break\n", 1]);
  assert.deepEqual(at("c = 3"), ["%%\nc = 3;", 4]);
});
