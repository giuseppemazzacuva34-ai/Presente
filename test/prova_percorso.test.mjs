// Prova del percorso del tester in produzione (#8, priorità 3 del 30/11): link d'invito → accesso → app → stanza.
// Il sito è finto: nessuna rete. Lo script vero non manda email, non crea account e usa solo un indirizzo .invalid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { provaPercorso, EMAIL_PROVA, INVITO_INESISTENTE, riassunto } from "../scripts/prova_percorso.mjs";
import { formatoInvito } from "../worker/inviti_tester.js";

const BASE = "https://presenteincontri.app";

function sitoFinto(sovrascrivi = {}) {
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    const u = new URL(url);
    const corpo = opzioni.body ? JSON.parse(opzioni.body) : null;
    chiamate.push({ percorso: u.pathname, metodo: opzioni.method || "GET", headers: opzioni.headers || {}, corpo });
    const chiave = `${opzioni.method || "GET"} ${u.pathname}`;
    if (sovrascrivi[chiave]) return sovrascrivi[chiave](corpo, opzioni);
    if (chiave === "GET /app/") return new Response("<!doctype html><html lang=\"it\"><title>presente!</title>", { status: 200, headers: { "content-type": "text/html" } });
    if (chiave === "GET /app/config.json") return Response.json({ accesso: true, modo: "tester" });
    if (chiave === "POST /app/api/accesso") {
      const h = opzioni.headers || {};
      if (!h.origin) return Response.json({ ok: false, motivo: "origine" }, { status: 403 });
      if (corpo?.invito) return Response.json({ ok: false, motivo: "invito_assente" });
      return Response.json({ ok: false, motivo: "non_aperto" });
    }
    if (chiave === "GET /app/api/chiavi") return Response.json({ ok: false, motivo: "accesso" }, { status: 401 });
    if (chiave === "GET /app/moduli/questionario_beta.js") return new Response("export function creaQuestionarioBeta() {}", { status: 200, headers: { "content-type": "text/javascript" } });
    return new Response("no", { status: 404 });
  };
  return { f, chiamate };
}

test("indirizzo e codice di prova: mai una persona vera, mai un codice che può esistere", () => {
  assert.match(EMAIL_PROVA, /@[a-z0-9.-]+\.invalid$/);
  // Il codice ha il formato giusto, così la domanda arriva fino al database (1 probabilità su 10^15 che esista davvero).
  assert.equal(formatoInvito(INVITO_INESISTENTE), true);
});

test("sito sano: tutti i passi ok", async () => {
  const { f, chiamate } = sitoFinto();
  const esiti = await provaPercorso({ base: BASE, f });
  assert.deepEqual(esiti.map((e) => [e.passo, e.ok]), [
    ["app", true],
    ["config", true],
    ["accesso_senza_origine", true],
    ["fuori_elenco", true],
    ["invito_inesistente", true],
    ["api_senza_token", true],
    ["questionario_beta", true],
  ]);
  // Al massimo 3 richieste a /app/api/accesso (limite 5 al minuto), e mai con un indirizzo che non sia .invalid.
  const accessi = chiamate.filter((c) => c.percorso === "/app/api/accesso");
  assert.equal(accessi.length, 3);
  for (const c of accessi) assert.equal(c.corpo.email, EMAIL_PROVA);
  // Nessuna richiesta alla home «/» (conterebbe come visita) né all'iscrizione della lista.
  assert.ok(chiamate.every((c) => c.percorso !== "/" && c.percorso !== "/iscrizione" && c.percorso !== "/completa"));
});

test("accesso aperto a tutti per sbaglio: il passo «fuori_elenco» fallisce", async () => {
  const { f } = sitoFinto({ "POST /app/api/accesso": (corpo, o) => (o.headers.origin ? Response.json({ ok: true }) : Response.json({ ok: false, motivo: "origine" }, { status: 403 })) });
  const esiti = await provaPercorso({ base: BASE, f });
  assert.equal(esiti.find((e) => e.passo === "fuori_elenco").ok, false);
  assert.equal(esiti.find((e) => e.passo === "invito_inesistente").ok, false);
});

test("config con accesso spento: il passo «config» fallisce e dice cosa ha visto", async () => {
  const { f } = sitoFinto({ "GET /app/config.json": () => Response.json({ accesso: false }) });
  const esiti = await provaPercorso({ base: BASE, f });
  const c = esiti.find((e) => e.passo === "config");
  assert.equal(c.ok, false);
  assert.match(c.visto, /accesso=false/);
});

test("database muto («generico»): i passi che lo usano falliscono", async () => {
  const { f } = sitoFinto({ "POST /app/api/accesso": (corpo, o) => (o.headers.origin ? Response.json({ ok: false, motivo: "generico" }) : Response.json({ ok: false, motivo: "origine" }, { status: 403 })) });
  const esiti = await provaPercorso({ base: BASE, f });
  assert.equal(esiti.find((e) => e.passo === "fuori_elenco").ok, false);
});

test("API senza token che risponde 200: fallisce", async () => {
  const { f } = sitoFinto({ "GET /app/api/chiavi": () => Response.json({ ok: true }) });
  const esiti = await provaPercorso({ base: BASE, f });
  assert.equal(esiti.find((e) => e.passo === "api_senza_token").ok, false);
});

test("rete giù: nessuna eccezione, tutti i passi falliti con «rete»", async () => {
  const f = async () => { throw new TypeError("fetch failed"); };
  const esiti = await provaPercorso({ base: BASE, f });
  assert.equal(esiti.length, 7);
  assert.ok(esiti.every((e) => e.ok === false && e.visto === "rete"));
});

test("riassunto: tabella in markdown, esito complessivo", () => {
  const r = riassunto([{ passo: "app", ok: true, visto: "200" }, { passo: "config", ok: false, visto: "accesso=false" }]);
  assert.equal(r.ok, false);
  assert.match(r.tabella, /\| app \| ✅ \| 200 \|/);
  assert.match(r.tabella, /\| config \| ❌ \| accesso=false \|/);
});

test("questionario finale della beta non pubblicato (404 o file sbagliato): il passo «questionario_beta» fallisce", async () => {
  for (const risposta of [() => new Response("no", { status: 404 }), () => new Response("export const altro = 1;", { status: 200 })]) {
    const { f } = sitoFinto({ "GET /app/moduli/questionario_beta.js": risposta });
    const esiti = await provaPercorso({ base: BASE, f });
    const q = esiti.find((e) => e.passo === "questionario_beta");
    assert.equal(q?.ok, false);
  }
});
