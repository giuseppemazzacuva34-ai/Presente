// #6 v1.5 «Foto non sue» (CPO, 4/12), punto 5 «Esito», passo 6 della linea «sviluppatore-b»: la riga nell'app.
// «Verificata: "Tutto a posto: puoi di nuovo entrare nelle stanze." L'avviso sparisce; "Ci sarò lunedì" torna normale.»
// Una volta sola: «Ho capito» la segna come vista (POST esito_foto_visto). Nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creaControlloFoto, vistaEsitoFoto, TESTI_ESITO_FOTO as E } from "../landing/app/moduli/controllo_foto.js";

const leggiFile = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const h = (tag, attributi = {}, ...figli) => ({ tag, attributi: attributi || {}, figli: figli.flat(Infinity).filter((x) => x != null && x !== false) });
const testi = (n) => (typeof n === "string" ? [n] : n && n.figli ? n.figli.flatMap(testi) : []);
const trova = (n, f) => (n && n.figli ? [n].filter(f).concat(n.figli.flatMap((x) => trova(x, f))) : []);

function finto(risposta) {
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    chiamate.push({ url, metodo: opzioni.method || "GET", corpo: opzioni.body ? JSON.parse(opzioni.body) : null,
      auth: opzioni.headers && opzioni.headers.authorization });
    return risposta instanceof Response ? risposta : Response.json(risposta);
  };
  return { f, chiamate };
}

test("testi della spec v1.5", () => {
  assert.equal(E.verificata, "Tutto a posto: puoi di nuovo entrare nelle stanze.");
  assert.equal(E.ok, "Ho capito");
});

test("leggiEsito: chiede col proprio token e dà solo «verificata» o null", async () => {
  const s = finto({ ok: true, esito: "verificata" });
  const c = creaControlloFoto({ token: () => "tok", fetch: s.f });
  assert.deepEqual(await c.leggiEsito(), { ok: true, esito: "verificata" });
  assert.deepEqual(s.chiamate, [{ url: "/app/api/incontro?esito_foto=1", metodo: "GET", corpo: null, auth: "Bearer tok" }]);
  assert.deepEqual(await creaControlloFoto({ token: () => "tok", fetch: finto({ ok: true, esito: null }).f }).leggiEsito(),
    { ok: true, esito: null });
});

test("leggiEsito: forma sconosciuta, errore o senza accesso → nessun esito da mostrare", async () => {
  for (const x of [{ ok: true, esito: "non_corrisponde" }, { ok: true }, { ok: false }, new Response("{}", { status: 503 })]) {
    const r = await creaControlloFoto({ token: () => "tok", fetch: finto(x).f }).leggiEsito();
    assert.equal(r.ok, false, JSON.stringify(x));
  }
  const s = finto({ ok: true, esito: "verificata" });
  assert.deepEqual(await creaControlloFoto({ token: () => null, fetch: s.f }).leggiEsito(), { ok: false, motivo: "accesso" });
  assert.equal(s.chiamate.length, 0);
});

test("esitoVisto: POST { azione: \"esito_foto_visto\" } col proprio token, senza altri dati", async () => {
  const s = finto({ ok: true });
  const c = creaControlloFoto({ token: () => "tok", fetch: s.f });
  assert.deepEqual(await c.esitoVisto(), { ok: true });
  assert.deepEqual(s.chiamate, [{ url: "/app/api/incontro", metodo: "POST", corpo: { azione: "esito_foto_visto" }, auth: "Bearer tok" }]);
  assert.equal((await creaControlloFoto({ token: () => "tok", fetch: finto(new Response("{}", { status: 503 })).f }).esitoVisto()).ok, false);
});

test("vista: senza esito nulla; con «verificata» riga di stato e «Ho capito» da tastiera", () => {
  assert.equal(vistaEsitoFoto(h, null, { ok() {} }), null);
  assert.equal(vistaEsitoFoto(h, "non_corrisponde", { ok() {} }), null);
  let toccato = 0;
  const v = vistaEsitoFoto(h, "verificata", { ok: () => { toccato++; } });
  assert.equal(v.attributi.role, "status");
  assert.ok(testi(v).includes(E.verificata));
  const [b] = trova(v, (n) => n.tag === "button" && testi(n).join("") === E.ok);
  assert.equal(b.attributi.type, "button");
  b.attributi.onclick();
  assert.equal(toccato, 1);
});

test("home: la riga dell'esito sta con l'avviso del controllo (flusso.js) e il client nuovo è nella cache (sw.js)", () => {
  const flusso = leggiFile("../landing/app/moduli/flusso.js");
  assert.match(flusso, /vistaEsitoFoto\(h, /);
  assert.match(flusso, /esitoVisto\(\)/);
  assert.match(leggiFile("../landing/app/sw.js"), /const VERSIONE = "presente-app-(\d+)"/);
  const v = Number(leggiFile("../landing/app/sw.js").match(/presente-app-(\d+)/)[1]);
  assert.ok(v >= 98, "versione della cache aumentata");
});
