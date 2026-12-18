// Issue #4, criterio «contrasto ≥ 4.5:1 e tastiera» delle schermate della chiamata (spec v1.3 e v1.4).
// Trovati l'11/12 con scripts/prova_accessibilita_chiamata.py (axe + misura dai pixel + giro con Tab):
//  1. «Quando posso ricevere chiamate»: le due tendine e l'interruttore «pausa» con il fuoco non cambiavano aspetto
//     (una regola più forte rimetteva il bordo spento): chi usa la tastiera non vedeva dov'era.
//  (Ultimo minuto: timer rosso 2,45:1 e «Ancora un minuto» 3,18:1 sopra le luci rosse. Un alone scuro non basta (2,67 e
//   3,55): è una scelta di design, chiesta al CPO; il controllo nel browser la segnala finché non è risolta.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../landing/app/app.css", import.meta.url), "utf8");
const regola = (sel) => {
  const s = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (css.match(new RegExp(`(^|\\n)${s} \\{([^}]*)\\}`)) || [])[2] || "";
};

test("tastiera: tendine, caselle e interruttori dell'app hanno un contorno visibile con il fuoco", () => {
  const r = regola('.app select:focus-visible, .app input[type="checkbox"]:focus-visible, .app input[type="radio"]:focus-visible');
  assert.match(r, /outline: 2px solid var\(--avorio\)/);
  assert.match(r, /outline-offset: 2px/);
});


// D163 A (in attesa della scelta di Giuseppe): nell'ultimo minuto timer e «Ancora un minuto» in crema #F2EDE4
// (7,0:1 sopra le luci rosse misurato l'11/12); l'urgenza la dice l'avviso.
test("D163 A: nell'ultimo minuto timer e avviso sono in crema, non più rosso o grigio", () => {
  assert.match(regola(".chiamata.in-corso .timer-chiamata.ultimo-minuto"), /color: #F2EDE4;/);
  assert.match(regola(".chiamata.in-corso .avviso-chiamata"), /color: #F2EDE4;/);
  const sw = readFileSync(new URL("../landing/app/sw.js", import.meta.url), "utf8");
  assert.ok(!sw.includes('"presente-app-104"') && !sw.includes('"presente-app-105"'), "versione della cache aumentata (105 è della #618)");
});
