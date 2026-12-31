// Every Study topic through L-3 T-1 must be found in its bundled handbook, in chapter order. A handbook rewrite
// that renames a section otherwise leaves the tutor and the reader without that topic's pages.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { boot } = require("./harness");

const SCRIPTS = ["bsd-store.js", "handbooks-manifest.js", "planner-tools.js", "sessional.js", "app.js", "cgpa.js", "study-catalog.js", "study.js"];
const w = boot({ scripts: SCRIPTS }).window;

for (const term of ["L1T1", "L1T2", "L2T1", "L2T2", "L3T1"]) for (const course of w.BUET_STUDY[term]) {
  test(course.code + " topics are found in the handbook", async () => {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const book = w.BUET_HANDBOOKS[term][course.code];
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(join(__dirname, "..", book.file))), verbosity: 0 }).promise;
    assert.equal(pdf.numPages, book.pages, "page count in handbooks-manifest.js");
    for (const [i, chapter] of book.chapters.entries()) {
      assert.equal(chapter.pages, chapter.endPage - chapter.startPage + 1);
      assert.ok(chapter.pages > 0 && chapter.startPage >= 1);
      assert.equal(chapter.endPage, (book.chapters[i + 1]?.startPage ?? pdf.numPages + 1) - 1);
    }
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const text = (await (await pdf.getPage(n)).getTextContent()).items.map(i => i.str || "").join(" ").replace(/\s+/g, " ").trim();
      pages.push(text);
    }
    let last = 0;
    for (const topic of course.topics) {
      const page = pages.findIndex(text => w.Study.headingPlace(text, topic) >= 0) + 1;
      assert.ok(page && page >= last, topic.section + " " + topic.title + ": page " + page + " after page " + last);
      last = page;
    }
  });
}
