"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { boot, stub, ROOT } = require("./harness");

function practice() {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) {
      const node = stub();
      node.value = "";
      node.open = false;
      node.addEventListener = (type, handler) => { node[type] = handler; };
      node.setAttribute = (name, value) => { node[name] = value; };
      nodes.set(id, node);
    }
    return nodes.get(id);
  }
  function targets(attribute, key) {
    return Object.fromEntries([...html.matchAll(new RegExp(attribute + '="([^"]+)"', "g"))].map(([, name]) => {
      const node = element(attribute + name);
      node.dataset[key] = name;
      return [name, node];
    }));
  }
  const tabs = targets("data-exam-tab", "examTab");
  const panels = targets("data-exam-panel", "examPanel");
  const document = stub();
  document.getElementById = element;
  document.querySelectorAll = selector => {
    if (selector === "[data-exam-tab]") return Object.values(tabs);
    if (selector === "[data-exam-panel]") return Object.values(panels);
    return [];
  };
  element("ct-an-form").getClientRects = () => [{}];
  const loads = [];
  const TermFinals = {
    renderList() {}, counts: () => [], missing: terms => terms,
    waiting: (_, terms) => { if (terms.length) loads.push(...terms); },
  };
  const { window } = boot({
    scripts: ["bsd-store.js", "exam-prep.js", "ct-archive.js"],
    globals: { document, TermFinals },
  });
  return { tabs, panels, element, loads, window };
}

test("legacy practice targets select one panel and My revision remembers only this visit", () => {
  const { tabs, panels, element } = practice();
  function check(tab, expected, top) {
    tabs[tab].click();
    assert.deepEqual(Object.keys(panels).filter(key => !panels[key].hidden), [expected]);
    assert.equal(tabs[top]["aria-pressed"], "true");
    assert.equal(tabs[expected]["aria-pressed"], "true");
    assert.equal(element("exam-revision").hidden, top !== "my-revision");
  }
  check("my-revision", "sets", "my-revision");
  for (const target of ["sets", "mistakes", "revision"]) {
    check("bank", "bank", "bank");
    check(target, target, "my-revision");
    check("ct", "ct", "ct");
    check("my-revision", target, "my-revision");
  }
  const fresh = practice();
  fresh.tabs["my-revision"].click();
  assert.equal(fresh.panels.sets.hidden, false);
});

test("analytics requests the archive only after the bank disclosure opens", () => {
  const { tabs, panels, element, loads, window } = practice();
  const details = element("exam-analytics");
  tabs.ct.click();
  tabs.analytics.click();
  assert.equal(panels.bank.hidden, false);
  window.CtArchive.renderAnalytics();
  assert.deepEqual(loads, []);
  details.open = true;
  details.toggle();
  assert.deepEqual(loads, ["L1T1"]);
  tabs.mistakes.click();
  assert.equal(details.open, false);
  window.CtArchive.renderAnalytics();
  assert.deepEqual(loads, ["L1T1"]);
});
