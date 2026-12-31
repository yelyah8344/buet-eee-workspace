/* Sessions of the Numeric Lab. Its language and functions are in Blood (blood/numlab_*.blood). */
(function (root) {
  "use strict";

  const blood = typeof module === "object" && module.exports ? (require("./planner-blood.js"), globalThis.PlannerBlood) : root.PlannerBlood;
  const encoder = new TextEncoder();
  const numbers = list => list && list.map(Number);

  function create() {
    const session = blood.numlab_open(Math.random() * 2 ** 52);
    let ticket = 0;
    const turn = request => blood.read(blood.numlab_run, encoder.encode(JSON.stringify(request)), session, ++ticket);
    // JSON has no NaN or infinity, so those arrive as words.
    function finished(result) {
      for (const figure of result.plots) for (const axes of Object.values(figure.axes)) {
        if (axes.xlim) axes.xlim = numbers(axes.xlim);
        if (axes.ylim) axes.ylim = numbers(axes.ylim);
        for (const series of axes.series) { series.x = numbers(series.x); series.y = numbers(series.y); }
      }
      return result;
    }
    return {
      run: (source, offset = 0) => finished(turn({ source, offset })),
      async runInteractive(source, offset, requestInput) {
        let result = turn({ source, offset, live: true });
        while (result.input) result = turn({ answer: await requestInput(result.input) });
        return finished(result);
      }
    };
  }
  function parse(source) {
    const { error } = blood.read(blood.numlab_check, encoder.encode(source));
    if (error) throw new Error(error);
  }

  if (typeof module === "object" && module.exports) module.exports = { parse, create };
  else root.NumLab = { create };
})(globalThis);
