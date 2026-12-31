"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["tool-numbers.js", "math-tools.js"] });
const {
  matrix,
  complex,
  ode,
  statsSummary,
  normalProb,
  binomialProb,
  poissonProb
} = window.MathTools;

const close = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + " vs " + expected);

function assertMatrixClose(actual, expected, tolerance = 1e-8) {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i++) {
    assert.equal(actual[i].length, expected[i].length);
    for (let j = 0; j < expected[i].length; j++) {
      close(actual[i][j], expected[i][j], tolerance);
    }
  }
}

test("matrix addition, multiplication, determinant, inverse, rank, and Ax=b match textbook answers", () => {
  assertMatrixClose(matrix("add", "1 2\n3 4", "5 6\n7 8").value, [[6, 8], [10, 12]]);
  assertMatrixClose(
    matrix("multiply", "1 2 3\n4 5 6", "7 8\n9 10\n11 12").value,
    [[58, 64], [139, 154]]
  );
  close(matrix("determinant", "6 1 1\n4 -2 5\n2 8 7").value, -306);
  close(matrix("determinant", "1 2 3\n4 5 6\n7 8 9").value, 0);

  assertMatrixClose(matrix("inverse", "4 7\n2 6").value, [[0.6, -0.7], [-0.2, 0.4]]);
  assertMatrixClose(
    matrix("inverse", "1 2 3\n0 1 4\n5 6 0").value,
    [[-24, 18, 5], [20, -15, -4], [-5, 4, 1]]
  );

  assert.equal(matrix("rank", "1 2 3\n2 4 6\n1 1 1").value, 2);
  assert.equal(matrix("rank", "1 2 3 4\n2 4 6 8").value, 1);
  assert.equal(matrix("rank", "0 0\n0 0").value, 0);

  const sol = matrix("system", "2 1 -1\n-3 -1 2\n-2 1 2", "8\n-11\n-3").value;
  close(sol[0], 2);
  close(sol[1], 3);
  close(sol[2], -1);
});

test("matrix eigenvalues compute real roots and complex conjugate pairs", () => {
  const real2 = matrix("eigenvalues", "4 1\n2 3").value;
  close(real2[0].re, 5); close(real2[0].im, 0);
  close(real2[1].re, 2); close(real2[1].im, 0);

  const pair2 = matrix("eigenvalues", "1 -2\n2 1").value;
  close(pair2[0].re, 1); close(pair2[0].im, 2);
  close(pair2[1].re, 1); close(pair2[1].im, -2);

  const sym3 = matrix("eigenvalues", "2 1 0\n1 2 1\n0 1 2").value;
  close(sym3[0].re, 2 + Math.SQRT2); close(sym3[0].im, 0);
  close(sym3[1].re, 2); close(sym3[1].im, 0);
  close(sym3[2].re, 2 - Math.SQRT2); close(sym3[2].im, 0);

  const cyc3 = matrix("eigenvalues", "0 0 1\n1 0 0\n0 1 0").value;
  close(cyc3[0].re, 1); close(cyc3[0].im, 0);
  close(cyc3[1].re, -0.5); close(cyc3[1].im, Math.sqrt(3) / 2);
  close(cyc3[2].re, -0.5); close(cyc3[2].im, -Math.sqrt(3) / 2);

  const block4 = matrix("eigenvalues", "3 0 0 0\n0 1 -1 0\n0 1 1 0\n0 0 0 -2").value;
  close(block4[0].re, 3); close(block4[0].im, 0);
  close(block4[1].re, 1); close(block4[1].im, 1);
  close(block4[2].re, 1); close(block4[2].im, -1);
  close(block4[3].re, -2); close(block4[3].im, 0);
});

test("matrix rejects malformed, mismatched, oversized, and singular inputs", () => {
  assert.throws(() => matrix("add", "", "1"), /cannot be empty/);
  assert.throws(() => matrix("determinant", "1 2\n3"), /columns, expected/);
  assert.throws(() => matrix("add", "1 2\n3 4", "1 2 3\n4 5 6"), /same dimensions/);
  assert.throws(() => matrix("multiply", "1 2\n3 4", "1 2\n3 4\n5 6"), /columns of A/);
  assert.throws(() => matrix("determinant", "1 2 3\n4 5 6"), /square matrix/);
  assert.throws(() => matrix("inverse", "1 2\n2 4"), /singular/);
  assert.throws(() => matrix("system", "1 2\n3 4", "1 2 3"), /2 values/);
  const big = Array.from({ length: 13 }, () => "1").join("\n");
  assert.throws(() => matrix("rank", big), /at most 12 rows/);
});

test("complex calculator handles rectangular, polar, arithmetic, power, and conversions", () => {
  const conv = complex("convert", { re: 3, im: 4 }, "", "deg");
  close(conv.re, 3); close(conv.im, 4); close(conv.magnitude, 5);
  close(conv.angleDeg, Math.atan2(4, 3) * 180 / Math.PI);

  const polarDeg = complex("convert", "5 < 60", "", "deg");
  close(polarDeg.re, 2.5);
  close(polarDeg.im, 2.5 * Math.sqrt(3));

  const polarRad = complex("convert", "2 < " + (Math.PI / 3), "", "rad");
  close(polarRad.re, 1);
  close(polarRad.im, Math.sqrt(3));

  const sciImag = complex("convert", { re: 0, im: "1.5e-2" }, "", "deg");
  close(sciImag.re, 0); close(sciImag.im, 0.015);

  const sum = complex("add", { re: 3, im: 4 }, { re: 1, im: -2 }, "deg");
  close(sum.re, 4); close(sum.im, 2);

  const diff = complex("subtract", { re: 3, im: 4 }, { re: 1, im: -2 }, "deg");
  close(diff.re, 2); close(diff.im, 6);

  const prod = complex("multiply", { re: 3, im: 4 }, { re: 1, im: -2 }, "deg");
  close(prod.re, 11); close(prod.im, -2);

  const quot = complex("divide", { re: 3, im: 4 }, { re: 1, im: -2 }, "deg");
  close(quot.re, -1); close(quot.im, 2);

  const sq = complex("power", { re: 1, im: 1 }, { re: 2, im: 0 }, "deg");
  close(sq.re, 0); close(sq.im, 2);

  const pwrPolar = complex("power", "2 < 30", { re: 3, im: 0 }, "deg");
  close(pwrPolar.re, 0); close(pwrPolar.im, 8);

  const ii = complex("power", { re: 0, im: 1 }, { re: 0, im: 1 }, "rad");
  close(ii.re, Math.exp(-Math.PI / 2)); close(ii.im, 0);

  assert.throws(() => complex("divide", { re: 1, im: 1 }, { re: 0, im: 0 }, "deg"), /divide by zero/);
  assert.throws(() => complex("power", { re: 0, im: 0 }, { re: 0, im: 0 }, "deg"), /Zero cannot/);
  assert.throws(() => complex("convert", "-5 < 30", "", "deg"), /zero or positive/);
  assert.throws(() => complex("add", { re: 3, im: "4k" }, { re: 1, im: 0 }, "deg"), /Imaginary part must be/);
});

test("ODE RK4 solves first-order and second-order IVPs accurately", () => {
  const expGrow = ode({ order: 1, expression: "y", x0: 0, x1: 1, y0: 1, steps: 100 });
  close(expGrow.finalY, Math.E, 1e-8);

  const gaussDecay = ode({ order: 1, expression: "-2*x*y", x0: 0, x1: 1, y0: 1, steps: 100 });
  close(gaussDecay.finalY, Math.exp(-1), 1e-7);

  const linear1 = ode({ order: 1, expression: "-y + cos(x)", x0: 0, x1: 1, y0: 1, steps: 100 });
  close(linear1.finalY, 0.5 * (Math.sin(1) + Math.cos(1) + Math.exp(-1)), 1e-7);

  const harmonic = ode({ order: 2, expression: "-y", x0: 0, x1: Math.PI / 2, y0: 1, dy0: 0, steps: 100 });
  close(harmonic.finalY, 0, 1e-7);
  close(harmonic.finalDy, -1, 1e-7);

  const damped = ode({ order: 2, expression: "-2*v - 5*y", x0: 0, x1: 1, y0: 1, dy0: 0, steps: 200 });
  close(damped.finalY, Math.exp(-1) * (Math.cos(2) + 0.5 * Math.sin(2)), 1e-7);

  assert.throws(() => ode({ order: 1, expression: "y", x0: 1, x1: 1, y0: 1, steps: 10 }), /greater than initial/);
  assert.throws(() => ode({ order: 1, expression: "y", x0: 0, x1: 1, y0: 1, steps: 2001 }), /between 1 and 2000/);
  assert.throws(() => ode({ order: 1, expression: "process.exit()", x0: 0, x1: 1, y0: 1, steps: 10 }), /Invalid ODE expression/);
  assert.throws(() => ode({ order: 1, expression: "y^2", x0: 0, x1: 2, y0: 1, steps: 100 }), /diverged|undefined/);
});

test("statistics summary and Normal, Binomial, Poisson distributions match exact formulas", () => {
  const s = statsSummary("10, 12, 14, 15, 18, 21");
  assert.equal(s.count, 6);
  close(s.sum, 90);
  close(s.mean, 15);
  close(s.median, 14.5);
  close(s.min, 10);
  close(s.max, 21);
  close(s.range, 11);
  close(s.q1, 12);
  close(s.q3, 18);
  close(s.iqr, 6);
  close(s.sampleVariance, 16);
  close(s.sampleStdDev, 4);
  close(s.populationVariance, 80 / 6);
  close(s.populationStdDev, Math.sqrt(80 / 6));
  close(s.standardError, 4 / Math.sqrt(6));

  const single = statsSummary("7");
  assert.equal(single.sampleStdDev, null);
  close(single.populationStdDev, 0);

  const z0 = normalProb("0", "1", "0");
  close(z0.pdf, 1 / Math.sqrt(2 * Math.PI));
  close(z0.cdf, 0.5);
  close(z0.upperTail, 0.5);

  const z196 = normalProb("10", "2", "13.92");
  close(z196.z, 1.96);
  close(z196.cdf, 0.9750021048517795, 1e-10);
  close(z196.upperTail, 0.0249978951482204, 1e-10);

  const band = normalProb("0", "1", "-1", "1");
  close(band.interval, 0.6826894921370859, 1e-10);

  const tail = normalProb("0", "1", "-6");
  close(tail.cdf, 9.865876450376946e-10, 1e-14);

  const bin = binomialProb("4", "0.5", "2");
  close(bin.pmf, 0.375);
  close(bin.less, 0.3125);
  close(bin.cdf, 0.6875);
  close(bin.atLeast, 0.6875);
  close(bin.greater, 0.3125);
  close(bin.mean, 2);
  close(bin.variance, 1);

  close(binomialProb("5", "0", "0").pmf, 1);
  close(binomialProb("5", "1", "5").pmf, 1);

  const pois = poissonProb("3", "2");
  close(pois.pmf, 4.5 * Math.exp(-3));
  close(pois.less, 4 * Math.exp(-3));
  close(pois.cdf, 8.5 * Math.exp(-3));
  close(pois.greater, 1 - 8.5 * Math.exp(-3));
  close(pois.atLeast, 1 - 4 * Math.exp(-3));

  const largePois = poissonProb("500", "500");
  assert.ok(Number.isFinite(largePois.pmf) && largePois.pmf > 0);
  close(largePois.cdf + largePois.greater, 1, 1e-10);

  assert.throws(() => statsSummary(""), /numeric values/);
  assert.throws(() => normalProb("0", "0", "1"), /positive/);
  assert.throws(() => normalProb("0", "1", "2", "1"), /greater than or equal/);
  assert.throws(() => binomialProb("4", "1.2", "2"), /between 0 and 1/);
  assert.throws(() => binomialProb("4", "0.5", "5"), /between 0 and 4/);
  assert.throws(() => poissonProb("0", "1"), /positive/);
});

const plain = v => JSON.parse(JSON.stringify(v));
const mul = (a, b) => a.map(row => b[0].map((_, j) => row.reduce((sum, x, k) => sum + x * b[k][j], 0)));
const parse = text => text.split(";").map(row => row.trim().split(" ").map(Number));
const T = a => a[0].map((_, j) => a.map(row => row[j]));
const eye = n => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => +(i === j)));

test("REF and RREF record row operations, skipped pivots and the inverse augmentation", () => {
  const a = "0 0 3; 0 2 4; 0 1 2";
  const ref = matrix("ref", a), reduced = matrix("rref", a);
  assertMatrixClose(ref.rows, [[0,1,2],[0,0,1],[0,0,0]]);
  assertMatrixClose(reduced.rows, [[0,1,0],[0,0,1],[0,0,0]]);
  assert.deepEqual(plain(reduced.pivots), [1,2]);
  assert.deepEqual(plain(reduced.free), [0]);
  assert.equal(ref.walkthrough[1].text, "R2 ↔ R1");
  assertMatrixClose(ref.walkthrough[0].rows, [[0,0,3],[0,2,4],[0,1,2]]);
  const inv = matrix("inverse", "0 2;1 3");
  assertMatrixClose(inv.walkthrough.at(-3).rows, [[1,0,-1.5,1],[0,1,0.5,0]]);
  assertMatrixClose(matrix("rref","0 0;0 0").rows, [[0,0],[0,0]]);
});

test("general systems distinguish inconsistent, unique, and free-variable solutions", () => {
  const a = "1 2 1;2 4 2;0 1 1";
  const many = matrix("system", a, "4 8 2");
  assert.equal(many.solution, "infinite");
  assert.deepEqual(plain(many.value), [0,2,0]);
  assertMatrixClose(many.basis, [[1,-1,1]]);
  assert.equal(matrix("system", a, "4 9 2").solution, "none");
  const tall = matrix("system", "1 0;0 1;1 1", "1 2 3");
  assert.equal(tall.solution, "unique");
  assert.deepEqual(plain(tall.value), [1,2]);
  const mesh = matrix("cramer", "3 -1;-1 4", "5 10");
  assert.equal(mesh.det, 11);
  assert.deepEqual(plain(mesh.determinants), [30,35]);
  assert.throws(() => matrix("cramer","1 2;2 4","3 6"), /nonzero/);
});

test("original pivot columns span the range and the kernel solves Ax = 0", () => {
  const a = "0 2 4;0 3 6", out = matrix("bases", a);
  assertMatrixClose(out.columns, [[2],[3]]);
  assertMatrixClose(mul([[0,2,4],[0,3,6]], T(out.basis)), [[0,0],[0,0]]);
  assert.equal(matrix("rank", a).nullity, 2);
  const t = matrix("transform", "1 0 1;0 1 1", "1 2 3");
  assert.deepEqual(plain(t.value), [4,5]);
  assert.equal(t.onto, true);
  assert.equal(t.injective, false);
  assertMatrixClose(matrix("similarity","2 1;1 2","1 1;1 -1").value, [[3,0],[0,1]]);
});

test("Cayley-Hamilton, polynomials and positive, zero and negative powers", () => {
  const a = "2 1 0;1 2 0;0 0 4", ch = matrix("cayley", a);
  assert.deepEqual(plain(ch.coefficients), [1,-8,19,-12]);
  assert.equal(ch.residualSize, 0);
  assertMatrixClose(ch.inverse, matrix("inverse", a).value);
  assert.equal(matrix("cayley", "1 2;2 4").inverse, null);
  assertMatrixClose(matrix("cayley","5").inverse, [[0.2]]);
  assertMatrixClose(matrix("polynomial","2 1;1 2","1 -4 3").value, [[0,0],[0,0]]);
  assertMatrixClose(matrix("power","1 1;0 1","4").value, [[1,4],[0,1]]);
  assertMatrixClose(matrix("power",a,"0").value, eye(3));
  assertMatrixClose(matrix("power",a,"-1").value, ch.inverse);
  assert.throws(() => matrix("power",a,"0.5"), /integer/);
  assert.throws(() => matrix("cayley", "1 2"), /square/);
});

test("trace, transpose, difference, cofactors and pivoted LU", () => {
  const a = "0 2 1;1 1 0;3 9 2", m = parse(a);
  assert.equal(matrix("trace", a).value, 3);
  assertMatrixClose(matrix("transpose","1 2 3").value,[[1],[2],[3]]);
  assertMatrixClose(matrix("subtract","1 2","3 1").value,[[-2,1]]);
  const adj = matrix("adjugate", a);
  assertMatrixClose(mul(m, adj.value), eye(3).map(row => row.map(v => v * adj.det)));
  assertMatrixClose(matrix("adjugate","0").value,[[1]]);
  const {p,l,u} = matrix("lu", a);
  assertMatrixClose(mul(p,m), mul(l,u));
});

test("Gram-Schmidt, least squares, tomography and vector geometry", () => {
  const a = "1 0;1 1;1 2;1 3", {q,r} = matrix("qr",a);
  assertMatrixClose(mul(T(q),q), eye(2));
  assertMatrixClose(mul(q,r),parse(a));
  assert.throws(() => matrix("qr","1 2;2 4"), /dependent/);
  const fit = matrix("least",a,"1 2 2 4");
  assertMatrixClose([fit.x],[[0.9,0.9]]);
  const scan = matrix("least","1 1 0 0;0 0 1 1;1 0 1 0;0 1 0 1;1 0 0 1","3 7 4 6 5");
  assertMatrixClose([scan.x], [[1,2,3,4]]);
  const deficient = matrix("least","1 2;1 2","1 3");
  assertMatrixClose([deficient.projection], [[2,2]]);
  assert.equal(deficient.basis.length,1);
  const v = matrix("geometry","1;2","2 -1");
  close(v.angle,90);
  assert.equal(v.orthogonal,true);
  assert.throws(() => matrix("geometry","0;0","1 2"),/nonzero/);
});

test("real diagonalization handles repeated eigenvalues, defective matrices and non-real roots", () => {
  const a = "2 1;1 2", {p,d,inverse} = matrix("diagonal",a);
  assertMatrixClose(mul(mul(p,d),inverse), [[2,1],[1,2]]);
  assert.equal(matrix("diagonal","2 0;0 2").groups[0].basis.length,2);
  assert.equal(matrix("diagonal","2 1;0 2").p,undefined);
  assert.throws(() => matrix("diagonal","0 -1;1 0"),/Non-real/);
});

test("quadratic forms use the symmetric part and orthogonal principal axes", () => {
  const out = matrix("quadratic","2 2;0 2","1 2");
  close(out.value,14);
  assert.equal(out.classification,"Positive definite");
  assertMatrixClose(mul(T(out.q),out.q),eye(2));
  assertMatrixClose(mul(mul(T(out.q),out.symmetric),out.q),out.d);
  assert.equal(matrix("quadratic","1 1;1 1","1 1").classification,"Positive semidefinite");
  assert.equal(matrix("quadratic","0 1;1 0","1 1").classification,"Indefinite");
});

test("all 26 matrix operations give navigable workings", () => {
  const operations = "system ref rref inverse cramer bases rank transform similarity cayley polynomial power eigenvalues diagonal quadratic lu qr least geometry determinant adjugate trace transpose add subtract multiply".split(" ");
  assert.equal(operations.length, 26);
  for (const op of operations) {
    const a = op === "geometry" ? "2;1" : "2 1;1 3";
    const other = ["similarity","multiply","add","subtract"].includes(op) ? "1 2;0 1" :
      op === "power" ? "-3" : op === "polynomial" ? "1 -5 5" : "4 7";
    const { walkthrough } = matrix(op, a, other);
    assert.ok(walkthrough.length >= 2, op);
    for (const step of walkthrough) {
      assert.ok(step.text, op);
      assert.doesNotMatch(step.text, /NaN|undefined|Infinity/, op);
      assert.ok(step.rows.flat().every(Number.isFinite), op);
    }
  }
});

test("matrix walkthroughs show substitutions, pivot changes and special cases", () => {
  const steps = (...args) => matrix(...args).walkthrough;
  const text = (...args) => steps(...args).map(s => s.text).join(" ");
  assert.match(text("multiply","1 2 3","4;5;6"), /\(1\)\(4\).*\(3\)\(6\) = 32/);
  assert.match(text("system","1 1;2 2","2 5"), /No solution/);
  assert.match(text("system","1 1;2 2","2 4"), /Set x2 = 1/);
  assert.match(text("determinant","0 2;3 1"), /1 row swaps.*= -6/);
  assert.match(text("determinant","1 2;2 4"), /No usable pivot/);
  assert.match(text("adjugate","3"), /empty determinant/);
  assert.match(text("eigenvalues","0 -1;1 0"), /√\(-1\)/);
  assert.match(text("eigenvalues","2 1 0;1 2 1;0 1 2"), /QR sweep/);
  assert.match(text("diagonal","1 1;0 1"), /No diagonalization/);
  assert.match(text("power","4","0"), /Y = I/);
  assert.match(text("least","0 0;0 0","1 2"), /null vectors/);
  assert.match(text("cramer","2 1;1 3","4 7"), /x1 = .*\(5\)\/\(5\) = 1/);
  assert.equal(matrix("cayley","2 1;1 2").inverseFormula, "−(A − 4I) / (3)");
  const horner = steps("polynomial","2","1 -5 5");
  assert.deepEqual(Array.from(horner, step => step.rows[0][0]), [1,-3,-1,-1]);
});
