/* Digital Logic tools: number converter, Boolean minimiser, and sequential simulator. The models are in blood/digital.blood. */
(function () {
  "use strict";
  const run = (op, params) => window.ToolNumbers.run("digital_tool", op, params);
  window.DigitalTools = Object.freeze({
    convertNumber: (value, format, width) => run("convertNumber", { value, format, width }),
    minimiseBoolean: (variables, minterms, dontCares) => run("minimiseBoolean", { variables, minterms, dontCares }),
    simulateSequential: params => run("simulateSequential", params)
  });
})();
