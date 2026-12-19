// Codici d'invito del test interno, passo 2 (issue #8 v1.1, D154 B): chi apre il link personale entra con la sua email.
// POST /app/api/accesso { email, invito } con ACCESSO_APP = «tester». Supabase finto: nessuna rete, solo example.com.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessoTester, PERCORSO_ACCESSO_TESTER } from "../worker/accesso_tester.js";
import { improntaInvito } from "../worker/inviti_tester.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ENV = {
  ACCESSO_APP: "tester", EMAIL_TESTER: "giuseppe@example.com",
  SUPABASE_URL: BASE, SUPABASE_ANON_KEY: "sb_publishable_finta", SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta",
};
const CODICE = "ABCDEFGH23";
const NUOVO_ID = "33333333-4444-4555-8666-777777777777";

// Di base l'email non è di un tester già entrato con un invito.
function supabaseFinto(altre = {}) {
  const risposte = { "/rest/v1/rpc/email_invitata": [200, false], ...altre };
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    chiamate.push({ url, ...opzioni, percorso: new URL(url).pathname, corpo: opzioni.body ? JSON.parse(opzioni.body) : null });
    const r = risposte[new URL(url).pathname] || [200, {}];
    return new Response(JSON.stringify(r[1]), { status: r[0] });
  };
  return { f, chiamate };
}
const richiesta = (corpo) => new Request("https://presenteincontri.app" + PERCORSO_ACCESSO_TESTER, {
  method: "POST", headers: { "content-type": "application/json", origin: "https://presenteincontri.app" }, body: JSON.stringify(corpo),
});
const percorsi = (s) => s.chiamate.map((c) => c.percorso);

test("invito valido: riserva, account con il segno dell'invito (app_metadata), legame, email con link e codice", async () => {
  const s = supabaseFinto({
    "/rest/v1/rpc/stato_invito_tester": [200, "valido"],
    "/rest/v1/rpc/riserva_invito_tester": [200, true],
    "/auth/v1/admin/users": [200, { id: NUOVO_ID }],
    "/rest/v1/rpc/conferma_invito_tester": [200, true],
  });
  const r = await accessoTester(richiesta({ email: " Nuova@Example.com ", invito: "abcd-efgh-23" }), ENV, s.f);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(percorsi(s), ["/rest/v1/rpc/email_invitata", "/rest/v1/rpc/stato_invito_tester", "/rest/v1/rpc/riserva_invito_tester", "/auth/v1/admin/users",
    "/rest/v1/rpc/conferma_invito_tester", "/auth/v1/otp", "/rest/v1/rpc/azzera_codici_sbagliati"]);
  const impronta = await improntaInvito(CODICE);
  assert.deepEqual(s.chiamate[1].corpo, { p_impronta: impronta });
  assert.deepEqual(s.chiamate[2].corpo, { p_impronta: impronta });
  assert.deepEqual(s.chiamate[3].corpo, { email: "nuova@example.com", email_confirm: true, app_metadata: { tester_invito: true } });
  assert.deepEqual(s.chiamate[4].corpo, { p_impronta: impronta, p_utente: NUOVO_ID });
  assert.deepEqual(s.chiamate[5].corpo, { email: "nuova@example.com", create_user: false });
  // Il codice in chiaro non va mai a Supabase: solo l'impronta.
  assert.equal(JSON.stringify(s.chiamate).includes(CODICE), false);
});

for (const [stato, motivo] of [["usato", "invito_usato"], ["scaduto", "invito_scaduto"], ["assente", "invito_assente"]]) {
  test(`invito «${stato}»: motivo «${motivo}», nessun account e nessuna email`, async () => {
    const s = supabaseFinto({ "/rest/v1/rpc/stato_invito_tester": [200, stato] });
    const r = await accessoTester(richiesta({ email: "nuova@example.com", invito: CODICE }), ENV, s.f);
    assert.deepEqual(await r.json(), { ok: false, motivo });
    assert.deepEqual(percorsi(s), ["/rest/v1/rpc/email_invitata", "/rest/v1/rpc/stato_invito_tester"]);
  });
}

test("invito fuori formato: «invito_assente» senza cercare il codice nel database", async () => {
  for (const invito of ["ABC", "ABCDEFGH20", 12345]) {
    const s = supabaseFinto();
    assert.deepEqual(await (await accessoTester(richiesta({ email: "nuova@example.com", invito }), ENV, s.f)).json(), { ok: false, motivo: "invito_assente" });
    assert.deepEqual(percorsi(s), ["/rest/v1/rpc/email_invitata"]);
  }
});

test("due schede insieme: se la riserva non riesce il codice risulta già usato", async () => {
  const s = supabaseFinto({ "/rest/v1/rpc/stato_invito_tester": [200, "valido"], "/rest/v1/rpc/riserva_invito_tester": [200, false] });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "nuova@example.com", invito: CODICE }), ENV, s.f)).json(), { ok: false, motivo: "invito_usato" });
  assert.equal(percorsi(s).includes("/auth/v1/admin/users"), false);
});

test("email che ha già un account: il codice si rilascia e torna usabile («email_esistente»)", async () => {
  const s = supabaseFinto({
    "/rest/v1/rpc/stato_invito_tester": [200, "valido"], "/rest/v1/rpc/riserva_invito_tester": [200, true],
    "/auth/v1/admin/users": [422, { error_code: "email_exists" }], "/rest/v1/rpc/rilascia_invito_tester": [200, true],
  });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "nuova@example.com", invito: CODICE }), ENV, s.f)).json(), { ok: false, motivo: "email_esistente" });
  assert.equal(percorsi(s).at(-1), "/rest/v1/rpc/rilascia_invito_tester");
  assert.equal(percorsi(s).includes("/auth/v1/otp"), false);
});

test("account non creato per un guasto: il codice si rilascia, messaggio generico", async () => {
  const s = supabaseFinto({
    "/rest/v1/rpc/stato_invito_tester": [200, "valido"], "/rest/v1/rpc/riserva_invito_tester": [200, true],
    "/auth/v1/admin/users": [500, { msg: "dettaglio interno" }], "/rest/v1/rpc/rilascia_invito_tester": [200, true],
  });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "nuova@example.com", invito: CODICE }), ENV, s.f)).json(), { ok: false, motivo: "generico" });
  assert.equal(percorsi(s).at(-1), "/rest/v1/rpc/rilascia_invito_tester");
});

test("chi è già entrato con un invito rientra con la sola email (email_invitata), senza creare account", async () => {
  const s = supabaseFinto({ "/rest/v1/rpc/email_invitata": [200, true] });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "Nuova@example.com" }), ENV, s.f)).json(), { ok: true });
  assert.deepEqual(percorsi(s), ["/rest/v1/rpc/email_invitata", "/auth/v1/otp", "/rest/v1/rpc/azzera_codici_sbagliati"]);
  assert.deepEqual(s.chiamate[0].corpo, { p_email: "nuova@example.com" });
  assert.equal(s.chiamate[0].headers.apikey, "chiave-server-finta");
});

test("chi è già entrato con un invito e riapre il link: entra lo stesso, il codice non si consuma di nuovo", async () => {
  const s = supabaseFinto({ "/rest/v1/rpc/email_invitata": [200, true], "/rest/v1/rpc/stato_invito_tester": [200, "usato"] });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "nuova@example.com", invito: CODICE }), ENV, s.f)).json(), { ok: true });
  assert.deepEqual(percorsi(s), ["/rest/v1/rpc/email_invitata", "/auth/v1/otp", "/rest/v1/rpc/azzera_codici_sbagliati"]);
});

test("l'email di Giuseppe in EMAIL_TESTER entra come prima, anche con un invito nel link (il codice non si tocca)", async () => {
  const s = supabaseFinto({ "/auth/v1/admin/users": [422, {}] });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "giuseppe@example.com", invito: CODICE }), ENV, s.f)).json(), { ok: true });
  assert.deepEqual(percorsi(s), ["/auth/v1/admin/users", "/auth/v1/otp", "/rest/v1/rpc/azzera_codici_sbagliati"]);
});

test("database che non risponde mentre controlla il codice: messaggio generico, nessun account", async () => {
  const s = supabaseFinto({ "/rest/v1/rpc/stato_invito_tester": [500, {}] });
  assert.deepEqual(await (await accessoTester(richiesta({ email: "nuova@example.com", invito: CODICE }), ENV, s.f)).json(), { ok: false, motivo: "generico" });
  assert.deepEqual(percorsi(s), ["/rest/v1/rpc/email_invitata", "/rest/v1/rpc/stato_invito_tester"]);
});
