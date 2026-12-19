// Issue #2 v1.2 (richiesta del CISO del 18/12): blocco dei codici sbagliati ANCHE lato server.
// POST /app/api/codice { email, codice }: il Worker inoltra la verifica a Supabase e conta i codici sbagliati per
// email (solo impronta SHA-256, mai l'email in chiaro). Al 5° sbagliato: «bloccato»; dal 6° il server rifiuta anche
// il codice giusto senza nemmeno chiederlo a Supabase, finché non parte una nuova email (o passa 1 ora).
// Supabase finto: nessuna rete, solo example.com.
import { test } from "node:test";
import assert from "node:assert/strict";
import { codiceAccesso, improntaEmail, PERCORSO_CODICE, LIMITE_CODICI } from "../worker/codice_accesso.js";
import { accessoTester } from "../worker/accesso_tester.js";
import { app } from "../worker/app.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ENV = {
  ACCESSO_APP: "tester", EMAIL_TESTER: "giuseppe@example.com",
  SUPABASE_URL: BASE, SUPABASE_ANON_KEY: "sb_publishable_finta", SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta",
};
const SESSIONE = { access_token: "a".repeat(40), refresh_token: "r".repeat(20), expires_in: 3600, user: { id: "11111111-2222-4333-8444-555555555555", email: "giuseppe@example.com" } };

// Database finto con il contatore vero: così si prova la sequenza 1..6.
function supabaseFinto({ verifica = [200, SESSIONE], db = true } = {}) {
  const contatori = new Map();
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    const percorso = new URL(url).pathname;
    const corpo = opzioni.body ? JSON.parse(opzioni.body) : null;
    chiamate.push({ percorso, corpo, headers: opzioni.headers || {} });
    const json = (stato, dati) => new Response(JSON.stringify(dati), { status: stato });
    if (percorso.startsWith("/rest/v1/rpc/") && !db) return json(500, {});
    if (percorso === "/rest/v1/rpc/codici_bloccati") return json(200, (contatori.get(corpo.p_impronta) || 0) >= 5);
    if (percorso === "/rest/v1/rpc/codice_sbagliato") {
      const n = (contatori.get(corpo.p_impronta) || 0) + 1;
      contatori.set(corpo.p_impronta, n);
      return json(200, n);
    }
    if (percorso === "/rest/v1/rpc/azzera_codici_sbagliati") { contatori.delete(corpo.p_impronta); return json(200, null); }
    if (percorso === "/auth/v1/verify") return json(verifica[0], verifica[1]);
    if (percorso === "/auth/v1/otp") return json(200, {});
    if (percorso === "/rest/v1/rpc/email_invitata") return json(200, false);
    if (percorso === "/auth/v1/admin/users") return json(422, {});
    return json(404, {});
  };
  return { f, chiamate, contatori };
}
const richiesta = (corpo, origine = "https://presenteincontri.app") => new Request("https://presenteincontri.app" + PERCORSO_CODICE, {
  method: "POST", headers: { "content-type": "application/json", ...(origine ? { origin: origine } : {}) }, body: JSON.stringify(corpo),
});
const SBAGLIATO = [403, { error_code: "otp_expired", msg: "Token has expired or is invalid" }];

test("il limite è 5 codici sbagliati di fila (spec #2 v1.2)", () => assert.equal(LIMITE_CODICI, 5));

test("impronta dell'email: SHA-256 esadecimale, uguale con maiuscole e spazi, mai l'email in chiaro", async () => {
  const a = await improntaEmail(" Giuseppe@Example.com ");
  const b = await improntaEmail("giuseppe@example.com");
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.equal(a, b);
  assert.ok(!a.includes("giuseppe"));
  // La stessa formula del database (blocco_codici_hook): sha256('presente-codici:' || email).
  const atteso = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("presente-codici:giuseppe@example.com"))).toString("hex");
  assert.equal(b, atteso);
});

test("codice giusto: la sessione arriva all'app e il contatore si azzera", async () => {
  const s = supabaseFinto();
  const r = await codiceAccesso(richiesta({ email: "Giuseppe@example.com", codice: "123 456" }), ENV, s.f);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.ok, true);
  assert.deepEqual(d.sessione, { access_token: SESSIONE.access_token, refresh_token: SESSIONE.refresh_token, expires_in: 3600, user: { id: SESSIONE.user.id } });
  const verifica = s.chiamate.find((c) => c.percorso === "/auth/v1/verify");
  assert.deepEqual(verifica.corpo, { type: "email", email: "giuseppe@example.com", token: "123456" });
  assert.equal(verifica.headers.apikey, ENV.SUPABASE_ANON_KEY, "la verifica usa la chiave pubblica, non quella del server");
  assert.ok(s.chiamate.some((c) => c.percorso === "/rest/v1/rpc/azzera_codici_sbagliati"));
  // A Supabase (database) va solo l'impronta.
  for (const c of s.chiamate.filter((c) => c.percorso.startsWith("/rest/v1/"))) assert.ok(!JSON.stringify(c.corpo).includes("@"));
});

test("al 5° codice sbagliato «bloccato»; al 6° il server rifiuta anche quello giusto senza chiederlo a Supabase", async () => {
  const s = supabaseFinto({ verifica: SBAGLIATO });
  for (let i = 1; i <= 4; i++) {
    const r = await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "000000" }), ENV, s.f);
    assert.deepEqual(await r.json(), { ok: false, motivo: "codice" }, `tentativo ${i}`);
  }
  const quinto = await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "000000" }), ENV, s.f);
  assert.deepEqual(await quinto.json(), { ok: false, motivo: "bloccato" });
  // Ora il codice sarebbe giusto, ma il server non lo inoltra più.
  const giusto = supabaseFinto();
  giusto.contatori.set(await improntaEmail("giuseppe@example.com"), 5);
  const sesto = await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "123456" }), ENV, giusto.f);
  assert.equal(sesto.status, 429);
  assert.deepEqual(await sesto.json(), { ok: false, motivo: "bloccato" });
  assert.ok(!giusto.chiamate.some((c) => c.percorso === "/auth/v1/verify"), "al 6° la verifica non parte");
});

test("una nuova email (POST /app/api/accesso) azzera il contatore: il codice nuovo funziona", async () => {
  const s = supabaseFinto();
  s.contatori.set(await improntaEmail("giuseppe@example.com"), 5);
  const email = await accessoTester(new Request("https://presenteincontri.app/app/api/accesso", {
    method: "POST", headers: { "content-type": "application/json", origin: "https://presenteincontri.app" }, body: JSON.stringify({ email: "giuseppe@example.com" }),
  }), ENV, s.f);
  assert.deepEqual(await email.json(), { ok: true });
  assert.equal(s.contatori.size, 0);
  const r = await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "123456" }), ENV, s.f);
  assert.equal((await r.json()).ok, true);
});

test("database irraggiungibile: nessuna verifica (si resta chiusi, mai aperti)", async () => {
  const s = supabaseFinto({ db: false });
  const r = await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "123456" }), ENV, s.f);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false, motivo: "generico" });
  assert.ok(!s.chiamate.some((c) => c.percorso === "/auth/v1/verify"));
});

test("formato sbagliato, altra origine, metodo GET, accesso spento: nessuna chiamata a Supabase", async () => {
  const s = supabaseFinto();
  assert.deepEqual(await (await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "12ab" }), ENV, s.f)).json(), { ok: false, motivo: "codice" });
  assert.deepEqual(await (await codiceAccesso(richiesta({ email: "non-email", codice: "123456" }), ENV, s.f)).json(), { ok: false, motivo: "email" });
  assert.equal((await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "123456" }, "https://altro.example.com"), ENV, s.f)).status, 403);
  assert.equal((await codiceAccesso(new Request("https://presenteincontri.app" + PERCORSO_CODICE), ENV, s.f)).status, 405);
  assert.equal((await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "123456" }), { ...ENV, ACCESSO_APP: "no" }, s.f)).status, 404);
  assert.equal(s.chiamate.length, 0);
});

test("Supabase dice «troppe» (429): nessun conteggio, l'app mostra «troppe»", async () => {
  const s = supabaseFinto({ verifica: [429, { error_code: "over_request_rate_limit" }] });
  const r = await codiceAccesso(richiesta({ email: "giuseppe@example.com", codice: "123456" }), ENV, s.f);
  assert.deepEqual(await r.json(), { ok: false, motivo: "troppe" });
  assert.equal(s.contatori.size, 0);
});

test("la rotta /app/api/codice passa dal Worker dell'app anche con «tester» (prima del login non c'è token)", async () => {
  const s = supabaseFinto();
  const r = await app(richiesta({ email: "giuseppe@example.com", codice: "123456" }), ENV, s.f);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).ok, true);
  assert.equal(r.headers.get("cache-control"), "no-store");
});
