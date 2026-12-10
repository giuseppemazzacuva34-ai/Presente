// #349 (D149): schermata 06 «Chi cerchi», età come nel design v4: due caselle larghe uguali, «da 28» e «a 40»
// con la parola dentro la casella (prototipo: .righe3 1fr 1fr, .campo bordo crema 30%, raggio 12px, #1A171D).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../landing/app/app.css", import.meta.url), "utf8");
const flusso = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
const regola = (sel) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = [...css.matchAll(new RegExp(`(^|\\n)${esc} \\{([^}]*)\\}`, "g"))];
  assert.ok(m.length, `manca ${sel}`);
  return m.map((x) => x[2]).join(";");
};

test("età: due caselle larghe uguali sulla stessa riga", () => {
  const r = regola(".app .eta-campi");
  assert.match(r, /display: grid/);
  assert.match(r, /grid-template-columns: 1fr 1fr/);
});

test("ogni casella è un campo del design: bordo crema 30%, raggio 12px, fondo #1A171D", () => {
  const c = regola(".app .eta-campo");
  for (const r of [/border: 1px solid rgba\(242, 237, 228, 0\.3\)/, /border-radius: 12px/, /background-color: #1A171D/]) assert.match(c, r);
});

test("il numero sta dentro la casella, senza un secondo bordo", () => {
  const i = regola('.app .corpo .eta-campo input:not([type="checkbox"])');
  assert.match(i, /border: 0/);
  assert.match(i, /background-color: transparent/);
  assert.match(i, /text-align: left/, "il numero segue «da» come nel disegno, non al centro");
});

test("«da» e «a» sono le etichette dentro le caselle (lettore di schermo: «da», «a»)", () => {
  assert.match(flusso, /h\("label", \{ classe: "eta-campo", for: "eta-min" \}, "da ", numero\("eta-min"/);
  assert.match(flusso, /h\("label", \{ classe: "eta-campo", for: "eta-max" \}, "a ", numero\("eta-max"/);
  assert.match(flusso, /h\("div", \{ classe: "eta-campi" \}/);
});

test("niente più la vecchia regola che stringeva i numeri al centro (5,5rem)", () => {
  assert.doesNotMatch(css, /#eta-min, #eta-max \{[^}]*text-align: center/);
});
