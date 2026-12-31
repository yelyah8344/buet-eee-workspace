// Makes vendor/latex: the LaTeX compiler in the lab report, with the packages and fonts a report uses.
// Source: BusyTeX (pdfTeX, XeTeX and TeX Live 2023 for WebAssembly), about 200 MB, downloaded once and cut down.
// What BusyTeX leaves out (TikZ, circuitikz, some fonts) comes from the last TeX Live 2023; the Bangla font is Noto Serif Bengali.
// Run once before a build: node scripts/latex-files.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "vendor", "latex"), cache = process.env.BUSYTEX_DIR || join(root, "node_modules", ".cache", "busytex");
const RELEASE = "https://github.com/busytex/busytex/releases/download/build_wasm_4499aa69fd3cf77ad86a47287d9a5193cf5ad993_7936974349_1/";
const SHA256 = {
  "busytex.wasm": "a7785b59bfddb8667e7738443f111430e3ee2bd3ec0c1c26629267849e091415",
  "busytex.js": "f381d9ba816d9a4389d429f54fe85f13396aa2f822973d9b66e1f527ced3434b",
  "texlive-basic.js": "23cc4ce427d27d555fe2a050b97ff8c95bb331425018e9159130e74b62373ff1",
  "texlive-basic.data": "c955651ca293f09b2e57d6360fa2cb61ad710b4ae51e9fbc04b049477a8aeb71",
  "ubuntu-texlive-latex-base.js": "807f0bfbe66ff919c1799737acd751dfba6c1ca2afd8d71db2bb30c3c5c62144",
  "ubuntu-texlive-latex-base.data": "0dd2dfaaa2e6a9674090cbf8cf3a01419ce37063080f762aee0d82ad7263ead8",
  "ubuntu-texlive-latex-recommended.js": "bbd975921a74adae9119988ae8a740ca9f4837db772061d313c67729fba1d9ee",
  "ubuntu-texlive-latex-recommended.data": "fa9a03f928a0af0e9c5a24e2ce2956e64db9d580dd2c3a7517176aac16dc9006",
  "ubuntu-texlive-fonts-recommended.js": "708f60e5fc46b64204e8361a0d0939b3f8f0713f9b7fae379baa67e5dbe0c37a",
  "ubuntu-texlive-fonts-recommended.data": "3154397a58db2ac62d6bcf99e44786c6ea62cc31c2343adc42d51f2088b6a3f1",
  "ubuntu-texlive-science.js": "cf6ddcc894f0b8a5a9493286edc8abba67280041c21cdfa51d7dadffea85c19a",
  "ubuntu-texlive-science.data": "23c5decd471c214f1a4d16eabe02f2fe1a0b5aee94a8708713d03c4616cd5d61",
  "ubuntu-texlive-latex-extra.js": "a99a68b79e6a93f3ca9d94f46afe8a62e7e06b6d4c5e90a705ec15fc42d8ecda",
  "ubuntu-texlive-latex-extra.data": "fb4dc0440f4b2bd2d5138dbb5689e6a33cd20c9704934422436cb97af5d623c4",
};
// The SHA-512 is the one in TeX Live's own package list (texlive.tlpdb).
const TEXLIVE = "https://ftp.math.utah.edu/pub/tex/historic/systems/texlive/2023/tlnet-final/archive/";
const EXTRA = {
  "pgf": "d7fbf0dc83f88a2f6d2de3117365d3f4ac2379ecbc530e343bc3e02ac8083e9a9843d479d375d086e39b6377b21d2fcba22883485e040fab1601642ba80128b9",
  "circuitikz": "5d2d8699c29a209f6f4eb1df363acfc1a7bcda8e7a1b110f50dfb65b97c8b09911a11528e7b1d8e5b64d9fdcf1f9fdf4feae40cf71df9a11b01cd13d64cde91e",
  "pgfplots": "8244e65860f37d74d05535a627ef6cd321407a69a142d156bae190c562a9402a0d7e927df732c32cc5f556dede1b51f7aeca5d7d3a26167348a21f2e3d8be5ac",
  "tikzfill": "4864d0859490cd07e123e1160a35fb7817c3ffcc1f409a8c61285823f655357473e0dc7ab92434b5b552cbfca3e88d9181e57cf944d2422467b466cbdcd743a0",
  "ulem": "bb7fc8d93d38a847431f9f62f1447520890f3904654ef6f3cdffd14537600da35d54bd0839cd8fd8d26e1e3146463cd9ced79f706df54df075292eea8a40ed4c",
  "soul": "233f1178521296d5cccc7db50c98425995b8708c97d750a5c24f698bd0de2e54ed5c57f9641f402bb8a42721e348355e6f7e9092b4056999b032d001c8203aba",
  "pict2e": "04c4fc0ea9647c0a434be2ba709f539392685233adc92da262fee4d081b6d31bfe88d8c537c19a102bc7200e2adffac4f7a4cbb3a7a47ca47c26e93e96772e6e",
  "tex-gyre": "5422f349d15233e6f49576fe3a65f8afb5cae6a3c51e5ad7cb56617d7d064e9cf574f233f789c029c04bbfc24e5948c115b2d33569e881373d68615ac709153f",
  "tex-gyre-math": "a50a9eaa30cfd7754ae702a3bd6fced2d07fac858215b913945665940c71a0aafd2b59a0d0baa0fb9d5090773ef69a86864cc11126a5e30adc3d0e94cdbd2594",
  "lm-math": "2fad475b347824d564525de51ed5bd1cc7ab2fc27fd826a00e86ebabd7d85afce2f7a4c85d9620c9b66d14ea0c813a269a13843a0b27eb7d0ca3e294114aad26",
};
const NOTO = "https://raw.githubusercontent.com/notofonts/notofonts.github.io/040f65dd6f838955f707b85fbe35e6fb35a8ec5b/fonts/NotoSerifBengali/hinted/ttf/";
const BANGLA = {
  "NotoSerifBengali-Regular.ttf": "c1743dce480147e4563e479ddc31d5ff6544372437428622a54c7c867c50f55b",
  "NotoSerifBengali-Bold.ttf": "7a5a625899a77187518b46a9c9c174671a8b740cdbd88cd2d01766598e8cf6f2",
};
const TREE = "/texlive/texmf-dist/";
const PACKAGES = new Set(`adjustbox algorithm2e algorithmicx algorithms alphalph appendix arydshln blindtext bookmark booktabs boxedminipage breakurl
  cancel capt-of caption catchfile changepage chngcntr cite cleveref collectbox comment commath courier csquotes currfile derivative enumitem
  environ eqparbox esint eso-pic eurosym extsizes fancybox fancyvrb float floatrow fontaxes footmisc forloop framed fvextra gensymb helvetic hyphenat ifoddpage import
  kantlipsum lastpage lineno lipsum listings listingsutf8 makecell matlab-prettifier mathtools mdframed microtype moresize moreverb multirow needspace
  newfloat nomencl numprint paralist parskip pdfcol pdflscape pdfpages physics placeins preprint ragged2e relsize rotfloat scalerel sectsty setspace
  sidecap siunitx standalone stmaryrd subfig subfigure subfiles svn-prov symbol tabu tabulary tcolorbox textcase textpos threeparttable threeparttablex times
  titlesec titling tocbibind tocloft totcount trimspaces type1cm underscore units upquote url varwidth vmargin wasysym wrapfig xargs xcolor xltabular ltablex xkeyval
  xpatch xurl zapfding zref l3packages`.split(/\s+/));
const LM = /^(?:lmr|lmbx|lmri|lmro|lmbxi|lmbxo|lmcsc|lmss|lmsso|lmssbx|lmssbo|lmtt|lmtti|lmtto|lmtk|lmmi|lmmib|lmsy|lmbsy|lmex)\d+\.pfb$/;

function wanted(path) {
  const [top, kind, ...rest] = path.split("/");
  if (path === "web2c/texmf.cnf" || path === "texmf-var/web2c/pdftex/pdflatex.fmt") return true;
  if (top === "fonts") {
    if (kind === "enc") return true;
    if (kind === "vf" || kind === "tfm") return !/context|luatex|gsftopk|hoekwater|bitstrea|utopia/.test(path);
    if (kind !== "type1") return false;
    if (rest[1] === "lm") return LM.test(rest[2]);
    return /^public\/(?:amsfonts\/(?:cm|cmextra|symbols|latxfont)|rsfs|esint-type1|eurosym|stmaryrd|wasy-type1)\/|^urw\/(?:helvetic|times|courier|symbol|zapfding)\//.test(rest.join("/"));
  }
  if (top !== "tex") return false;
  if (kind === "generic") return !/^(?:babel|hyph-utf8|hyphen|dehyph|config|context|markdown|tex-ini-files|colorprofiles|enigma|librarian|unicode-data|polexpr|lt3luabridge)$/.test(rest[0]) || /^babel(?:-english)?$/.test(rest[0]);
  if (path === "tex/context/base/mkii/supp-pdf.mkii") return true;
  return kind === "latex" && (PACKAGES.has(rest[0]));
}

// Only XeLaTeX needs these, so they are a second file, fetched when a report has Bangla or loads fontspec.
const XETEX = new RegExp("^(?:texmf-var/web2c/xetex/xelatex\\.fmt$|dvipdfmx/dvipdfmx\\.cfg$|texmf-var/fonts/map/dvipdfmx/|fonts/map/(?:dvipdfmx|glyphlist)/|fonts/cmap/dvipdfmx/" +
  "|fonts/misc/xetex/fontmapping/base/|tex/latex/(?:fontspec|unicode-math|euenc|realscripts|lualatex-math)/|tex/xelatex/(?:xunicode|xltxtra|ucharclasses|mathspec)/|fonts/opentype/public/lm-math/" +
  "|fonts/opentype/public/lm/lm(?:roman|mono\\d|monolt10|monocaps|monoslant|sans\\d)|fonts/opentype/public/tex-gyre(?:-math)?/texgyre(?:pagella|termes|heros|cursor)-|fonts/truetype/)");

function lz4(from, to) {
  let i = 0, o = 0;
  const more = (n, b) => { if (n === 15) do { b = from[i++]; n += b; } while (b === 255); return n; };
  while (i < from.length) {
    const token = from[i++];
    for (let n = more(token >> 4); n; n--) to[o++] = from[i++];
    if (i >= from.length) return;
    let back = o - (from[i++] | from[i++] << 8);
    for (let n = more(token & 15) + 4; n; n--) to[o++] = to[back++];
  }
}

// One package is a .data file of LZ4 chunks of 2048 bytes, and a .js file that lists the chunks and the files in them.
function unpack(name) {
  const script = file(name + ".js").toString("utf8"), data = file(name + ".data");
  const json = (mark, end) => { const at = script.lastIndexOf(mark) + mark.length; return JSON.parse(script.slice(at, script.indexOf(end, at))); };
  const chunks = json("var compressedData = ", ";"), { files } = json("loadPackage(", ");\n");
  const bytes = Buffer.alloc(chunks.offsets.length * 2048);
  chunks.offsets.forEach((offset, i) => {
    const chunk = data.subarray(offset, offset + chunks.sizes[i]), to = bytes.subarray(i * 2048);
    if (chunks.successes[i]) lz4(chunk, to); else chunk.copy(to);
  });
  return files.map(({ filename, start, end }) => [filename, bytes.subarray(start, end)]);
}

const file = name => readFileSync(join(cache, name));
mkdirSync(cache, { recursive: true });
const downloads = [
  ...Object.entries(SHA256).map(([name, sum]) => [RELEASE + name, name, "sha256", sum]),
  ...Object.entries(EXTRA).map(([name, sum]) => [TEXLIVE + name + ".tar.xz", name + ".tar.xz", "sha512", sum]),
  ...Object.entries(BANGLA).map(([name, sum]) => [NOTO + name, name, "sha256", sum]),
];
await Promise.all(downloads.map(async ([url, name, kind, sum]) => {
  const path = join(cache, name), right = data => createHash(kind).update(data).digest("hex") === sum;
  if (existsSync(path) && right(readFileSync(path))) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(name + ": " + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  if (!right(data)) throw new Error(name + " is not the file this script was written for");
  writeFileSync(path + ".new", data);
  renameSync(path + ".new", path);
}));

const files = new Map(), xetex = new Map(), maps = [];
let licence = Buffer.alloc(0);
for (const name of Object.keys(SHA256).filter(name => name.endsWith(".data")).map(name => name.slice(0, -5))) {
  for (const [path, data] of unpack(name)) {
    if (path === "/texlive/LICENSE.TL") licence = Buffer.from(data);
    const m = /^\/(texlive|texmf)\/texmf-dist\/(.+)$/.exec(path);
    if (!m || files.has(m[2]) || !data.length) continue;
    if (XETEX.test(m[2])) { if (!xetex.has(m[2])) xetex.set(m[2], data); continue; }
    const rest = m[2].split("/");
    if (m[1] === "texlive" && rest[0] === "tex" && rest[1] === "latex" ? !/^(?:emoji|enigma|xebaposter|newpax|awesomebox|auto-pst-pdf-lua|babelbib|realscripts|luacolor)$/.test(rest[2]) : wanted(m[2])) files.set(m[2], data);
    if (/\/fonts\/map\/(?:pdftex\/updmap\/pdftex|dvips\/(?:esint-type1\/esint|eurosym\/eurosym|stmaryrd\/stmaryrd|wasy-type1\/wasy))\.map$/.test(path)) maps.push(data.toString("latin1"));
  }
}

for (const name of Object.keys(EXTRA)) {
  const folder = join(cache, name);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  execFileSync("tar", ["-xf", "../" + name + ".tar.xz"], { cwd: folder }); // Windows, macOS and Linux all have tar
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    const full = join(entry.parentPath, entry.name), path = relative(folder, full).replaceAll("\\", "/").replace(/^texmf-dist\//, "");
    if (!entry.isFile()) continue;
    if (XETEX.test(path)) xetex.set(path, readFileSync(full));
    else if (/^tex\/(?:latex|generic)\//.test(path) && !/luatex|\.lua$|\/tex-gyre/.test(path)) files.set(path, readFileSync(full));
  }
  rmSync(folder, { recursive: true, force: true });
}
for (const name of Object.keys(BANGLA)) xetex.set("fonts/truetype/google/noto/" + name, file(name));

// Reports without \usepackage{lmodern} ask for the EC fonts, which have no outlines here. Latin Modern has the same letters.
function fontMap(map) {
  const sizes = { r: [5, 6, 7, 8, 9, 10, 12, 17], bx: [5, 6, 7, 8, 9, 10, 12], ri: [7, 8, 9, 10, 12], ro: [8, 9, 10, 12, 17], bxi: [10], bxo: [10],
    csc: [10], ss: [8, 9, 10, 12, 17], sso: [8, 9, 10, 12, 17], ssbx: [10], ssbo: [10], tt: [8, 9, 10, 12], tti: [10], tto: [10] };
  const shapes = { rm: "r", bx: "bx", rb: "bx", ti: "ri", sl: "ro", bi: "bxi", bl: "bxo", cc: "csc", ss: "ss", si: "sso", sx: "ssbx", so: "ssbo", tt: "tt", it: "tti", st: "tto" };
  const lines = [];
  for (const [ec, lm] of Object.entries(shapes)) for (const size of [500, 600, 700, 800, 900, 1000, 1095, 1200, 1440, 1728, 2074, 2488, 2986, 3583]) {
    const near = sizes[lm].reduce((a, b) => Math.abs(b - size / 100) < Math.abs(a - size / 100) ? b : a);
    for (const [prefix, enc] of [["ec", "ec"], ["tc", "ts1"]]) {
      const like = new RegExp("^" + (enc === "ec" ? "ec" : "ts1") + "-lm" + lm + near + " (\\S+ \" \\S+ ReEncodeFont \" <\\S+ <\\S+)$", "m").exec(map);
      if (like) lines.push(prefix + ec + String(size).padStart(4, "0") + " " + like[1]);
    }
  }
  return map.trimEnd() + "\n" + lines.join("\n") + "\n";
}

// What kpathsea looks files up in.
function list(files) {
  const folders = new Map();
  for (const name of [...files.keys()].sort()) {
    const at = name.lastIndexOf("/"), folder = name.slice(0, at);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push(name.slice(at + 1));
  }
  return Buffer.from("% ls-R -- filename database for kpathsea; do not change this line.\n" +
    [...folders].map(([folder, names]) => "./" + folder + ":\n" + names.join("\n") + "\n").join("\n"));
}

const format = "texmf-var/web2c/pdftex/pdflatex.fmt";
files.set(format, gunzipSync(files.get(format))); // tex.gz squeezes it a little better
files.set("fonts/map/pdftex/updmap/pdftex.map", Buffer.from(fontMap(maps.join("\n")), "latin1"));
files.set("ls-R", list(files));
const xeFormat = "texmf-var/web2c/xetex/xelatex.fmt";
if (xetex.get(xeFormat)[0] === 0x1f) xetex.set(xeFormat, gunzipSync(xetex.get(xeFormat)));
xetex.set("ls-R", list(new Map([...files, ...xetex]))); // written over the first one

// A 4-byte length, a JSON list of [path, size], then the files one after another.
function pack(files) {
  const all = [...files], index = Buffer.from(JSON.stringify(all.map(([name, data]) => [TREE + name, data.length])));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(index.length);
  return gzipSync(Buffer.concat([length, index, ...all.map(([, data]) => data)]), { level: 9 });
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const save = (name, data) => { writeFileSync(join(out, name), data); console.log(name, (data.length / 1e6).toFixed(1) + " MB"); };
save("tex.gz", pack(files));
save("xetex.gz", pack(xetex));
save("pdftex.wasm.gz", gzipSync(file("busytex.wasm"), { level: 9 }));
save("busytex.js", file("busytex.js"));
save("LICENSES.txt", Buffer.concat([Buffer.from("The LaTeX compiler is BusyTeX (https://github.com/busytex/busytex, MIT licence), built from TeX Live 2023.\n" +
  "pdfTeX and xdvipdfmx are free software under the GNU GPL; XeTeX is under the MIT licence. Each LaTeX package and font keeps its own free licence; most use the LaTeX Project Public License.\n" +
  "PGF/TikZ and circuitikz: LPPL or GPL. pgfplots: GPL 3 or later. Latin Modern and TeX Gyre fonts: GUST Font License.\n" +
  "Noto Serif Bengali: Copyright 2025 The Noto Project Authors (https://github.com/notofonts/bengali), SIL Open Font License 1.1, https://openfontlicense.org\n" +
  "Source code: https://github.com/busytex/busytex and https://tug.org/texlive/\n\n"), licence]));
console.log(files.size + " files, and " + xetex.size + " for XeLaTeX");
