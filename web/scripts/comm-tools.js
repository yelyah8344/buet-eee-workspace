/* Communication Systems and Information Theory. The models are in blood/comm.blood. */
(function () {
  "use strict";
  const tool = op => (params = {}) => window.ToolNumbers.run("comm_tool", op, params);
  const infoTheory = tool("infoTheory");
  window.CommTools = Object.freeze({
    modulation: tool("modulation"),
    ber: tool("ber"),
    infoTheory,
    entropyHuffman: symbols => infoTheory({ mode: "source", symbols }),
    bscCapacity: (crossoverProb, inputProb) => infoTheory({ mode: "bsc", crossoverProb, inputProb }),
    shannonCapacity: (bandwidth, snr, snrUnit) => infoTheory({ mode: "shannon", bandwidth, snr, snrUnit }),
    qfunc: x => tool("qfunc")({ x }).value
  });
})();
