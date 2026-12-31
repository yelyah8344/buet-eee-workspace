"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts: ["learn-store.js", "planner-tools.js", "engineering-tools.js", "tool-numbers.js", "math-tools.js", "math-ask.js"] });
const { read, solutions } = window.MathAsk;
const at = (tree, x) => window.LearnStore.sampleDemo({ params: [], xmin: x, xmax: x + 1, curves: [{ expr: tree.text }] }, {}, 1)[0][0][1];
const near = (a, b, note) => assert.ok(Math.abs(a - b) <= 1e-5 * Math.max(1, Math.abs(b)), (note || "") + ": " + a + " is not " + b);

test("reads maths the way people type it", () => {
  const x = 1.3;
  for (const [typed, value] of [["2x", 2 * x], ["x sin 2x", x * Math.sin(2 * x)], ["sin^2 x + cos^2(x)", 1], ["-x^2", -x * x], ["2^-x", 2 ** -x],
    ["e^(2x)", Math.exp(2 * x)], ["3(x+1)(x-1)", 3 * (x * x - 1)], ["sin^-1(0.5)", Math.asin(.5)], ["1/2x", x / 2], ["sqrt 4", 2], ["x-(1-x)", 2 * x - 1],
    ["x/(2/x)", x * x / 2], ["(x^2)^3", x ** 6], ["x^2^3", x ** 8], ["2-(-x)", 2 + x], ["ln x^2", Math.log(x * x)], ["sec x", 1 / Math.cos(x)], ["xsin(x)", x * Math.sin(x)]]) {
    near(at(read(typed).tree, x), value, typed);
  }
  near(at(read("sin 30°").tree, 0), .5);
  near(at(read("t^2").tree, 3), 9);
  assert.throws(() => read("2x +"), /unfinished/);
  assert.throws(() => read("x + y"), /one unknown/);
  assert.throws(() => read("banana"), /don't know the word "banana"/);
  assert.throws(() => read("x)"), /brackets/);
});

test("derivatives match the slope and simple integrals differentiate back", () => {
  for (const typed of ["x^3 - 2x", "x^2 sin(x)", "sin(x)/x", "e^(-x^2)", "x^x", "ln(3x+1)", "sqrt(x^2+1)", "atan(2x)", "asin(x/3)", "acos(x/3)", "log(x)", "tan(x)", "2^x", "abs(x-5)", "1/(2x+1)^2", "cot x", "3x/(4x+1)", "-2x/(4sqrt(x))"]) {
    const { tree, slope } = read(typed), h = 1e-5;
    for (const x of [.4, 1.2]) near(at(slope, x), (at(tree, x + h) - at(tree, x - h)) / (2 * h), typed);
  }
  for (const typed of ["x^2", "3x^2 + 2x - 5", "sin(2x)", "cos(x)/4", "e^(3x)", "1/x", "5/(2x+1)", "1/x^2", "sqrt(x)", "2^x", "ln(x)", "x x^2", "-7"]) {
    const { tree, whole } = read(typed + " + 0x"), back = read(whole.text).slope;
    for (const x of [.4, 1.2]) near(at(back, x), at(tree, x), typed);
  }
  assert.equal(read("sin(x^2)").whole, undefined);
  assert.equal(read("x^3").slope.text, "3*x^2");
  assert.equal(read("x^2").whole.text, "x^3/3");
  assert.equal(read("sin(x)").slope.tex, "\\cos\\left(x\\right)");
});

test("sorts questions into what they ask", () => {
  const kind = typed => read(typed).kind;
  assert.equal(kind("What is 2^10?"), "value");
  assert.equal(kind("x^2 sin x"), "function");
  assert.equal(kind("y = x^2"), "function");
  assert.equal(kind("d/dx x^2"), "derivative");
  near(read("derivative of x^2 at x = 3").at.value, 3);
  near(read("x^2 + 1 at x = pi").at.value, Math.PI);
  assert.equal(kind("integrate x^2 dx"), "integral");
  const area = read("∫ sin x dx from 0 to pi");
  near(area.to.value, Math.PI);
  near(read("plot sin(x)/x from -10 to 10").from.value, -10);
  assert.throws(() => read("integrate x from 2 to 1"), /smaller number/);
  assert.throws(() => read("solve 2 = 3"), /no unknown/);
});

test("solves equations, including double roots, with any letter", () => {
  const solve = typed => solutions(typed).roots;
  const list = (typed, expected) => { const got = solve(typed); assert.equal(got.length, expected.length, typed + " gave " + got); got.forEach((x, i) => near(x, expected[i], typed)); };
  list("x^2 - 5x + 6 = 0", [2, 3]);
  list("solve t^2 = 2 for t", [-Math.SQRT2, Math.SQRT2]);
  list("(x - 1.234)^2 = 0", [1.234]);
  list("cos x = x", [.7390851]);
  list("solve sin(x) = 0 from 1 to 7", [Math.PI, 2 * Math.PI]);
  list("x^2 + 1 = 0", []);
});

const asked = solutions;
const gives = (typed, expected, complete) => {
  const got = asked(typed);
  assert.equal(got.roots.length, expected.length, typed + " gave " + got.roots);
  expected.forEach((x, i) => assert.ok(Math.abs(got.roots[i] - x) <= 1e-9 * Math.max(1e-5, Math.abs(x)), typed + ": " + got.roots[i] + " is not " + x));
  assert.equal(got.complete, complete, typed);
  return got;
};

test("says when every x is a solution, and only then", () => {
  for (const typed of ["solve x=x", "(x+1)^2 = x^2+2x+1", "x/x = 1", "t = t"]) {
    const got = asked(typed);
    assert.ok(got.all && got.complete && !got.roots.length, typed);
    assert.match(got.lines[0], /^Every [xt] is a solution\. There are infinitely many\.$/);
  }
  for (const typed of ["sin(x)^2+cos(x)^2=1", "sin(2x) = 2sin(x)cos(x)", "e^(2x) = (e^x)^2"]) {
    const got = asked(typed);
    assert.ok(got.all && !got.complete && !got.roots.length, typed);
    assert.match(got.note, /a check, not a proof/);
  }
  for (const [typed, line] of [["abs(x)=x", "Every x from 0 to 10"], ["sqrt(x^2)=x", "Every x from 0 to 10"], ["abs(x-0.3)=x-0.3", "Every x from 0.3 to 10"],
    ["abs(x+2000)=x+2000", "Every x from -10 to 10"], ["abs(x)=x from 1 to 5", "Every x from 1 to 5"]]) {
    const got = asked(typed);
    assert.equal(got.roots.length, 0, typed);
    assert.deepEqual(Array.from(got.lines), [line + " is a solution. There are infinitely many."], typed);
  }
  assert.deepEqual(Array.from(asked("x = x+1").lines), ["There is no real solution."]);
  assert.match(asked("sin(x) = sin(x)+1").lines[0], /^No solution found/);
  const lost = asked("e^x + 1 = e^x"); // the 1 is smaller than the rounding error of e^x here
  assert.ok(!lost.all && !lost.spans.length && !lost.roots.length);
  assert.match(lost.lines[1], /too close to tell apart/);
});

test("finds touching and tiny roots without inventing any", () => {
  gives("solve x^2+0.0000000001=0", [], true);
  gives("sin(x)^2+0.0000000001=0", [], false);
  gives("x^2=0", [0], true);
  gives("(x-1)^2=0", [1], true);
  gives("(x-1/3)^2=0", [1 / 3], true);
  gives("x^2-2x+1=0", [1], true);
  gives("cos(x)=1", [-2 * Math.PI, 0, 2 * Math.PI], false);
  gives("x = sin(x)", [0], false);
  gives("1e-12*(x^2-4)=0", [-2, 2], true);
  gives("1e-12*(e^x-1)=0", [0], false);
  gives("x^2=1e-10", [-1e-5, 1e-5], true);
  gives("(x^2-1)/(x-1)=0", [-1], true);
  gives("1/x=2", [.5], true);
  gives("3x=1 from 0 to 1/3", [1 / 3], true);
  gives("x(x-500)=0", [0, 500], true);
  gives("sin(x)=0 from 0 to pi", [0, Math.PI], false);
  gives("ln(x)=5", [Math.exp(5)], false);
});

test("finds roots that are close together and says what is proven", () => {
  assert.equal(gives("(x-1)*(x-1.0001)=0", [1, 1.0001], true).note, "These are all the real solutions.");
  gives("(x-0.001)*(x-0.002)=0", [.001, .002], true);
  assert.equal(gives("(x-0.001)*(x-0.002)=0 from -1000 to 1000", [.001, .002], true).note, "These are all the real solutions from -1000 to 1000.");
  gives("(e^x-1)*(e^x-1.0001)=0", [0, Math.log(1.0001)], false);
  gives("sin((x-0.001)*(x-0.002))=0 from -1 to 1", [.001, .002], false);
  const wave = gives("sin(50x)=0 from 0 to 10", Array.from({ length: 160 }, (_, i) => i * Math.PI / 50), false);
  assert.equal(wave.note, "These are the solutions found by searching from 0 to 10. There may be others.");
  gives("tan(x)=0", [-3, -2, -1, 0, 1, 2, 3].map(n => n * Math.PI), false);
  gives("1/x=0", [], true);
  for (const typed of ["sin(1/x)=0", "sin(x)=0 from 0 to 1000000"]) {
    const start = performance.now(), got = asked(typed);
    assert.ok(performance.now() - start < 5000, typed + " is too slow"); // far slower here than in the app
    assert.ok(got.many && got.roots.length === 200, typed);
    assert.match(got.note, /too many solutions to list/);
  }
});

test("never swaps the letter that was asked for", () => {
  for (const [typed, message] of [["d/dt x^2", "There is no t in x^2. Did you mean d/dx?"], ["derivative of x^2 with respect to t", "There is no t in x^2. Did you mean x?"],
    ["d/dx x^2 at y = 3", "There is no y in x^2. Did you mean x?"], ["integrate x^2 dt", "There is no t in x^2. Did you mean dx?"],
    ["integrate x^2 dt from 0 to 1", "There is no t in x^2. Did you mean dx?"], ["solve x^2=4 for y", "There is no y in x^2=4. Did you mean x?"],
    ["solve x^2=4 for y from 0 to 5", "There is no y in x^2=4. Did you mean x?"], ["solve for y: x^2=4", "There is no y in x^2=4. Did you mean x?"],
    ["x^2 for y between 0 and 5", "There is no y in x^2. Did you mean x?"], ["plot x^2 for t from 0 to 5", "There is no t in x^2. Did you mean x?"],
    ["f(t) = x^2", "There is no t in x^2. Did you mean x?"], ["d/de e^2", "Here e is the number 2.718. Use another letter, such as x."],
    ...["at", "when", "where", "if"].map(word => ["x^2 " + word + " y = 3", "There is no y in x^2. Did you mean x?"])]) {
    assert.throws(() => read(typed), error => error.message === message, typed);
  }
  assert.throws(() => read("y' = -y, y(0) = 1 for t from 0 to 2"), /Use x here/);
  for (const [typed, kind, letter] of [["d/dt t^2", "derivative", "t"], ["d/dt 5", "derivative", "t"], ["derivative of t^2 with respect to t at t = 3", "derivative", "t"],
    ["integrate 3 dt", "integral", "t"], ["integrate t^2 dt from 0 to 1", "integral", "t"], ["t^2 at t = 3", "function", "t"], ["x^2 at 3", "function", "x"],
    ["f(t) = t^2", "function", "t"], ["y = t^2", "function", "t"], ["sin(t) for t from 0 to 5", "function", "t"], ["plot sin(t) for t between 0 and 5", "function", "t"],
    ["solve t^2 = 2 for t from 0 to 5", "solve", "t"], ["solve for x x^2 = 4", "solve", "x"], ["x^2 = 4 for x", "solve", "x"], ["y = 4 - y", "solve", "y"]]) {
    const q = read(typed);
    assert.deepEqual([q.kind, q.letter], [kind, letter], typed);
  }
  assert.equal(read("integrate 3 dt").whole.text, "3*x");
  assert.equal(read("d/dt 5").slope.text, "0");
  assert.equal(solutions("solve for x x^2 = 4").roots.length, 2);
});

test("judges zero by rounding error, not by a fixed small number", () => {
  const roots = (expression, from, to) => solutions(expression, from, to).roots;
  assert.equal(roots("sin(x)^2+1e-10", -5, 5).length, 0);
  assert.equal(roots("exp(-x)", 0, 1000).length, 0); // too small to store is not zero
  assert.equal(roots("(1-cos(x))/x^2", -1, 1).length, 0); // only noise near 0
  assert.equal(roots("sqrt(x-2)", -10, 10)[0], 2); // a root at the edge of where it is defined
  assert.equal(roots("tan(x)", 1, 4).map(x => x.toFixed(9)).join(), Math.PI.toFixed(9)); // the jump at pi/2 is not a root
  assert.throws(() => solutions("sin(x)", 1, 1), /lower bound/);
});

test("reads differential equations with starting values", () => {
  const run = typed => { const q = read(typed); return window.MathTools.ode({ ...q, x0: q.x0, steps: 1000 }).finalY; };
  near(run("y' = -y, y(0) = 1 from 0 to 2"), Math.exp(-2));
  near(run("y'' + y = 0, y(0) = 0, y'(0) = 1 from 0 to 1"), Math.sin(1));
  near(run("2y'' + 4y' + 2y = 0, y(0)=1, y'(0)=-1 from 0 to 1"), Math.exp(-1));
  near(run("dy/dx = x y, y(0) = 1 from 0 to 1"), Math.exp(.5));
  assert.throws(() => read("y' = -y"), /starting value/);
  assert.throws(() => read("y'^2 = y, y(0) = 1"), /can't solve/);
});

test("first-year course examples produce worked solutions and checked values", () => {
  const {topics,courseSolution} = window.MathAsk;
  const expected = {taylor:1.6484375,tangent:2/Math.pow(5,1.5),beta:Math.PI/2,gradient:3.2,
    field:[6,0,0,2],cr:true,linear:3-2*Math.exp(-2),second:Math.exp(-1)*(Math.cos(2)+Math.sin(2)/2),
    euler:4,transport:1,wave:0};
  for (const [key,value] of Object.entries(expected)) {
    const result = courseSolution(key,topics[key][3].map(field=>field[1]));
    assert.ok(result.steps.length >= 3 && result.steps.every(s => s.text),key);
    if (Array.isArray(value)) assert.deepEqual([...result.value],value);
    else if (typeof value === "boolean") assert.equal(result.value,value);
    else near(result.value,value,key);
  }
});

test("first-year solver covers repeated roots, special points and invalid domains", () => {
  const solve = (topic,...args) => window.MathAsk.courseSolution(topic,args.map(String));
  near(solve("linear",0,3,1,2).value,7);
  near(solve("second",2,1,1,0,1).value,2/Math.E);
  near(solve("taylor","sin(x)",0,3,1).value,5/6);
  near(solve("wave",2,1,1,0,"pi/2",1,1).value,1);
  assert.equal(solve("cr","x","-y",1,2).value,false);
  assert.match(solve("tangent","x^2",0).answer,/Normal  x = 0/);
  assert.throws(()=>solve("gradient","x",1,2,3,0,0,0),/nonzero/);
  assert.throws(()=>solve("beta","1/3",1),/half-integers/);
  assert.throws(()=>solve("wave",1,1,0,1,0,0,1),/positive/);
  assert.throws(()=>solve("euler",1,1,0,0,-1),/positive/);
  assert.throws(()=>solve("taylor","ln(x)",0,3,1),/Undefined/);
});
