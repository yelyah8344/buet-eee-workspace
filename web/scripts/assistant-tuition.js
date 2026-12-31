// Reads requests for new tuitions, such as "add tuition for Rafi and Nila". The rules and the
// trained word weights are in Blood (blood/tuition_request.blood).
(function () {
  "use strict";
  // The names to add, or null.
  const propose = text => window.PlannerBlood.records(window.PlannerBlood.request_tool, { op: "tuitions", text });
  window.TuitionIntent = { propose };
})();
