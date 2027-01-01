"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, stub, ROOT } = require("./harness");
const html = require("node:fs").readFileSync(require("node:path").join(ROOT, "index.html"), "utf8");

function setup() {
  const nodes = {}, listeners = {}, document = stub();
  function element(tag = "div") {
    const node = stub();
    node.localName = tag.toLowerCase();
    node.namespaceURI = "http://www.w3.org/1999/xhtml";
    node.style = {};
    node.value = "";
    node.childNodes = [];
    node.children = [];
    Object.defineProperty(node, "lastChild", { get: () => node.childNodes.at(-1) });
    node.setAttribute = (k, v) => { node[k] = v; };
    node.removeAttribute = k => { delete node[k]; };
    node.append = (...children) => {
      for (const c of children) if (c && typeof c === "object") c.parentNode = node;
      node.childNodes.push(...children);
      node.children = node.childNodes.filter(c => c && c.nodeType !== 3);
    };
    node.replaceChildren = (...children) => {
      node.childNodes = [];
      node.children = [];
      node.append(...children);
    };
    node.replaceWith = next => {
      const i = node.parentNode?.childNodes.indexOf(node) ?? -1;
      if (i >= 0) { if (next && typeof next === "object") next.parentNode = node.parentNode; node.parentNode.childNodes[i] = next; node.parentNode.children = node.parentNode.childNodes.filter(c => c && c.nodeType !== 3); }
    };
    node.on = {};
    node.addEventListener = (name, fn) => { node.on[name] = fn; };
    node.click = () => node.on.click?.();
    node.querySelectorAll = () => [];
    return node;
  }
  const get = document.getElementById = id => nodes[id] ||= element();
  document.createElement = element;
  document.createTextNode = data => ({ nodeType: 3, data });
  document.addEventListener = (type, fn) => (listeners[type] ||= []).push(fn);
  document.dispatchEvent = event => { for (const fn of listeners[event.type] || []) fn(event); };
  const panes = ["pages", "lessons"].map(name => {
    const button = element();
    button.dataset.notesPane = name;
    return button;
  });
  document.querySelectorAll = selector => selector === "[data-notes-pane]" ? panes : [];
  get("learn-pane-knowledge").hidden = true;
  const views = [];
  const { window, localStorage } = boot({
    scripts: ["bsd-store.js", "learn-store.js", "learn.js", "learn-knowledge.js", "notebooks.js", "command-palette.js"],
    globals: { document, crypto, confirm: () => false,
      PlannerNav: { open: view => { views.push(view); document.dispatchEvent({ type: "planner:view", detail: view }); } },
      BUET_CATALOG: { SEM_ORDER: ["L2T2"], SEMESTERS: { L2T2: { label: "L2-T2", courses: [] } }, active: () => "L2T2" } },
  });
  const page = window.Notebooks.save({ sem: "L2T2", title: "Machines", body: "Flux linkage" });
  window.LearnStore.addClaims({ kind: "session", ref: "session:example", title: "Motors" },
    [{ text: "Flux changes" }, { text: "Rotor speed" }]);
  return { window, get, views, panes, page, snapshot: () => Object.fromEntries(localStorage.map) };
}

test("Notes keeps the notebooks destination and one search, with only two Study tabs", () => {
  assert.match(html, /data-academics-link="notebooks">Notes</);
  assert.deepEqual([...html.matchAll(/data-study-tab="(.*?)"/g)].map(m => m[1]), ["sections", "sessions"]);
  const notes = html.split('id="view-notebooks"')[1].split('id="view-assistant"')[0];
  assert.equal(notes.match(/type="search"/g).length, 1);
  for (const id of ["notebooks-list", "knowledge-body", "knowledge-file", "knowledge-pick"]) assert.ok(notes.includes('id="' + id + '"'));
});

test("legacy Study and search links show lesson notes, with live counts and unchanged storage", () => {
  const { window: w, get, views, panes, snapshot } = setup();
  const before = snapshot();
  w.Learn.showTab("knowledge");
  assert.equal(views.at(-1), "notebooks");
  assert.equal(get("learn-pane-knowledge").hidden, false);
  assert.equal(get("notes-lesson-count").textContent, "(2)");
  const search = get("notebooks-search");
  search.value = " FLUX ";
  search.on.input();
  assert.equal(get("notes-page-count").textContent, "(1)");
  assert.equal(get("notes-lesson-count").textContent, "(1)");
  assert.equal(get("knowledge-body").children[0].children[1].children.at(-1).children.length, 1);
  panes[0].click();
  assert.equal(get("notes-pages").hidden, false);
  assert.equal(get("notebooks-list").children.length, 1);
  search.value = "rotor";
  search.on.input();
  assert.equal(get("notes-page-count").textContent, "(0)");
  assert.equal(get("notes-lesson-count").textContent, "(1)");
  w.CommandPalette.jumpTo(w.CommandPalette.collectItems().find(item => item.id === "study-knowledge"));
  assert.equal(get("notes-pages").hidden, true);
  assert.deepEqual(snapshot(), before);
});

test("switching Notes panes preserves an unsaved page and its discard guard", () => {
  const { window: w, get, panes, page, snapshot } = setup();
  const before = snapshot();
  w.Notebooks.open(page.id);
  const body = get("notebooks-body");
  body.value = "Unsaved text";
  body.on.input({ target: body });
  panes[1].click();
  const detail = { unsaved: [] };
  w.document.dispatchEvent({ type: "planner:unsaved-work", detail });
  assert.deepEqual(detail.unsaved, ["your notes page"]);
  panes[0].click();
  get("notebooks-close").click();
  assert.equal(get("notebooks-editor").hidden, false);
  assert.equal(body.value, "Unsaved text");
  assert.deepEqual(snapshot(), before);
});
