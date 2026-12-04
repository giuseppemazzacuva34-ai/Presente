// #6 v1.5 «Foto non sue» (CPO, 4/12), passo 1 della linea «sviluppatore-b»: il telefono chiede il proprio stato
//   GET /app/api/incontro?controllo_foto=1 → controllo_foto della persona del token
//   { ok: true, controllo: { attivo: false } } | { ok: true, controllo: { attivo: true, scaduto } }
// Mai la data di scadenza (direbbe quando è arrivato il secondo «No»), mai chi né quale incontro. Supabase finto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { incontroApi, PERCORSO_INCONTRO } from "../worker/incontro_api.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ID = "11111111-2222-4333-8444-555555555555";
const TOKEN = "eyJhbGciOi.utente-di-prova.firma12345";
const ENV = { ACCESSO_APP: "si", SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta" };

function supabaseFinto(risposta) {
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    const u = new URL(url);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: ID });
    chiamate.push({ percorso: u.pathname, corpo: opzioni.body ? JSON.parse(opzioni.body) : null });
    if (u.pathname === "/rest/v1/rpc/controllo_foto") return risposta instanceof Response ? risposta : Response.json(risposta);
    return new Response("{}", { status: 404 });
  };
  return { f, chiamate };
}
const leggi = () => new Request("https://presenteincontri.app" + PERCORSO_INCONTRO + "?controllo_foto=1",
  { headers: { authorization: `Bearer ${TOKEN}` } });

test("controllo_foto: nessun controllo → { attivo: false }, chiede solo per la persona del token", async () => {
  const s = supabaseFinto({ attivo: false });
  const r = await incontroApi(leggi(), ENV, s.f);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, controllo: { attivo: false } });
  assert.deepEqual(s.chiamate, [{ percorso: "/rest/v1/rpc/controllo_foto", corpo: { p_persona: ID } }]);
});

test("controllo_foto: controllo aperto, tempo consigliato non passato → scaduto false, senza la data", async () => {
  const domani = new Date(Date.now() + 86400000).toISOString();
  const r = await incontroApi(leggi(), ENV, supabaseFinto({ attivo: true, scade_il: domani, rispondente: "x" }).f);
  const corpo = await r.json();
  assert.deepEqual(corpo, { ok: true, controllo: { attivo: true, scaduto: false } });
  assert.ok(!JSON.stringify(corpo).includes(domani.slice(0, 10)));
});

test("controllo_foto: dopo i 7 giorni → scaduto true (il blocco resta)", async () => {
  const ieri = new Date(Date.now() - 86400000).toISOString();
  const r = await incontroApi(leggi(), ENV, supabaseFinto({ attivo: true, scade_il: ieri }).f);
  assert.deepEqual(await r.json(), { ok: true, controllo: { attivo: true, scaduto: true } });
});

test("controllo_foto: risposta di forma sconosciuta o database giù → 503 «riprova», mai «attivo: false»", async () => {
  for (const x of [null, [], "attivo", { attivo: "si" }, { attivo: true }, { attivo: true, scade_il: "boh" },
    new Response("{}", { status: 500 })]) {
    const r = await incontroApi(leggi(), ENV, supabaseFinto(x).f);
    assert.equal(r.status, 503, JSON.stringify(x));
    assert.deepEqual(await r.json(), { ok: false, motivo: "riprova" });
  }
});

test("controllo_foto: spento finché ACCESSO_APP non vale «si»", async () => {
  const r = await incontroApi(leggi(), { ...ENV, ACCESSO_APP: "no" }, supabaseFinto({ attivo: false }).f);
  assert.equal(r.status, 404);
});
