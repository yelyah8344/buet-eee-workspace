/* Electromagnetics, Transmission Lines, Antennas, and Semiconductors. The models are in blood/field.blood. */
(function () {
  "use strict";
  const tool = op => (params = {}) => window.ToolNumbers.run("field_tool", op, params);
  window.FieldTools = Object.freeze({
    smithChart: tool("smithChart"),
    fieldMap: tool("fieldMap"),
    antennaPattern: tool("antennaPattern"),
    pnJunction: tool("pnJunction"),
    semiconductor: tool("semiconductor")
  });
})();
