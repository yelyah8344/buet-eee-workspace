"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window } = boot({ scripts: ["bsd-store.js", "programming-labs.js", "numlab.js"], globals: { TextEncoder } });
const { highlight, sectionAt, exportName } = window.NumericCodeLab;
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

test("exported scripts get a name the Windows app saves", () => {
  for (const [name, file] of [["script", "script.m"], ["Lab 3_a-b", "Lab 3_a-b.m"], ["old.M", "old.m"], ["লাব", "লাব.m"],
    ["../a:b", "___a_b.m"], ["run.exe", "run_exe.m"], ["lab (new)", "lab _new_.m"], [".m", "script.m"]])
    assert.equal(exportName(name), file);
});

test("Numeric Lab opens only while a BUET EEE account is signed in", () => {
  const nodes = new Map();
  const make = (localName = "div") => {
    const attrs = new Map(), on = new Map();
    const node = { localName, attrs, dataset: {}, hidden: false, classList: { contains: name => name === "active" }, children: [],
      setAttribute: (k, v) => attrs.set(k, v), removeAttribute: k => attrs.delete(k), getAttribute: k => attrs.get(k) ?? null,
      addEventListener: (type, fn) => on.set(type, fn), append(...kids) { this.children.push(...kids); },
      prepend(child) { child.parentNode = this; this.children.unshift(child); }, remove() { this.parentNode = null; },
      replaceWith(next) { const i = this.parentNode?.children.indexOf(this) ?? -1; if (i >= 0) { next.parentNode = this.parentNode; this.parentNode.children[i] = next; } },
      querySelectorAll: () => [] };
    return node;
  };
  const get = id => { if (!nodes.has(id)) nodes.set(id, make()); return nodes.get(id); };
  const { window: w } = boot({ scripts: ["bsd-store.js", "programming-labs.js"], globals: { TextEncoder } });
  const tabs = ["numeric", "cpp"].map(kind => {
    const tab = make("button");
    tab.dataset.codeTab = kind;
    tab.setAttribute("aria-controls", kind === "numeric" ? "num-panel" : "cpp-panel");
    return tab;
  });
  get("view-programming").querySelectorAll = () => tabs;
  w.document.getElementById = get;
  w.document.createElement = make;
  w.document.createTextNode = data => ({ nodeType: 3, data });
  let opened = 0, cpp = 0, signedIn = false, ready = false;
  w.NumericCodeLab = { open() { opened++; } };
  w.CppCodeLab = { open() { cpp++; } };
  w.PlannerAccount = { ready: () => ready, signedIn: () => signedIn };
  const session = () => w.document.dispatchEvent({ type: "planner:account-session" });
  const locked = () => get("num-panel").attrs.has("data-locked");

  w.document.dispatchEvent({ type: "DOMContentLoaded" });
  assert.ok(locked(), "locked until the session is known");
  ready = true; session();
  assert.ok(locked());
  assert.equal(opened, 0);
  w.ProgrammingLabs.select("cpp");
  assert.equal(cpp, 1, "C/C++ Lab stays open to everyone");
  w.ProgrammingLabs.select("numeric");
  assert.equal(opened, 0);
  signedIn = true; session();
  assert.ok(!locked());
  assert.equal(opened, 1);
  signedIn = false; session();
  assert.ok(locked(), "signing out locks it again");
});
