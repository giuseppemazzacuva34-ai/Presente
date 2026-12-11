// «Chiamata persa» (issue #4, spec v1.5): le richieste del telefono.
//   GET  /app/api/chiamata/perse        → { ok, perse: [{ chi, quando }] }  (dal più recente; solo id e ora)
//   POST /app/api/chiamata/perse/viste  { chi? } → { ok }                    («Ho capito»: una persona, o tutte senza chi)
// Chi è lo dice SOLO il token. Spento finché ACCESSO_APP non vale «si». Supabase finto, nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chiamataApi, PERCORSO_CHIAMATA } from "../worker/chiamata_api.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ID = "11111111-2222-4333-8444-555555555555";
const ALTRO = "66666666-7777-4888-9999-000000000000";
const TOKEN = "eyJhbGciOi.utente-di-prova.firma12345";
const ENV = { ACCESSO_APP: "si", SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta" };

function supabaseFinto({ perse = [{ chi: ALTRO, quando: "2026-12-10T17:42:00+00:00" }], stato = 200 } = {}) {
  const rpc = [];
  const f = async (url, opzioni = {}) => {
    const u = new URL(url);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: ID });
    if (u.pathname.startsWith("/rest/v1/rpc/")) {
      rpc.push([u.pathname.slice(13), JSON.parse(opzioni.body)]);
      if (stato !== 200) return new Response("{}", { status: stato });
      return Response.json(u.pathname.endsWith("chiamate_perse") ? perse : 1);
    }
    return new Response("{}", { status: 404 });
  };
  return { f, rpc };
}
const richiesta = (percorso, { metodo = "GET", corpo } = {}) => new Request("https://presenteincontri.app" + percorso, {
  method: metodo,
  headers: { authorization: `Bearer ${TOKEN}`, ...(corpo !== undefined ? { "content-type": "application/json" } : {}) },
  body: corpo === undefined ? undefined : JSON.stringify(corpo),
});

test("GET /perse: le chiamate perse di chi ha il token, solo id e ora", async () => {
  const { f, rpc } = supabaseFinto();
  const r = await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse"), ENV, f);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { ok: true, perse: [{ chi: ALTRO, quando: "2026-12-10T17:42:00.000Z" }] });
  assert.deepEqual(rpc, [["chiamate_perse", { p_utente: ID }]]);
});

test("GET /perse: database giù → 503 «riprova»; POST → 405", async () => {
  const r = await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse"), ENV, supabaseFinto({ stato: 500 }).f);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false, motivo: "riprova" });
  assert.equal((await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse", { metodo: "POST", corpo: {} }), ENV, supabaseFinto().f)).status, 405);
});

test("POST /perse/viste: «Ho capito» per una persona o per tutte; mai per conto di altri", async () => {
  const uno = supabaseFinto();
  const r = await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse/viste", { metodo: "POST", corpo: { chi: ALTRO, per: ALTRO } }), ENV, uno.f);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(uno.rpc, [["chiamata_persa_vista", { p_utente: ID, p_chi: ALTRO }]]);
  const tutte = supabaseFinto();
  await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse/viste", { metodo: "POST", corpo: {} }), ENV, tutte.f);
  assert.deepEqual(tutte.rpc, [["chiamata_persa_vista", { p_utente: ID, p_chi: null }]]);
  const sbagliata = await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse/viste", { metodo: "POST", corpo: { chi: "x" } }), ENV, supabaseFinto().f);
  assert.equal(sbagliata.status, 400);
  const giu = await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse/viste", { metodo: "POST", corpo: {} }), ENV, supabaseFinto({ stato: 500 }).f);
  assert.equal(giu.status, 503);
});

test("spento senza ACCESSO_APP «si»", async () => {
  const r = await chiamataApi(richiesta(PERCORSO_CHIAMATA + "/perse"), { ...ENV, ACCESSO_APP: "no" }, supabaseFinto().f);
  assert.equal(r.status, 404);
});
