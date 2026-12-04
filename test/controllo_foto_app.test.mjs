// #6 v1.5 «Foto non sue» (CPO, 4/12), passo 2 della linea «sviluppatore-b»: il modulo dell'app con i testi della spec
// e la lettura dello stato (GET /app/api/incontro?controllo_foto=1). Fetch finto, nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creaControlloFoto, avvisoControllo, TESTI_CONTROLLO_FOTO as T } from "../landing/app/moduli/controllo_foto.js";

const risponde = (stato, corpo, viste = []) => async (url, o) => {
  viste.push({ url, o });
  return new Response(JSON.stringify(corpo), { status: stato });
};

test("leggi: usa il proprio token e passa solo { attivo, scaduto }", async () => {
  const viste = [];
  const c = creaControlloFoto({ token: async () => "tok", fetch: risponde(200, { ok: true, controllo: { attivo: true, scaduto: false, x: 1 } }, viste) });
  assert.deepEqual(await c.leggi(), { ok: true, controllo: { attivo: true, scaduto: false } });
  assert.equal(viste[0].url, "/app/api/incontro?controllo_foto=1");
  assert.equal(viste[0].o.headers.authorization, "Bearer tok");
});

test("leggi: nessun controllo → attivo false", async () => {
  const c = creaControlloFoto({ token: async () => "tok", fetch: risponde(200, { ok: true, controllo: { attivo: false } }) });
  assert.deepEqual(await c.leggi(), { ok: true, controllo: { attivo: false, scaduto: false } });
});

test("leggi: senza token, 401, errore, rete giù o forma sbagliata → ok false (l'avviso non si inventa)", async () => {
  assert.deepEqual(await creaControlloFoto({ token: async () => null, fetch: risponde(200, {}) }).leggi(), { ok: false, motivo: "accesso" });
  assert.deepEqual(await creaControlloFoto({ token: async () => "t", fetch: risponde(401, {}) }).leggi(), { ok: false, motivo: "accesso" });
  assert.deepEqual(await creaControlloFoto({ token: async () => "t", fetch: risponde(503, {}) }).leggi(), { ok: false, motivo: "lettura" });
  assert.deepEqual(await creaControlloFoto({ token: async () => "t", fetch: async () => { throw new Error("x"); } }).leggi(), { ok: false, motivo: "rete" });
  for (const corpo of [{ ok: true }, { ok: true, controllo: { attivo: "si" } }, { ok: true, controllo: { attivo: true } }]) {
    assert.deepEqual(await creaControlloFoto({ token: async () => "t", fetch: risponde(200, corpo) }).leggi(), { ok: false, motivo: "lettura" }, JSON.stringify(corpo));
  }
});

test("testi della spec v1.5: avviso, «Ci sarò lunedì», «Perché?», tempo passato", () => {
  assert.equal(T.titolo, "Le tue foto sono in controllo");
  assert.equal(T.testo, "Due persone che hai incontrato non hanno riconosciuto le tue foto. Succede: foto vecchie, luce diversa. Per tornare nelle stanze ti basta una foto scattata adesso.");
  assert.equal(T.ciSaro, "Per ora non puoi entrare in una nuova stanza: prima serve la foto.");
  assert.equal(T.perche, "Perché?");
  assert.match(T.foglioPerche, /^Dopo un incontro chiediamo a tutti: «Le foto erano davvero sue\?»\. Quando due persone diverse rispondono no, controlliamo\. Non sappiamo e non ti diremo chi ha risposto\. Se pensi che un no sia sbagliato, puoi contestarlo dal tuo profilo\.$/);
  assert.equal(T.scaduto, "Il tempo consigliato è passato: puoi mandare la foto quando vuoi.");
  assert.equal(T.faiFoto, "Fai la foto");
});

test("avvisoControllo: niente avviso senza controllo; con controllo titolo e testo; dopo i 7 giorni la riga in più", () => {
  assert.equal(avvisoControllo(null), null);
  assert.equal(avvisoControllo({ attivo: false, scaduto: false }), null);
  assert.deepEqual(avvisoControllo({ attivo: true, scaduto: false }), { titolo: T.titolo, testo: T.testo, scaduto: null });
  assert.deepEqual(avvisoControllo({ attivo: true, scaduto: true }), { titolo: T.titolo, testo: T.testo, scaduto: T.scaduto });
});

test("nessun testo dice chi, quando o quale incontro; mai «niente foto», mai «gratis»", () => {
  const tutto = JSON.stringify(T);
  assert.doesNotMatch(tutto, /niente foto|gratis/i);
  assert.doesNotMatch(tutto, /\b(il|lo) ha detto\b|\bnome\b/i);
});
