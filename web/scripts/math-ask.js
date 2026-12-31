/* The Math solver: typed questions and guided first-year problems. The models are in blood/ask.blood, blood/algebra.blood, blood/roots.blood and blood/course.blood. */
(function () {
  "use strict";
  const run = (op, params) => window.ToolNumbers.run("ask_tool", op, params);
  window.MathAsk = Object.freeze({
    topics: run("topics", {}),
    courseSolution: (topic, inputs) => run("course", { topic, inputs }),
    // Maths comes back as { text, tex }: text for the calculations, with the unknown written as x, and tex for the page.
    read: question => run("read", { question }),
    // Without bounds this uses the range in the question, or looks everywhere.
    solutions: (question, from, to) => run("solutions", { question, from, to })
  });
})();
