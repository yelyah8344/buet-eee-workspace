/* Runs the Engineering Tools models in Blood. Loaded before them. */
(function () {
  "use strict";

  // Runs one tool in Blood. Numbers travel as text, so a value that is not a number still gets its message.
  const core = window.PlannerBlood;
  const asText = value => value == null ? value : Array.isArray(value) ? value.map(item => String(item ?? "")) : String(value);
  function run(tool, op, params) {
    const result = core.records(core[tool], { op, params: Object.fromEntries(Object.entries(params).map(([key, value]) => [key, asText(value)])) });
    if (!result) throw new Error("This tool could not read its inputs.");
    if (result.error) throw new Error(result.error);
    for (const key in result) if (/^(?:-?Infinity|NaN)$/.test(result[key])) result[key] = Number(result[key]); // JSON has neither
    return result;
  }

  window.ToolNumbers = Object.freeze({ run });
})();
