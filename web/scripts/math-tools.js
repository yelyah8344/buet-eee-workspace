/* Matrix, complex number, differential equation and statistics tools. The models are in blood/linear.blood and blood/maths.blood. */
(function () {
  "use strict";
  const run = (op, params) => window.ToolNumbers.run("maths_tool", op, params);
  const pair = z => (z && typeof z === "object" ? z.re + "," + z.im : z);
  window.MathTools = Object.freeze({
    matrix: (op, a, b = "") => window.ToolNumbers.run("matrix_tool", op, { a, b }),
    // Each number is { re, im } or polar text such as 5<30.
    complex: (op, a, b, unit = "deg") => run(op, { a: pair(a), b: pair(b), unit }),
    ode: params => run("ode", params),
    statsSummary: values => run("stats", { values }),
    normalProb: (mean, stddev, x, upper) => run("normal", { mean, stddev, x, upper }),
    binomialProb: (n, p, k) => run("binomial", { n, p, k }),
    poissonProb: (lambda, k) => run("poisson", { lambda, k })
  });
})();
