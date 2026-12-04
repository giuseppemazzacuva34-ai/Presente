// Codici d'invito del test interno dal pannello di chi decide (issue #8 passo 2, D154 B; spec v1.1: «dopo il 29/11
// l'iscrizione si fa solo con un codice nuovo dall'amministratore»). POST /app/api/pannello/inviti { quanti }.
// I codici escono una volta sola, in questa risposta; nel database va solo l'impronta. Supabase finto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pannelloApi, PERCORSO_PANNELLO } from "../worker/pannello_api.js";
import { improntaInvito, formatoInvito } from "../worker/inviti_tester.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ID = "11111111-2222-4333-8444-555555555555";
const TOKEN = "eyJhbGciOi.utente-di-prova.firma12345";
const ENV = { ACCESSO_APP: "si", SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta" };
const f = async (url) => new URL(url).pathname === "/auth/v1/user" ? Response.json({ id: ID }) : new Response("{}", { status: 404 });

function finta({ moderatore = true, creati = (n) => n } = {}) {
  const chiamate = [];
  return {
    chiamate,
    eModeratore: async () => moderatore,
    ora: () => Date.parse("2026-12-08T10:00:00+01:00"),
    creaInviti: async (impronte) => { chiamate.push(impronte); return typeof creati === "function" ? creati(impronte.length) : creati; },
  };
}
const richiesta = (corpo, metodo = "POST") => new Request("https://presenteincontri.app" + PERCORSO_PANNELLO + "/inviti", {
  method: metodo, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: metodo === "POST" ? JSON.stringify(corpo) : undefined,
});

test("chi decide crea 5 codici: escono i codici, nel database solo le loro impronte", async () => {
  const op = finta();
  const r = await pannelloApi(richiesta({ quanti: 5 }), ENV, f, op);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const d = await r.json();
  assert.equal(d.ok, true);
  assert.equal(d.codici.length, 5);
  assert.equal(new Set(d.codici).size, 5);
  for (const c of d.codici) assert.equal(formatoInvito(c), true);
  assert.equal(d.scade, "2026-12-15T22:59:59.999Z"); // creati l'8/12: sette giorni (spec #8 v1.2)
  assert.equal(op.chiamate.length, 1);
  assert.deepEqual(op.chiamate[0], await Promise.all(d.codici.map(improntaInvito)));
});

test("solo da 1 a 20 codici per volta", async () => {
  for (const quanti of [0, 21, -1, 2.5, "5", null]) {
    const op = finta();
    assert.equal((await pannelloApi(richiesta({ quanti }), ENV, f, op)).status, 400, String(quanti));
    assert.equal(op.chiamate.length, 0);
  }
});

test("chi non è moderatore non crea codici", async () => {
  const op = finta({ moderatore: false });
  assert.equal((await pannelloApi(richiesta({ quanti: 3 }), ENV, f, op)).status, 403);
  assert.equal(op.chiamate.length, 0);
});

test("il database non li salva tutti: nessun codice esce (non si danno codici che non funzionano)", async () => {
  for (const creati of [null, 2]) {
    const r = await pannelloApi(richiesta({ quanti: 3 }), ENV, f, finta({ creati }));
    assert.equal(r.status, 503);
    assert.equal(JSON.stringify(await r.json()).includes("codici"), false);
  }
});

test("solo POST", async () => {
  assert.equal((await pannelloApi(richiesta(null, "GET"), ENV, f, finta())).status, 405);
});

// L'amministratore del test interno è chi sta nel segreto EMAIL_TESTER (solo Giuseppe, PR #416): crea i codici anche
// se la tabella moderatori è ancora vuota. Un tester entrato con un invito no.
const conEmail = (persona) => async (url) => new URL(url).pathname === "/auth/v1/user" ? Response.json(persona) : new Response("{}", { status: 404 });

test("chi è in EMAIL_TESTER (email confermata) crea codici anche senza essere moderatore", async () => {
  const op = finta({ moderatore: false });
  const env = { ...ENV, EMAIL_TESTER: "giuseppe@example.com" };
  const r = await pannelloApi(richiesta({ quanti: 2 }), env, conEmail({ id: ID, email: "Giuseppe@example.com", email_confirmed_at: "2026-11-25T09:00:00Z" }), op);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).codici.length, 2);
});

test("un tester entrato con un invito, o un'email in elenco non confermata, non crea codici", async () => {
  const env = { ...ENV, EMAIL_TESTER: "giuseppe@example.com" };
  for (const persona of [
    { id: ID, email: "invitata@example.com", email_confirmed_at: "2026-11-30T09:00:00Z", app_metadata: { tester_invito: true } },
    { id: ID, email: "giuseppe@example.com", email_confirmed_at: null },
  ]) {
    const op = finta({ moderatore: false });
    assert.equal((await pannelloApi(richiesta({ quanti: 2 }), env, conEmail(persona), op)).status, 403);
    assert.equal(op.chiamate.length, 0);
  }
});

test("EMAIL_TESTER non apre le altre parti del pannello a chi non è moderatore", async () => {
  const env = { ...ENV, EMAIL_TESTER: "giuseppe@example.com" };
  const req = new Request("https://presenteincontri.app" + PERCORSO_PANNELLO + "/coda", { headers: { authorization: `Bearer ${TOKEN}` } });
  const op = { ...finta({ moderatore: false }), coda: async () => [] };
  assert.equal((await pannelloApi(req, env, conEmail({ id: ID, email: "giuseppe@example.com", email_confirmed_at: "2026-11-25T09:00:00Z" }), op)).status, 403);
});
