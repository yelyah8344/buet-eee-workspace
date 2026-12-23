"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { window } = boot({ scripts: ["engineering-picker.js"] });
const { groups, filter } = window.EngineeringPicker;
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
          return group.tools;
        }
      }));
    }
  };
  assert.deepEqual(structuredClone(groups(select)), catalog);
});

test("matches each word across the tool and group labels, ignoring case and spacing", () => {
  assert.deepEqual(structuredClone(filter(catalog, " ALIAS   sig ")), [
    { label: catalog[0].label, tools: [catalog[0].tools[0]] }
  ]);
  assert.deepEqual(structuredClone(filter(catalog, "dsp flow")), []);
  assert.deepEqual(structuredClone(filter(catalog, "  ")), catalog);
});
