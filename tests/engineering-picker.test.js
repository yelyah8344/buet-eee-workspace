"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { boot, ROOT } = require("./harness");

const { window } = boot({ scripts: ["engineering-picker.js"] });
const { groups, filter, termFirst } = window.EngineeringPicker;
const catalog = [
  { label: "Signals and DSP", tools: [
    { value: "sampling", label: "Sampling and aliasing demo" },
    { value: "fir", label: "FIR windowed-sinc filter design" }
  ] },
  { label: "Power Systems", tools: [{ value: "loadflow", label: "Load flow" }] }
];

test("reads grouped option values and labels from the select", () => {
  const select = {
    querySelectorAll(selector) {
      assert.equal(selector, "optgroup");
      return catalog.map(group => ({
        label: group.label,
        querySelectorAll(selector) {
          assert.equal(selector, "option");
          return group.tools.map(tool => ({ ...tool, dataset: {} }));
        }
      }));
    }
  };
  assert.deepEqual(structuredClone(groups(select)).map(group => ({ ...group, tools: group.tools.map(({ value, label }) => ({ value, label })) })), catalog);
});

test("reads a tool's calculations, courses and search words, and finds it by any of them", () => {
  const option = { value: "acpower", label: "AC power", dataset: { parts: "threephase:Three-phase loads;pf:Power factor", courses: "EEE 105,EEE 305", keywords: "wye" } };
  const read = groups({ querySelectorAll: () => [{ label: "Circuits", querySelectorAll: () => [option] }] });
  assert.deepEqual(structuredClone(read[0].tools[0].parts), [{ id: "threephase", label: "Three-phase loads" }, { id: "pf", label: "Power factor" }]);
  for (const query of ["factor", "wye", "circuits ac"]) assert.equal(filter(read, query).length, 1);
});

test("puts the active term's tools first, once each", () => {
  const tool = (value, ...courses) => ({ value, label: value, courses });
  const list = [{ label: "Maths", tools: [tool("stats", "MATH 357")] }, { label: "Power", tools: [tool("fault", "EEE 305"), tool("motor", "EEE 205")] }];
  assert.deepEqual(structuredClone(termFirst(list, "This term", ["EEE 205", "MATH 357"])).map(group => [group.label, group.tools.map(t => t.value)]),
    [["This term", ["stats", "motor"]], ["Power", ["fault"]]]);
  assert.equal(termFirst(list, "This term", []), list);
});

test("matches each word across the tool and group labels, ignoring case and spacing", () => {
  assert.deepEqual(structuredClone(filter(catalog, " ALIAS   sig ")), [
    { label: catalog[0].label, tools: [catalog[0].tools[0]] }
  ]);
  assert.deepEqual(structuredClone(filter(catalog, "dsp flow")), []);
  assert.deepEqual(structuredClone(filter(catalog, "  ")), catalog);
});

// Checked against the 2023 BUET EEE curriculum on 2026-12-24. Electives have no code in the catalog, so L-4 T-2 has no list.
test("each term lists only tools its courses cover", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const app = fs.readFileSync([path.join(ROOT, "scripts", "app.js"), path.join(ROOT, "app.js")].find(fs.existsSync), "utf8");
  const tools = [...html.matchAll(/<option value="(\w+)"[^>]* data-courses="([^"]+)"/g)].map(([, value, codes]) => ({ value, codes: codes.split(",") }));
  const terms = app.slice(app.indexOf("SEMESTERS={"), app.indexOf("var SEM_ORDER")).split(/^(?=L\dT\d:)/m).slice(1);
  const lists = Object.fromEntries(terms.map(term => {
    const codes = [...term.matchAll(/code:"([^"]+)"/g)].map(match => match[1]);
    return [term.slice(0, 4), tools.filter(tool => tool.codes.some(code => codes.includes(code))).map(tool => tool.value).join(" ")];
  }));
  assert.deepEqual(lists, {
    L1T1: "circuitlab resistors math complex",
    L1T2: "circuitlab acpower math complex fieldmap",
    L2T1: "circuitlab math matrix complex transformer induction signals controls devices",
    L2T2: "circuitlab stats dcmachine syncmachine fieldmap",
    L3T1: "perunit txline fault loadflow signals modulate infotheory devices",
    L3T2: "powerelec controls logicsim kmap numconv devices",
    L4T1: "numconv modulate",
    L4T2: ""
  });
});
