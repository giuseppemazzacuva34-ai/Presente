// Guasto trovato dalla «Prova percorso» il 30/11: in produzione /app/api/accesso rispondeva sempre «generico».
// Su Cloudflare Workers fetch chiamato come metodo di un oggetto (s.f(...)) lancia «Illegal invocation»: nessuna
// richiesta partiva verso Supabase, né per i tester in elenco né per i link d'invito. Qui un fetch finto che si comporta
// come quello dei Workers: fallisce se viene chiamato con un «this» diverso da undefined o globalThis.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessoTester, PERCORSO_ACCESSO_TESTER } from "../worker/accesso_tester.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ENV = {
  ACCESSO_APP: "tester", EMAIL_TESTER: "giuseppe@example.com",
  SUPABASE_URL: BASE, SUPABASE_ANON_KEY: "sb_publishable_finta", SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta",
};

function fetchComeWorkers(risposte) {
  const chiamate = [];
  const f = function (url, opzioni = {}) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    chiamate.push(new URL(url).pathname);
    const r = risposte[new URL(url).pathname] || [200, {}];
    return Promise.resolve(new Response(JSON.stringify(r[1]), { status: r[0] }));
  };
  return { f, chiamate };
}
const richiesta = (corpo) => new Request("https://presenteincontri.app" + PERCORSO_ACCESSO_TESTER, {
  method: "POST", headers: { "content-type": "application/json", origin: "https://presenteincontri.app" }, body: JSON.stringify(corpo),
});

test("fuori elenco, senza invito: la domanda arriva al database e la risposta è «non_aperto»", async () => {
  const s = fetchComeWorkers({ "/rest/v1/rpc/email_invitata": [200, false] });
  const r = await accessoTester(richiesta({ email: "prova@example.com" }), ENV, s.f);
  assert.deepEqual(await r.json(), { ok: false, motivo: "non_aperto" });
  assert.deepEqual(s.chiamate, ["/rest/v1/rpc/email_invitata"]);
});

test("codice che non esiste: «invito_assente» dopo aver chiesto al database", async () => {
  const s = fetchComeWorkers({ "/rest/v1/rpc/email_invitata": [200, false], "/rest/v1/rpc/stato_invito_tester": [200, "assente"] });
  const r = await accessoTester(richiesta({ email: "prova@example.com", invito: "ZZZZZ22222" }), ENV, s.f);
  assert.deepEqual(await r.json(), { ok: false, motivo: "invito_assente" });
});

test("tester in elenco: account e email con link e codice partono davvero", async () => {
  const s = fetchComeWorkers({ "/auth/v1/admin/users": [422, {}], "/auth/v1/otp": [200, {}] });
  const r = await accessoTester(richiesta({ email: "giuseppe@example.com" }), ENV, s.f);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(s.chiamate, ["/auth/v1/admin/users", "/auth/v1/otp", "/rest/v1/rpc/azzera_codici_sbagliati"]);
});
