"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

test("loaded bank replaces the preview and keeps valid question identities across filters", () => {
  const { window: w } = boot({ scripts: ["term-final-practice.js"] });
  const sem = "L2T2", course = "EEE 205";
  const api = w.TermFinals;
  const asset = lessons => ({ [sem]:{ [course]:{ chapters:[{ label:"Chapter", lessons }] } } });
  w.BUET_TERM_FINALS_INDEX = asset([{ id:"1.1", title:"Intro", count:4 }]);
  assert.equal(api.countFor(sem, course), 4);
  assert.equal(api.matching({ sem, course }).length, 0);
  const q = { id:"one", q:"Find current", exam:"2020-21 Q1", a:"1 A" };
  w.BUET_TERM_FINALS = asset([{ id:"1.1", title:"Intro", questions:[
    null, { id:"bad", q:"  ", exam:"2023-24 Q1" }, q,
    { id:"two", q:"Find voltage", exam:"2022-23 Q1" },
  ] }]);
  assert.equal(api.countFor(sem, course), 2);
  assert.deepEqual([...api.years(sem, course)], ["2022-23", "2020-21"]);
  assert.equal(api.lookup({ sem, course, id:"bad" }), null);
  const [found] = api.matching({ sem, course, section:"1.1", chapter:"1", year:"2020-21" });
  assert.equal(found.question, q);
  assert.equal(api.lookup(found.ref).question, q);
  assert.equal(api.matching({ sem, course, chapter:"2" }).length, 0);
});
