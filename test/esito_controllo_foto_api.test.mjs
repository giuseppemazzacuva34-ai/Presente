// #6 v1.5 «Foto non sue» (CPO, 4/12), punto 5 «Esito», passo 5 della linea «sviluppatore-b»: il Worker.
//   GET  /app/api/incontro?esito_foto=1             → esito_controllo_foto della persona del token
//        { ok: true, esito: "verificata" | null }
//   POST /app/api/incontro { azione: "esito_foto_visto" } → esito_controllo_foto_visto («Ho capito»)
//        { ok: true }
// Mai chi ha verificato, mai chi aveva risposto «No». Supabase finto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { incontroApi, PERCORSO_INCONTRO } from "../worker/incontro_api.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ID = "11111111-2222-4333-8444-555555555555";
const TOKEN = "eyJhbGciOi.utente-di-prova.firma12345";
const ENV = { ACCESSO_APP: "si", SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta" };

function supabaseFinto(risposte) {
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    const u = new URL(url);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: ID });
    chiamate.push({ percorso: u.pathname, corpo: opzioni.body ? JSON.parse(opzioni.body) : null });
    const nome = u.pathname.replace("/rest/v1/rpc/", "");
    if (Object.hasOwn(risposte, nome)) {
      const x = risposte[nome];
      return x instanceof Response ? x : Response.json(x);
    }
    return new Response("{}", { status: 404 });
  };
  return { f, chiamate };
}
const leggi = () => new Request("https://presenteincontri.app" + PERCORSO_INCONTRO + "?esito_foto=1",
  { headers: { authorization: `Bearer ${TOKEN}` } });
const visto = (corpo = { azione: "esito_foto_visto" }) => new Request("https://presenteincontri.app" + PERCORSO_INCONTRO,
  { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(corpo) });

test("esito_foto: verificata → { esito: \"verificata\" }, chiede solo per la persona del token", async () => {
  const s = supabaseFinto({ esito_controllo_foto: "verificata" });
  const r = await incontroApi(leggi(), ENV, s.f);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, esito: "verificata" });
  assert.deepEqual(s.chiamate, [{ percorso: "/rest/v1/rpc/esito_controllo_foto", corpo: { p_persona: ID } }]);
});

test("esito_foto: nessun esito → { esito: null }", async () => {
  const r = await incontroApi(leggi(), ENV, supabaseFinto({ esito_controllo_foto: null }).f);
  assert.deepEqual(await r.json(), { ok: true, esito: null });
});

test("esito_foto: forma sconosciuta o database giù → 503 «riprova»", async () => {
  for (const x of ["non_corrisponde", 1, [], { esito: "verificata" }, new Response("{}", { status: 500 })]) {
    const r = await incontroApi(leggi(), ENV, supabaseFinto({ esito_controllo_foto: x }).f);
    assert.equal(r.status, 503, JSON.stringify(x));
    assert.deepEqual(await r.json(), { ok: false, motivo: "riprova" });
  }
});

test("esito_foto_visto: segna per la persona del token, anche se era già visto", async () => {
  for (const quante of [1, 0]) {
    const s = supabaseFinto({ esito_controllo_foto_visto: quante });
    const r = await incontroApi(visto(), ENV, s.f);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true });
    assert.deepEqual(s.chiamate, [{ percorso: "/rest/v1/rpc/esito_controllo_foto_visto", corpo: { p_persona: ID } }]);
  }
});

test("esito_foto_visto: un'altra persona nel corpo non conta", async () => {
  const s = supabaseFinto({ esito_controllo_foto_visto: 1 });
  await incontroApi(visto({ azione: "esito_foto_visto", persona: "99999999-2222-4333-8444-555555555555" }), ENV, s.f);
  assert.deepEqual(s.chiamate[0].corpo, { p_persona: ID });
});

test("esito_foto_visto: database giù → 503 «riprova»", async () => {
  const r = await incontroApi(visto(), ENV, supabaseFinto({ esito_controllo_foto_visto: new Response("{}", { status: 500 }) }).f);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false, motivo: "riprova" });
});

test("esito_foto: spento finché ACCESSO_APP non vale «si»", async () => {
  const s = supabaseFinto({ esito_controllo_foto: "verificata", esito_controllo_foto_visto: 1 });
  assert.equal((await incontroApi(leggi(), { ...ENV, ACCESSO_APP: "no" }, s.f)).status, 404);
  assert.equal((await incontroApi(visto(), { ...ENV, ACCESSO_APP: "no" }, s.f)).status, 404);
  assert.deepEqual(s.chiamate, []);
});
