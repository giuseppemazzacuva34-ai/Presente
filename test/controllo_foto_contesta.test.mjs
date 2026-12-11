// #6 v1.5 punto 3 «Foto non sue» (CPO, 4/12), linea «sviluppatore-b»: nel foglio «Perché?» il collegamento al
// «Contesta» della v1.3. Compare solo se c'è davvero un «No» da contestare; porta al riquadro «Dopo i tuoi incontri».
// Nessun dato reale, nessun nome, data o incontro di chi ha risposto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vistaAvvisoControllo, TESTI_CONTROLLO_FOTO as T } from "../landing/app/moduli/controllo_foto.js";

const leggi = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const h = (tag, attributi = {}, ...figli) => ({ tag, attributi: attributi || {}, figli: figli.flat(Infinity).filter((x) => x != null && x !== false) });
const testi = (n) => (typeof n === "string" ? [n] : n && n.figli ? n.figli.flatMap(testi) : []);
const trova = (n, f) => (n && n.figli ? [n].filter(f).concat(n.figli.flatMap((x) => trova(x, f))) : []);
const avviso = { titolo: T.titolo, testo: T.testo, scaduto: null };

test("testi: c'è l'etichetta del collegamento a «Contesta»", () => {
  assert.equal(typeof T.contesta, "string");
  assert.ok(T.contesta.includes("Contesta"));
  // Spec v1.6 del CPO (11/12): testo definitivo, uguale con ogni opzione di D160.
  assert.equal(T.contesta, 'Contesta un "No"');
});

test("vista: con un «No» contestabile il foglio ha il pulsante che porta a «Contesta»", () => {
  let vai = 0;
  const v = vistaAvvisoControllo(h, avviso, { perche: true, apri() {}, chiudi() {}, contesta: () => { vai++; } });
  const [foglio] = trova(v, (n) => n.attributi && n.attributi.id === "controllo-foto-perche");
  const [b] = trova(foglio, (n) => n.tag === "button" && testi(n).join("") === T.contesta);
  assert.ok(b, "manca il pulsante");
  assert.equal(b.attributi.type, "button");
  b.attributi.onclick();
  assert.equal(vai, 1);
});

test("vista: senza «No» contestabili nessun pulsante, e a foglio chiuso nemmeno", () => {
  const senza = vistaAvvisoControllo(h, avviso, { perche: true, apri() {}, chiudi() {} });
  assert.equal(trova(senza, (n) => n.tag === "button" && testi(n).join("") === T.contesta).length, 0);
  const chiuso = vistaAvvisoControllo(h, avviso, { perche: false, apri() {}, chiudi() {}, contesta() {} });
  assert.equal(trova(chiuso, (n) => n.tag === "button" && testi(n).join("") === T.contesta).length, 0);
});

test("flusso: il collegamento c'è solo con un «No» contestabile e porta al riquadro «Dopo i tuoi incontri»", () => {
  const src = leggi("../landing/app/moduli/flusso.js");
  const blocco = src.slice(src.indexOf("function bloccoControlloFoto("), src.indexOf("function bloccoControlloFoto(") + 2500);
  assert.match(blocco, /contesta: noDaContestare\(\) \? vaiAContesta : null/);
  assert.match(src, /function noDaContestare\(\) \{[^}]*rigaContesta\(contesta\.stato, x\.k\)\.bottone === "contesta"/);
  assert.match(src, /id: "dopo-i-tuoi-incontri"/);
  const vai = src.slice(src.indexOf("function vaiAContesta("), src.indexOf("function vaiAContesta(") + 600);
  assert.match(vai, /getElementById\("dopo-i-tuoi-incontri"\)/);
  assert.match(vai, /\.focus\(\)/);
});

test("service worker: versione aumentata", () => {
  assert.ok(!leggi("../landing/app/sw.js").includes('"presente-app-99"'));
});
