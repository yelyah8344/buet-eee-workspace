// Study tutor calls with the learner's own key: the bodies sent and the answers read (blood/provider.blood).
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { PlannerBlood } = boot({ scripts: ["planner-blood.js"] }).window;
const ask = (op, input) => JSON.parse(JSON.stringify(PlannerBlood.ask("provider_tool", op, input)));
const picture = "iVBORw0KGgoA";
const body = (provider, more = {}) => ask("body", { provider, model: "m", system: "sys", messages: [{ role: "user", content: "hi", images: [picture] }], json: true, ...more });

test("each provider gets the instructions, the words and the picture in its own form", () => {
  assert.equal(body("anthropic").messages[0].content[0].source.media_type, "image/png");
  assert.equal(body("anthropic").system, "sys");
  assert.equal(body("gemini").generationConfig.responseMimeType, "application/json");
  assert.deepEqual(body("gemini").contents[0].parts[1], { text: "hi" });
  assert.equal(body("openai").messages[1].content[1].image_url.url, "data:image/png;base64," + picture);
  assert.deepEqual(body("openai").response_format, { type: "json_object" });
  assert.equal(body("openrouter").response_format, undefined);
});

test("a call must end with the learner, stay small and carry only PNG or JPEG", () => {
  const send = messages => () => body("openai", { messages });
  assert.throws(send([{ role: "assistant", content: "x" }]), /last message must be yours/);
  assert.throws(send([{ role: "system", content: "x" }, { role: "user", content: "x" }]), /too long/);
  assert.throws(send([{ role: "user", content: "x".repeat(160001) }]), /too long/);
  assert.throws(send([{ role: "user", content: "x", images: ["R0lGODlh"] }]), /PNG or JPEG/);
});

test("the list keeps chat models, newest first, and names the first one to use", () => {
  const lists = { openai: { data: [{ id: "gpt-5", created: 1 }, { id: "gpt-6", created: 2 }, { id: "gpt-audio", created: 3 }, { id: "whisper-1", created: 4 }] }, gemini: {} };
  assert.deepEqual(ask("models", { lists }), { groups: { openai: ["gpt-6", "gpt-5"], gemini: [] }, first: "openai:gpt-6" });
  assert.equal(ask("models", { lists: { ...lists, claude: true } }).first, "claude:opus");
});

test("answers give their words or a plain reason", () => {
  assert.equal(ask("reply", { provider: "gemini", data: { candidates: [{ content: { parts: [{ text: " a" }, { text: "b " }] } }] } }), "ab");
  assert.throws(() => ask("reply", { provider: "anthropic", data: { stop_reason: "refusal" } }), /declined/);
  assert.throws(() => ask("reply", { provider: "openai", data: { choices: [{ finish_reason: "length" }] } }), /ran out of room/);
  assert.throws(() => ask("reply", { provider: "openai", data: null }), /returned no text/);
});

test("the ChatGPT and Claude programs get one prompt that keeps roles and pictures", () => {
  const talk = [{ role: "user", content: "look", images: [picture] }, { role: "assistant", content: "ok" }, { role: "user", content: "next" }];
  const prompt = (provider, messages, more) => ask("prompt", { provider, model: "m", system: "sys", messages, ...more });
  assert.equal(prompt("chatgpt", [{ role: "user", content: "hi" }]), "hi");
  const text = prompt("chatgpt", talk);
  assert.ok(text.includes("<learner>\n[attached image 1]\nlook\n</learner>") && text.includes("<tutor>\nok\n</tutor>"));
  const sent = JSON.parse(prompt("claude", talk));
  assert.equal(sent.message.content[0].source.media_type, "image/png");
  assert.equal(sent.message.content[1].text, text);
  const body = JSON.parse(prompt("ollama", talk, { format: { type: "object", properties: { b: 1, a: 2 } } }));
  assert.deepEqual(body.messages[1], { role: "user", content: "look", images: [picture] });
  assert.equal(JSON.stringify(body.format), '{"type":"object","properties":{"b":1,"a":2}}');
  assert.throws(() => prompt("claude", [{ role: "assistant", content: "x" }]), /last message must be yours/);
});

test("what the programs print becomes the answer or a plain reason", () => {
  const read = (provider, data) => () => ask("reply", { provider, data });
  const ok = 'noise\n{"type":"item.completed","item":{"type":"error","message":"Code Mode"}}\r\n{"type":"item.completed","item":{"type":"agent_message","text":"{}"}}\n{"type":"turn.completed"}';
  assert.equal(read("chatgpt", ok)(), "{}");
  assert.throws(read("chatgpt", '{"type":"turn.failed","error":{"message":"{\\"error\\":{\\"message\\":\\"No such model\\"}}"}}'), /^Error: ChatGPT: No such model$/);
  assert.throws(read("chatgpt", ""), /did not answer/);
  assert.equal(read("claude", '{"type":"result","is_error":false,"result":" hi "}')(), "hi");
  assert.throws(read("claude", '{"type":"result","is_error":true,"result":"Not logged in · Please run /login"}'), /not signed in/);
  assert.throws(read("claude", ""), /did not answer/);
  assert.equal(read("ollama", { message: { content: " yes " } })(), "yes");
  assert.throws(read("ollama", { message: { content: "" }, done_reason: "length" }), /ran out of room/);
});

test("the ChatGPT list keeps visible models in the program's order, and a Gemini key starts with Flash-Lite", () => {
  const catalog = JSON.stringify({ models: [{ slug: "b", visibility: "list", priority: 2 }, { slug: "h", visibility: "hide", priority: 0 }, { slug: "a", visibility: "list", priority: 1 }] });
  assert.deepEqual(ask("models", { lists: { chatgpt: catalog } }), { groups: { chatgpt: ["a", "b"] }, first: "chatgpt:a" });
  assert.equal(ask("models", { lists: { gemini: {} } }).first, "gemini:gemini-3.5-flash-lite");
});
