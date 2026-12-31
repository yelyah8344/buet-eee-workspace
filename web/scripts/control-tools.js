/* Transfer function and state-space tools. The models are in blood/control.blood. */
(function () {
  "use strict";
  const tool = op => params => window.ToolNumbers.run("control_tool", op, params);
  window.ControlTools = Object.freeze({ transferFunction: tool("transferFunction"), stateSpace: tool("stateSpace") });
})();
