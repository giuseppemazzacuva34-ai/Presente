// Design v4 (issue #349, schermata 35 «Domenica sera»; D149 A): come nel design la foto calda della porta passa anche
// dietro la testata (logo, onda, profilo), che resta sopra e trasparente. È l'ultima differenza annotata il 27-28/11
// («nella 35 la foto non passa dietro la testata»). Stessa tecnica della 37 (.sera-in-cima): la scena sale di 112px,
// la schermata taglia solo ai lati. Solo CSS: testi, orari e pulsante invariati.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../landing/app/app.css", import.meta.url), "utf8");
const regola = (sel) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp(`(^|\\n)${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `manca la regola ${sel}`);
  return m[2];
};

test("35: la schermata taglia solo ai lati, così la scena può salire", () => {
  const s = regola(".app .domenica-sera");
  assert.match(s, /overflow-x:\s*clip/);
  assert.match(s, /overflow-y:\s*visible/);
  assert.doesNotMatch(s, /overflow:\s*hidden/);
  assert.match(s, /min-height:\s*calc\(100dvh - 112px\)/, "altezza invariata");
});

test("35: la scena (foto e luce) sale dietro la testata", () => {
  assert.match(regola(".app .domenica-sera-scena"), /top:\s*-112px/);
});

test("35: la testata resta sopra la scena, trasparente", () => {
  const t = regola(".pagina.app:has(.domenica-sera) > .testata");
  assert.match(t, /position:\s*relative/);
  assert.match(t, /z-index:\s*1/);
  assert.match(t, /background:\s*transparent/);
});

test("35: il service worker cambia versione", () => {
  const sw = readFileSync(new URL("../landing/app/sw.js", import.meta.url), "utf8");
  assert.ok(!sw.includes('"presente-app-104"'), "versione della cache aumentata");
});
