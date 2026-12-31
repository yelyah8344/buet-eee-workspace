// Offline reader for typed planner requests. No model, no network. The reading is done in Blood
// (blood/request.blood and blood/understand.blood). It returns planner actions, a direct answer
// or one follow-up question.
(function () {
  "use strict";

  const requestTool = (op, input) => window.PlannerBlood.records(window.PlannerBlood.request_tool, { op, ...input });

  // ctx: {courses, today "YYYY-MM-DD", now "HH:MM", classes[], deadlines[], classesOn(date), cancelledOn(date)}
  // Blood asks for the classes of a day it needs. The days around it are sent too, because it often looks further.
  function withDays(op, input, ctx) {
    const { classesOn, cancelledOn, ...plain } = ctx;
    const days = {};
    for (;;) {
      const result = requestTool(op, { ...input, ctx: { ...plain, days } });
      if (!result?.need) return result;
      const start = Date.parse(result.need);
      for (let i = -30; i <= 60; i++) {
        const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
        days[date] ||= {
          classes: (classesOn ? classesOn(date) : (ctx.classes || []).filter(c => c.date === date)).slice().sort((a, b) => a.start.localeCompare(b.start)),
          cancelled: cancelledOn?.(date) || [],
        };
      }
    }
  }

  const understand = (text, ctx) => withDays("understand", { text: String(text || "") }, ctx);
  // The offered choice that a reply names, or undefined.
  const choose = (text, options, ctx) => options[requestTool("choose", {
    text, options: options.map(({ actions }) => ({ actions })), ctx: { courses: ctx.courses, today: ctx.today },
  })];

  window.AssistantNLU = Object.freeze({
    understand, choose, HELP: requestTool("help", {}),
    spoken: text => requestTool("spoken", { text }),
    unsafe: text => requestTool("unsafe", { text }),
    readableDates: (text, today) => requestTool("dates", { text: String(text), today }),
    // One line that names a saved record, for lists and receipts.
    recordText: (field, record) => requestTool("record", { field, record }),
    correctWord: text => requestTool("correct", { text }),
  });
})();
