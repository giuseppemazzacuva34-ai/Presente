// #6 v1.5 «Foto non sue» (CPO, 4/12), passo 3 della linea «sviluppatore-b»: l'avviso in home sopra «Ci sarò lunedì»,
// il foglio «Perché?» (chiudibile con Esc) e il nuovo testo quando «Ci sarò lunedì» è rifiutato.
// Aggiunte minime nei file condivisi (flusso.js, avvio.js, sw.js). Nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vistaAvvisoControllo, TESTI_CONTROLLO_FOTO as T } from "../landing/app/moduli/controllo_foto.js";

const leggi = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const h = (tag, attributi = {}, ...figli) => ({ tag, attributi: attributi || {}, figli: figli.flat(Infinity).filter((x) => x != null && x !== false) });
const testi = (n) => (typeof n === "string" ? [n] : n && n.figli ? n.figli.flatMap(testi) : []);
const trova = (n, f) => (n && n.figli ? [n].filter(f).concat(n.figli.flatMap((x) => trova(x, f))) : []);

test("vista: senza controllo nulla; con controllo titolo, testo e «Perché?» come pulsante da tastiera", () => {
  assert.equal(vistaAvvisoControllo(h, null, {}), null);
  const v = vistaAvvisoControllo(h, { titolo: T.titolo, testo: T.testo, scaduto: null }, { perche: false, apri: () => {}, chiudi: () => {} });
  assert.equal(v.attributi.role, "region");
  assert.equal(v.attributi["aria-label"], T.titolo);
  const t = testi(v);
  assert.ok(t.includes(T.titolo) && t.includes(T.testo));
  assert.ok(!t.includes(T.scaduto));
  assert.ok(!t.includes(T.foglioPerche));
  const b = trova(v, (n) => n.tag === "button" && testi(n).join("") === T.perche);
  assert.equal(b.length, 1);
  assert.equal(b[0].attributi.type, "button");
  assert.equal(b[0].attributi["aria-expanded"], "false");
});

test("vista: dopo i 7 giorni c'è la riga sul tempo passato", () => {
  const v = vistaAvvisoControllo(h, { titolo: T.titolo, testo: T.testo, scaduto: T.scaduto }, { perche: false, apri() {}, chiudi() {} });
  assert.ok(testi(v).includes(T.scaduto));
});

test("vista: «Perché?» aperto mostra il foglio con «Chiudi»; Esc lo chiude", () => {
  let chiuso = 0;
  const v = vistaAvvisoControllo(h, { titolo: T.titolo, testo: T.testo, scaduto: null }, { perche: true, apri() {}, chiudi: () => { chiuso++; } });
  assert.ok(testi(v).includes(T.foglioPerche));
  const [foglio] = trova(v, (n) => n.attributi && n.attributi.id === "controllo-foto-perche");
  assert.ok(foglio);
  const [chiudi] = trova(foglio, (n) => n.tag === "button" && testi(n).join("") === T.chiudi);
  chiudi.attributi.onclick();
  foglio.attributi.onkeydown({ key: "a" });
  foglio.attributi.onkeydown({ key: "Escape" });
  assert.equal(chiuso, 2);
  const [b] = trova(v, (n) => n.tag === "button" && testi(n).join("") === T.perche);
  assert.equal(b.attributi["aria-expanded"], "true");
  assert.equal(b.attributi["aria-controls"], "controllo-foto-perche");
});

test("flusso: «Ci sarò lunedì» rifiutato dice il testo della v1.5", () => {
  const src = leggi("../landing/app/moduli/flusso.js");
  const blocco = src.slice(src.indexOf("const MESSAGGI_STANZA = {"), src.indexOf("};", src.indexOf("const MESSAGGI_STANZA = {")));
  const riga = blocco.split("\n").find((l) => /^\s*controllo_foto:/.test(l));
  assert.ok(riga.includes(JSON.stringify(T.ciSaro)), riga);
});

test("flusso: avviso sopra «Ci sarò lunedì» (home prima della stanza e blocco della stanza), letto col modulo", () => {
  const src = leggi("../landing/app/moduli/flusso.js");
  assert.match(src, /from "\.\/controllo_foto\.js"/);
  assert.match(src, /controlloFotoApi = \(telefono && opzioni\.riepilogo && opzioni\.riepilogo\.controlloFoto\) \|\| null;/);
  const prima = src.slice(src.indexOf("function homePrimaDellaStanza("), src.indexOf("function schermataHome("));
  assert.ok(prima.indexOf("bloccoControlloFoto()") > -1 && prima.indexOf("bloccoControlloFoto()") < prima.indexOf("piede)"));
  const blocco = src.slice(src.indexOf("function bloccoStanza("), src.indexOf("function bloccoStanza(") + 1500);
  assert.match(blocco, /bloccoControlloFoto\(\)/);
});

test("avvio: lo stato del controllo col proprio token, accanto al riepilogo", () => {
  assert.match(leggi("../landing/app/avvio.js"), /riepilogo\.controlloFoto = creaControlloFoto\(\{ token: \(\) => accesso\.token\(\)/);
});

test("service worker: modulo nella cache, versione aumentata", () => {
  const sw = leggi("../landing/app/sw.js");
  assert.ok(sw.includes('"/app/moduli/controllo_foto.js"'));
  assert.ok(!sw.includes('"presente-app-96"'));
});
