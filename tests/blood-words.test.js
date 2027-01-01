// Fixed lists, short sentences and the sync decision that Blood answers.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { boot } = require("./harness");
const core = boot({ scripts: ["planner-view.js"] }).window.PlannerBlood;
const ask = (op, input) => core.ask("screen_tool", op, input);
const scripts = path.join(__dirname, "../web/scripts");
const pages = fs.readdirSync(scripts).filter(name => name.endsWith(".js") && name !== "planner-blood.js").map(name => fs.readFileSync(path.join(scripts, name), "utf8"));

test("every fixed list and sentence the pages ask for exists", () => {
  const lists = pages.flatMap(text => [...text.matchAll(/"fixed", \{ name: "(\w+)" \}/g)].map(match => match[1]));
  const words = pages.flatMap(text => [...text.matchAll(/\b(?:acsWord|say)\("(\w+)"/g)].map(match => match[1]));
  assert.ok(lists.length >= 12 && words.length >= 50);
  for (const name of lists) assert.ok(ask("fixed", { name }), name);
  for (const key of words) assert.ok(ask("words", { key }), key);
});

test("dollar signs, quotes and line breaks in the lists survive", () => {
  assert.match(ask("fixed", { name: "tutorPrompts" }).base, /between \$\.\.\.\$ or \$\$\.\.\.\$\$/);
  assert.match(ask("fixed", { name: "cppExamples" })["Sum numbers with scanf (C)"].code, /\n {4}printf\("%d\\n", sum\);\n/);
});

test("sentences keep typed text as it is", () => {
  assert.equal(ask("words", { key: "codeSent", email: "a<b>\"&$x", handoff: true }), "Code sent to a<b>\"&$x. Check Inbox and Junk. Type it in the Windows app.");
  assert.equal(ask("words", { key: "unsavedPlace", page: "" }), "an open form");
  assert.equal(ask("words", { key: "noteSource", label: "Notes", page: "12" }), "Source: Notes (PDF page 12)");
  assert.equal(ask("words", { key: "classDates", start: "2027-01-02", end: "2027-04-30", breakStart: "2027-02-27", breakEnd: "2027-03-19" }),
    "Class dates · 2027-01-02 to 2027-04-30 · break 2027-02-27 to 2027-03-19");
});

test("sync never replaces edits from both sides without asking", () => {
  const plan = input => ask("syncPlan", input);
  for (let bits = 0; bits < 128; bits++) {
    const [remote, otherSalt, firstTime, hadCopy, otherRev, edited, realData] = Array.from({ length: 7 }, (_, i) => Boolean(bits >> i & 1));
    if (firstTime && hadCopy) continue; // a first sync has seen no copy
    const theirs = firstTime ? remote : otherRev, ours = firstTime || edited;
    const wanted = remote && otherSalt ? "passphraseChanged" : !remote && hadCopy ? "deletedElsewhere" : !theirs ? (ours ? "upload" : "upToDate")
      : !ours || firstTime && !realData ? "download" : "conflict";
    assert.equal(plan({ remote, otherSalt, firstTime, hadCopy, otherRev, edited, realData }), wanted, bits.toString(2));
  }
});
