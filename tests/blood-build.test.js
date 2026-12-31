"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("the offline module exposes the Blood manifest and imports only the clock", () => {
  const source = read("web/scripts/planner-blood.js");
  const bytes = Buffer.from(source.match(/atob\("([^"]+)"\)/)[1], "base64");
  const mod = new WebAssembly.Module(bytes);
  const symbols = JSON.parse(read("blood/package.blood").match(/symbols:\s*(\[[^\]]*\])/)[1]);
  assert.deepEqual(WebAssembly.Module.imports(mod), [{ module:"env", name:"page_clock", kind:"function" }]);
  const runtime = ["__wasm_call_ctors", "blood_alloc", "blood_free", "__blood_last_trap_ptr"];
  const names = WebAssembly.Module.exports(mod).filter(x => x.kind === "function").map(x => x.name);
  assert.deepEqual(names.filter(n => !runtime.includes(n)).sort(), symbols.filter(n => n !== "page_clock").sort());
  const scripts = fs.readdirSync(path.join(root, "web/scripts"))
    .filter(name => name.endsWith(".js") && name !== "planner-blood.js" && !name.startsWith("term-finals-"))
    .map(name => read("web/scripts/" + name)).join("\n");
  for (const symbol of symbols) {
    if (symbol !== "page_clock") assert.ok(scripts.includes(symbol), "No browser caller for " + symbol);
  }
});

test("the offline page loads the embedded rules once before storage migration", () => {
  const page = read("web/index.html");
  const scripts = [...page.matchAll(/<script src="scripts\/([^"]+)"/g)].map(m => m[1]);
  const core = scripts.indexOf("planner-blood.js");
  assert.ok(core >= 0 && core < scripts.indexOf("bsd-store.js"));
  assert.equal(scripts.lastIndexOf("planner-blood.js"), core);
});
