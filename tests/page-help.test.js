// Every page in the menu has its own help, and its splash is remembered on this device only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "..", "web", file), "utf8");
const html = read("index.html"), tour = read("scripts/welcome-tour.js");
const helped = new Set([...tour.matchAll(/\{ id: "[^"]+", view: "([^"]+)"/g)].map(match => match[1]));

test("every page that can be opened has its own help", () => {
  const pages = [...html.matchAll(/<\w+ [^>]*?id="view-([^"]+)"([^>]*)>/g)].filter(match => !match[2].includes("data-retired")).map(match => match[1]);
  assert.ok(pages.length > 10);
  assert.deepEqual(pages.filter(page => !helped.has(page)), []);
});

test("every help step names something that exists in the page or a script", () => {
  const scripts = fs.readdirSync(path.join(__dirname, "..", "web", "scripts")).filter(file => file !== "welcome-tour.js").map(file => read("scripts/" + file)).join("\n");
  const ids = [...tour.matchAll(/(?:target|fallback): "#([\w-]+)"/g)].map(match => match[1]);
  assert.ok(ids.length > 30);
  assert.deepEqual(ids.filter(id => !html.includes(`id="${id}"`) && !scripts.includes(id)), []);
});

test("seen splashes stay out of planner data, sync and backups", () => {
  const key = tour.match(/PAGES_KEY = "([^"]+)"/)[1];
  assert.ok(!key.startsWith("bsd_"));
  assert.doesNotMatch(tour, /BSDStore[^\n]*PAGES_KEY/);
});
