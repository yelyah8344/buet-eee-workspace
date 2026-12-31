/* Signals, Sampling, Convolution, and FIR Filter Design. The models are in blood/signal.blood. */
(function () {
  "use strict";
  const tool = op => (params = {}) => window.ToolNumbers.run("signal_tool", op, params);
  window.SignalTools = Object.freeze({ convolve: tool("convolve"), sampling: tool("sampling"), firDesign: tool("firDesign") });
})();
