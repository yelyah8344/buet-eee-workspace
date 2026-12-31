// The Assistant's small on-device model. It turns a loosely worded request into one plain command.
// Reading the labels and writing the command are done in Blood (blood/small_model.blood).
(function () {
  "use strict";

  // Unpacks the model file: the row scales come out of its JSON header as plain numbers, the body stays as it is.
  function load(buf) {
    if (!(buf instanceof ArrayBuffer)) buf = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const size = new DataView(buf).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size)));
    const scales = header.scales.flatMap(list => list || []);
    const intents = header.shapes[header.names.indexOf("intent.weight")][0];
    const body = new Uint8Array(buf, 4 + size);
    const model = new Uint8Array(20 + scales.length * 4 + body.length);
    const view = new DataView(model.buffer);
    [header.dim, header.hidden, header.buckets, intents].forEach((value, i) => view.setUint32(i * 4, value, true));
    [header.temp, ...scales].forEach((value, i) => view.setFloat32(16 + i * 4, value, true));
    model.set(body, 20 + scales.length * 4);
    return model;
  }

  // The labels of each word, and the command when the model is sure enough.
  function read(model, text) {
    const typed = new TextEncoder().encode(text);
    const input = new Uint8Array(typed.length + model.length);
    input.set(typed);
    input.set(model, typed.length);
    return window.PlannerBlood.read(window.PlannerBlood.model_tool, input, typed.length);
  }

  let model, loading;
  async function fetchModel() {
    const response = await fetch("assets/assistant-model.bin");
    if (!response.ok) throw new Error();
    model = load(await response.arrayBuffer());
  }

  window.AssistantModel = {
    load() {
      if (!loading) loading = fetchModel().catch(() => { loading = null; });
      return loading;
    },
    command(text) {
      if (!model) return null;
      try { return read(model, text).command || null; } catch { return null; }
    },
  };
})();
