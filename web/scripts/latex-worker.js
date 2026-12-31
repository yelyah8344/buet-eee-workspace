/* Runs pdfLaTeX or XeLaTeX (BusyTeX) on this device. The first compile fetches the compiler; later ones reuse it. */
"use strict";
const FOLDER = new URL("../vendor/latex/", location.href).href;
const VERSION = "2"; // change it when scripts/latex-files.mjs makes different files
const TREE = "/texlive/texmf-dist";
const MISSING = "The LaTeX compiler could not be loaded. Check your internet connection and try again.";
let ready, readyXe;

async function open(name, onBytes) {
  // The Windows app has these files on the disk already.
  const cache = location.hostname === "tauri.localhost" ? null : await self.caches?.open("latex-" + VERSION).catch(() => null);
  const url = FOLDER + name + "?v=" + VERSION;
  const kept = await cache?.match(url);
  const response = kept || await fetch(url).catch(() => null);
  if (!response?.ok) throw new Error(MISSING);
  const chunks = [], reader = response.body.getReader();
  for (let part; !(part = await reader.read()).done;) {
    chunks.push(part.value);
    onBytes(part.value.length, !!kept);
  }
  const file = new Blob(chunks), start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (start[0] !== 0x1f || start[1] !== 0x8b) throw new Error(MISSING); // a missing file can answer with a web page
  if (!kept) await cache?.put(url, new Response(file)).catch(() => {}); // without room to keep it, it still works
  return new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

const onBytes = (count, kept) => { bytes += count; postMessage({ progress: bytes, kept }); };
let bytes = 0;

// A 4-byte length, a JSON list of [path, size], then the files one after another.
async function unpack(name) {
  const packed = await open(name, onBytes), length = new DataView(packed).getUint32(0, true);
  let at = 4 + length;
  return JSON.parse(new TextDecoder().decode(new Uint8Array(packed, 4, length))).map(([path, size]) => {
    at += size;
    return [path, new Uint8Array(packed, at - size, size)];
  });
}

async function load() {
  for (const key of await self.caches?.keys().catch(() => []) || []) if (/^latex-/.test(key) && key !== "latex-" + VERSION) await caches.delete(key);
  importScripts(FOLDER + "busytex.js?v=" + VERSION);
  const [wasm, files] = await Promise.all([open("pdftex.wasm.gz", onBytes).then(data => WebAssembly.compile(data)), unpack("tex.gz")]);
  return { wasm, files };
}

// Every run gets a fresh program: TeX cannot run twice in the same memory.
async function run({ wasm, files }, work, args) {
  let output = "";
  const line = text => { output += text + "\n"; };
  const tex = { thisProgram: "/bin/busytex", noInitialRun: true, stdin: () => null, print: line, printErr: line,
    preRun: [() => Object.assign(tex.ENV, { TEXMFDIST: TREE, TEXMFVAR: TREE + "/texmf-var", TEXMFCNF: TREE + "/web2c", FONTCONFIG_PATH: "/etc/fonts" })],
    instantiateWasm(imports, done) { WebAssembly.instantiate(wasm, imports).then(done); return {}; } };
  await busytex(tex);
  const { FS } = tex, folders = new Set();
  for (const [path, data] of [["/bin/busytex", new Uint8Array()], ...files]) {
    const folder = path.slice(0, path.lastIndexOf("/"));
    if (!folders.has(folder)) { FS.mkdirTree(folder); folders.add(folder); }
    FS.writeFile(path, data, { canOwn: true });
  }
  FS.mkdirTree("/etc/fonts");
  FS.writeFile("/etc/fonts/fonts.conf", `<?xml version="1.0"?><fontconfig><dir>${TREE}/fonts/opentype</dir><dir>${TREE}/fonts/truetype</dir></fontconfig>`);
  FS.mkdirTree("/work");
  FS.chdir("/work");
  for (const [name, data] of Object.entries(work)) FS.writeFile(name, data);
  tex.callMain(args);
  const made = {};
  for (const name of FS.readdir(".")) if (/^report\.(?!tex$)/.test(name)) made[name] = FS.readFile(name);
  return { made, output };
}

const latex = (xe, hook) => [xe ? "xelatex" : "pdflatex", "--no-shell-escape", "--interaction=nonstopmode", "--file-line-error", ...(xe ? ["--no-pdf"] : []),
  "--fmt", TREE + "/texmf-var/web2c/" + (xe ? "xetex/xelatex.fmt" : "pdftex/pdflatex.fmt"), "--jobname=report", hook + "\\input{report.tex}"];

self.onmessage = async ({ data: { source, images, xe, hook = "" } }) => {
  try {
    ready ||= load();
    const [base, more] = await Promise.all([ready, xe ? readyXe ||= unpack("xetex.gz") : []]);
    const tools = { wasm: base.wasm, files: [...base.files, ...more] }, made = xe ? "report.xdv" : "report.pdf";
    postMessage({ progress: -1 });
    let result, notes = "", extra = {};
    // Page numbers, references and wide tables settle after a second or third pass.
    for (let i = 0; i < 3; i++) {
      result = await run(tools, { "report.tex": source, ...images, ...extra }, latex(xe, hook));
      extra = Object.fromEntries(Object.entries(result.made).filter(([name]) => /\.(?:aux|toc|lof|lot|out)$/.test(name)));
      const now = Object.entries(extra).map(([name, data]) => name + new TextDecoder().decode(data)).join("\n");
      if (!result.made[made] || now === notes) break;
      notes = now;
    }
    const log = result.made["report.log"];
    if (xe && result.made[made]) result = await run(tools, { ...images, [made]: result.made[made] }, ["xdvipdfmx", "-o", "report.pdf", made]);
    const pdf = result.made["report.pdf"] || null;
    const failed = xe && !pdf && result.output.match(/^xdvipdfmx:fatal: .+$/m)?.[0];
    postMessage({ done: true, pdf, log: (log ? new TextDecoder().decode(log) : result.output) + (failed ? "\n! The PDF could not be written. " + failed + "\n" : "") }, pdf ? [pdf.buffer] : []);
  } catch (error) {
    ready = readyXe = null; bytes = 0; // so that the next try loads it again
    postMessage({ failure: error.message || "The LaTeX compiler stopped." });
  }
};
