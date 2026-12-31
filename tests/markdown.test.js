"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./harness");

const { PlannerBlood } = boot({ scripts: ["planner-blood.js"] }).window;
const html = text => PlannerBlood.ask("pages_tool", "markdown", { text });

test("lesson and notes text is escaped, and code and equations keep their marks", () => {
  assert.equal(html("<img src=x onerror=alert(1)> & \"q\""), "<p>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;</p>");
  assert.equal(html("# **V** of $a*b*c$\n- `*x*`\n- two\n\n1. one\n> said"),
    "<h4><strong>V</strong> of $a*b*c$</h4><ul><li><code>*x*</code></li><li>two</li></ul><ol><li>one</li></ol><blockquote>said</blockquote>");
  assert.equal(html("```calc\nx<1\n```"), '<p><pre><code data-notebook-block="calc">x&lt;1</code></pre></p>');
  assert.equal(html('```"><script>\nx\n```'), '<p><pre><code>&quot;&gt;&lt;script&gt;\nx</code></pre></p>');
  assert.equal(html("$$\n```\nx\n```\n$$"), "<p>$$\n<pre><code>x</code></pre>\n$$</p>"); // code inside an equation used to show as a stray number
});
