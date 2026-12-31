/* Power Systems, Electrical Machines and Power Electronics. The models are in blood/power.blood. */
(function () {
  "use strict";
  window.PowerTools = Object.freeze(Object.fromEntries(["rectifier", "converter", "transformer", "dcMachine", "inductionMotor", "synchronousMachine",
    "perUnit", "threePhase", "pfCorrection", "transmissionLine", "faultAnalysis", "loadFlow"]
    .map(op => [op, (params = {}) => window.ToolNumbers.run("power_tool", op, params)])));
})();
