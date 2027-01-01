// Every page in the menu has its own help, and nothing but the first-launch card opens by itself.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { boot, stub } = require("./harness.js");

const read = file => fs.readFileSync(path.join(__dirname, "..", "web", file), "utf8");
const html = read("index.html"), tour = read("scripts/welcome-tour.js");
const sections = boot({ scripts: ["bsd-store.js", "welcome-tour.js"] }).window.PlannerWelcome.sections;
const helped = new Set(sections.map(sec => sec.view));

test("every page that can be opened has its own help", () => {
  const pages = [...html.matchAll(/<\w+ [^>]*?id="view-([^"]+)"/g)].map(match => match[1]);
  assert.ok(pages.length > 10);
  assert.deepEqual(pages.filter(page => !helped.has(page)), []);
});

test("every help step names something that exists in the page or a script", () => {
  const scripts = fs.readdirSync(path.join(__dirname, "..", "web", "scripts")).filter(file => file !== "welcome-tour.js").map(file => read("scripts/" + file)).join("\n");
  const ids = sections.flatMap(sec => sec.steps.flatMap(step => [step.target, step.fallback]
    .filter(sel => sel && sel.startsWith("#"))
    .map(sel => sel.match(/^#([\w-]+)/)[1])));
  assert.ok(ids.length > 30);
  assert.deepEqual([...ids.filter(id => !html.includes(`id="${id}"`) && !scripts.includes(id))], []);
});

// Boots the shipped script with a stand-in store and reports what it opened and which term it chose.
function firstLaunch(saved, notice = "") {
  const window = boot({ scripts: ["planner-blood.js", "planner-view.js"] }).window;
  const chosen = [], store = { ...saved }, timers = [];
  const select = { dispatchEvent() { chosen.push(this.value); } };
  const getElementById = window.document.getElementById;
  Object.assign(window, {
    cancelAnimationFrame() {},
    setTimeout: fn => timers.push(fn), // run by hand, so cards draw on the stub page
    BSDStore: { getItem: key => store[key] ?? null, setItem: (key, value) => { store[key] = value; }, snapshot: () => ({ ...store }), notice: () => notice },
    BUET_CATALOG: { SEM_ORDER: ["L1T1", "L2T2"], SEMESTERS: { L1T1: { label: "L-1 T-1" }, L2T2: { label: "L-2 T-2" } } },
  });
  window.document.getElementById = id => id === "semester-select" ? select : getElementById(id);
  const on = {};
  const element = stub();
  element.addEventListener = (type, fn) => { on[type] = fn; };
  window.document.createElement = () => element;
  vm.runInContext(tour, window);
  on.submit = null;
  timers.splice(0).forEach(fn => fn());
  return { opened: Boolean(on.submit), chosen, store, start: term => on.submit({ preventDefault() {}, target: { elements: { term: { value: term } } } }) };
}

test("the first launch asks for the term and uses the answer", () => {
  const first = firstLaunch({ bsd_learn_notes_migrated_v1: "true" });
  assert.equal(first.opened, true);
  assert.equal(first.store.bsd_welcome_seen_v1, "1");
  first.start("L2T2");
  assert.deepEqual(first.chosen, ["L2T2"]);
});

test("anyone with saved data, or who saw the old welcome, is not asked", () => {
  for (const saved of [{ bsd_welcome_seen_v1: "1" }, { bsd_active_sem_v1: "L2T1" }, { bsd_tuitions_v1: "[]" }]) {
    assert.equal(firstLaunch(saved).opened, false);
  }
  assert.equal(firstLaunch({}, "Planner data is not being saved to a file").opened, false);
});

test("data that arrives while the card is open wins over the answer", () => {
  const first = firstLaunch({});
  first.store.bsd_active_sem_v1 = "L1T1";
  first.start("L2T2");
  assert.deepEqual(first.chosen, []);
});

test("the website names browser reminders, not Windows ones", () => {
  const step = sections.flatMap(sec => sec.steps).find(s => s.title === "Windows reminders");
  assert.ok(step);
  assert.equal(step.web?.title, "Browser reminders");
});
