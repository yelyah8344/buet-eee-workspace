/* Offline models for the planner's Engineering Tools and the runnable blocks in Notebooks. The models are in blood/solver.blood. */
(function () {
  "use strict";
  const run = (op, params) => window.ToolNumbers.run("solver_tool", op, params);
  window.EngineeringTools = Object.freeze({
    circuit: source => run("circuit", { source }),
    constant: (text, label) => run("constant", { text, label }).value,
    math: (expression, mode, from, to) => run("math", { expression, mode, from, to }).value,
    graph: (expression, from, to) => run("graph", { expression, from, to }),
    dsp: (samples, rate, windowName) => run("dsp", { samples, rate, window: windowName }),
    control: (gain, frequency, damping) => run("control", { gain, frequency, damping }),
    logic: (inputs, outputs, gates) => run("logic", { inputs, outputs, gates })
  });
})();
