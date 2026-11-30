// «Foto non sue» nel pannello di chi decide (issue #6 spec v1 «Casi limite»: revisione di Giuseppe; D51 A; linea
// «sviluppatore-b»).
//   GET  /app/api/pannello/controlli_foto        → { ok: true, controlli: [{ persona, nome, scade_il, tua }] }
//   POST /app/api/pannello/verifica_foto { id }  → { ok: true } | { ok: false, motivo }
// Chi decide = token + tabella moderatori; il database controlla di nuovo (verifica_foto). Il Worker lascia passare
// SOLO quella forma: chi ha risposto «No» e gli incontri non arrivano mai al browser. Supabase finto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pannelloApi, PERCORSO_PANNELLO } from "../worker/pannello_api.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ID = "11111111-2222-4333-8444-555555555555";
const P = "aaaaaaaa-2222-4333-8444-555555555555";
const TOKEN = "eyJhbGciOi.utente-di-prova.firma12345";
const SITO = "https://presenteincontri.app";
const ENV = { ACCESSO_APP: "si", SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta" };
const RIGA = { persona: P, nome: "Ada", scade_il: "2026-12-05T10:00:00+00:00", tua: false };

function supabase({ moderatore = true, elenco = [], verifica = "verificata", viste = [] } = {}) {
  return async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: ID });
    viste.push([u.pathname, JSON.parse(init.body || "{}")]);
    if (u.pathname === "/rest/v1/rpc/e_moderatore") return Response.json(moderatore);
    if (u.pathname === "/rest/v1/rpc/controlli_foto_da_verificare") return elenco === null ? new Response("{}", { status: 500 }) : Response.json(elenco);
    if (u.pathname === "/rest/v1/rpc/verifica_foto") return verifica === null ? new Response("{}", { status: 500 }) : Response.json(verifica);
    return new Response("{}", { status: 404 });
  };
}
const get = () => new Request(SITO + PERCORSO_PANNELLO + "/controlli_foto", { headers: { authorization: `Bearer ${TOKEN}` } });
const post = (corpo) => new Request(SITO + PERCORSO_PANNELLO + "/verifica_foto", {
  method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(corpo) });

test("controlli foto: GET con l'id del token, solo per i moderatori", async () => {
  const viste = [];
  const r = await pannelloApi(get(), ENV, supabase({ elenco: [RIGA, { ...RIGA, nome: null, tua: true }], viste }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, controlli: [RIGA, { ...RIGA, nome: null, tua: true }] });
  assert.deepEqual(viste[1], ["/rest/v1/rpc/controlli_foto_da_verificare", { p_moderatore: ID }]);
  assert.equal(r.headers.get("cache-control"), "no-store");

  const nonMod = [];
  const no = await pannelloApi(get(), ENV, supabase({ moderatore: false, viste: nonMod }));
  assert.equal(no.status, 403);
  assert.deepEqual(nonMod.map((c) => c[0]), ["/rest/v1/rpc/e_moderatore"]);
});

test("controlli foto: campi in più (chi ha risposto, incontri, foto) non passano mai al browser", async () => {
  const r = await pannelloApi(get(), ENV, supabase({ elenco: [{ ...RIGA, rispondenti: [ID], porta_id: ID, foto: "x.jpg" }] }));
  assert.equal(r.status, 200);
  assert.deepEqual((await r.json()).controlli, [RIGA]);
});

test("controlli foto: forma sconosciuta o errore del database → 503 riprova", async () => {
  for (const elenco of [null, { non: "lista" }, [{ ...RIGA, persona: "x" }], [{ ...RIGA, nome: 7 }], [{ ...RIGA, nome: "x".repeat(41) }],
    [{ ...RIGA, scade_il: "domani" }], [{ ...RIGA, scade_il: null }], [{ ...RIGA, tua: "no" }], [null]]) {
    const r = await pannelloApi(get(), ENV, supabase({ elenco }));
    assert.equal(r.status, 503, JSON.stringify(elenco));
    assert.deepEqual(await r.json(), { ok: false, motivo: "riprova" });
  }
});

test("verifica foto: con l'id del token come moderatore", async () => {
  const viste = [];
  const r = await pannelloApi(post({ id: P }), ENV, supabase({ viste }));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(viste[1], ["/rest/v1/rpc/verifica_foto", { p_moderatore: ID, p_persona: P }]);
});

test("verifica foto: nessun controllo, propria, non moderatore → risposta chiara, niente 500", async () => {
  for (const motivo of ["nessun_controllo", "propria", "non_moderatore"]) {
    const r = await pannelloApi(post({ id: P }), ENV, supabase({ verifica: motivo }));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: false, motivo });
  }
});

test("verifica foto: dati non validi → 400, il database non viene chiamato", async () => {
  for (const corpo of [{ id: "x" }, {}, { id: 42 }, { persona: P }]) {
    const viste = [];
    const r = await pannelloApi(post(corpo), ENV, supabase({ viste }));
    assert.equal(r.status, 400, JSON.stringify(corpo));
    assert.ok(!viste.some((v) => v[0] === "/rest/v1/rpc/verifica_foto"));
  }
});

test("verifica foto: risposta strana o errore del database → 503 riprova", async () => {
  for (const verifica of [null, "boh", 42]) {
    const r = await pannelloApi(post({ id: P }), ENV, supabase({ verifica }));
    assert.equal(r.status, 503, String(verifica));
  }
});

test("controlli foto: metodi giusti e spento finché ACCESSO_APP non vale «si»", async () => {
  const r = await pannelloApi(new Request(SITO + PERCORSO_PANNELLO + "/controlli_foto", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` } }), ENV, supabase());
  assert.equal(r.status, 405);
  assert.equal(r.headers.get("allow"), "GET");
  const g = await pannelloApi(new Request(SITO + PERCORSO_PANNELLO + "/verifica_foto", { headers: { authorization: `Bearer ${TOKEN}` } }), ENV, supabase());
  assert.equal(g.status, 405);
  const spento = await pannelloApi(get(), { ...ENV, ACCESSO_APP: "tester" }, supabase());
  assert.equal(spento.status, 404);
});
