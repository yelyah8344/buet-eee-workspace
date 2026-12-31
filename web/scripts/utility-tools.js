/* Unit converter, constants, resistor codes, standard values and formula library. The models and tables are in blood/utility.blood and blood/library.blood. */
(function () {
  "use strict";
  const run = (op, params) => window.ToolNumbers.run("utility_tool", op, params);
  const tool = op => (params = {}) => run(op, params);
  window.UtilityTools = Object.freeze({
    unitNames: category => run("unitNames", { category }).units,
    convertUnit: tool("convertUnit"),
    searchConstants: (query, category) => run("searchConstants", { query, category }),
    searchFormulas: (query, subject) => run("searchFormulas", { query, subject }),
    decodeResistor: tool("decodeResistor"),
    encodeResistor: tool("encodeResistor"),
    nearestEValue: tool("nearestEValue"),
    dividerPairs: tool("dividerPairs")
  });
})();
