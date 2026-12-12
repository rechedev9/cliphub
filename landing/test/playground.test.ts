import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { clipRange, exampleSelection, looks, moments, monthlyBudget } from "../lib/playground.ts";

test("shared samples restore the selected footage and style from a fixed catalog", () => {
  for (const moment of moments) {
    for (const look of looks) {
      assert.deepEqual(exampleSelection("?clip=" + moment.id + "&style=" + look.id), { moment, look });
    }
    assert.ok(statSync("out/film/" + moment.id + ".webp").size > 0);
    assert.ok(statSync("out/film/" + moment.src + ".mp4").size > 0);
  }
  assert.deepEqual(exampleSelection("?clip=https://example.com/&style=unknown&title=private"), {
    moment: moments[0], look: looks[0],
  });
});

test("a Short cannot overrun the source, including videos shorter than eight seconds", () => {
  assert.deepEqual(clipRange(25.33, 16), { from: 16, duration: 8, end: 24 });
  assert.deepEqual(clipRange(10, 8), { from: 2, duration: 8, end: 10 });
  assert.deepEqual(clipRange(6.5, 1), { from: 0, duration: 6.5, end: 6.5 });
  assert.deepEqual(clipRange(16, -1), { from: 0, duration: 8, end: 8 });
});

test("the calculator includes time increases and zero volume", () => {
  assert.deepEqual(monthlyBudget({ count: 12, before: 45, after: 15, rate: 20 }), { hours: 6, value: 120 });
  assert.deepEqual(monthlyBudget({ count: 12, before: 15, after: 45, rate: 20 }), { hours: -6, value: -120 });
  assert.deepEqual(monthlyBudget({ count: 0, before: 45, after: 15, rate: 20 }), { hours: 0, value: 0 });
});

test("landing actions, guide links and gallery media resolve within each language", () => {
  for (const page of ["out/index.html", "out/en.html"]) {
    const html = readFileSync(page, "utf8");
    for (const id of ["playground", "ejemplos", "por-dentro", "calculadora", "guias"]) {
      assert.equal(html.split('id="' + id + '"').length, 2);
    }
    for (const match of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      const url = new URL(match[1], "https://example.test");
      if (url.hostname !== "example.test") continue;
      if (url.hash) assert.ok(html.includes('id="' + url.hash.slice(1) + '"'), match[1]);
      if (url.pathname !== "/") assert.ok(statSync("out" + url.pathname + ".html").isFile());
    }
  }
  for (const file of ["film/facecam.mp4", "shots/matches.webp", "shots/replay.webp", "shots/stats.webp"]) {
    assert.ok(statSync("out/" + file).size > 0);
  }
});
