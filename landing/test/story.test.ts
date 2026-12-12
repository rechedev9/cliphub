import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { cropWindow, pick, limits, levels } from "../lib/samples.ts";
import { guides } from "../lib/guides.ts";

test("the portrait follows the crop guide all the way to both edges of the broadcast", () => {
  assert.deepEqual(cropWindow({ width: 1280, height: 720 }, 0), { x: 0, width: 405 });
  assert.deepEqual(cropWindow({ width: 1280, height: 720 }, 50), { x: 437.5, width: 405 });
  assert.deepEqual(cropWindow({ width: 1280, height: 720 }, 100), { x: 875, width: 405 });
  for (const offset of [-1, 25, 50, 90, 101]) {
    const frame = cropWindow({ width: 1920, height: 1080 }, offset);
    assert.ok(frame.x >= 0 && frame.x + frame.width <= 1920);
    assert.equal(frame.width / 1080, 9 / 16);
  }
});

test("the sample only shows qualifying plays and respects each cap", () => {
  assert.deepEqual(
    pick(0.6, 5).map((play) => play.round),
    [8, 14, 19],
  );
  assert.equal(pick(0.7, 10).length, 2);
  assert.equal(pick(0.5, 10).length, 10);
  for (const min of levels)
    for (const limit of limits) {
      const sample = pick(min, limit);
      assert.ok(sample.length > 0 && sample.length <= limit);
      assert.ok(sample.every((x) => x.score >= min));
      assert.equal(new Set(sample.map((p) => p.round)).size, sample.length);
    }
});
test("the five chapters have local media and don't start a download on page load", () => {
  const html = readFileSync("out/index.html", "utf8");
  for (const label of ["Juega", "Abre la demo", "Crea Shorts", "Demo completa", "Publica"])
    assert.ok(html.includes(label));
  for (const tag of html.match(/<video[^>]*>/g) ?? []) {
    assert.ok(tag.includes('preload="none"'));
    assert.doesNotMatch(tag, /autoplay/i);
  }
  for (const asset of [
    "story.mp4",
    "vertical.mp4",
    "desk.webp",
    "step-1.webp",
    "step-2.webp",
    "step-3.webp",
    "step-4.webp",
  ]) {
    assert.ok(statSync("out/film/" + asset).size > 0);
  }
});
test("both languages include the complete set of indexed destinations", () => {
  const sitemap = readFileSync("out/sitemap.xml", "utf8");
  for (const lang of ["es", "en"]) {
    const image = lang === "en" ? "/en/opengraph-image.png" : "/opengraph-image";
    assert.ok(statSync("out" + image).size > 0);
    for (const slug of ["", ...guides.map((g) => g.slug)]) {
      const path = (lang === "en" ? "/en" : "") + (slug ? "/" + slug : "");
      const html = readFileSync("out" + (path || "/index") + ".html", "utf8");
      assert.ok(html.includes('<html lang="' + lang + '"'));
      assert.ok(html.includes('<meta property="og:image" content="https://cliphub.rechedev.cloud' + image + '"'));
      assert.ok(html.includes('<link rel="canonical" href="https://cliphub.rechedev.cloud' + path + '"'));
      assert.ok(sitemap.includes("<loc>https://cliphub.rechedev.cloud" + (path || "/") + "</loc>"));
      assert.equal(html.match(/<h1[ >]/g)?.length, 1);
      assert.doesNotMatch(html, /<meta [^>]+localhost/);
    }
  }
});
