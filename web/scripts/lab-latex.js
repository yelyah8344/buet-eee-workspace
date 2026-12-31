/* Turns a finished lab report into LaTeX source. The work is done in Blood (blood/lab_report.blood). */
(function () {
  "use strict";

  const tool = (op, input) => window.PlannerBlood.ask("lab_tool", op, input);

  window.LabLatex = Object.freeze({
    build: input => tool("latex", input),
    escapeText: value => tool("escape", { text: String(value ?? "") }),
    BANGLA: tool("bangla"),
  });
})();
