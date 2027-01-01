"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");
const { window } = boot({ scripts:["bsd-store.js","planner-view.js"] });
function screen(fields) {
  return JSON.stringify(window.PlannerView.ask("accountSync", {
    part:"render", digits:8, min:10, canPasskey:true, ...fields,
  }).body);
}

test("passkeys are optional and email recovery stays available", () => {
  assert.match(screen({}), /Sign in with a passkey/);
  assert.match(screen({}), /Send code/);
  assert.doesNotMatch(screen({canPasskey:false}), /useKey/);
  assert.doesNotMatch(screen({pending:true}), /useKey/);
  assert.doesNotMatch(screen({handoff:true}), /useKey/);
  assert.match(screen({signedIn:true}), /addKey/);
  assert.match(screen({signedIn:true,hasKey:true}), /removeKeys/);
});

test("Windows delegates enrollment and shows the browser handoff separately", () => {
  assert.match(screen({desktop:true,signedIn:true}), /manageKeys/);
  assert.doesNotMatch(screen({desktop:true,signedIn:true}), /addKey|removeKeys/);
  const pairing = screen({desktop:true,pair:"A15C0DEF"});
  assert.match(pairing,/A15C0DEF/);
  assert.match(pairing,/finishKey/);
  assert.match(pairing,/cancelKey/);
  assert.doesNotMatch(pairing,/useKey/);
});
