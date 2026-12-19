// Issue #2 v1.2: con ACCESSO_APP = «tester» (viaServer) il codice di 6 cifre passa dal Worker (/app/api/codice),
// che conta i codici sbagliati. Testo della spec: «Troppi tentativi. Ti mandiamo una nuova email.»
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creaAccesso, MESSAGGI } from "../landing/app/moduli/accesso.js";

const URL_FINTA = "https://abcdefghijklmnopqrst.supabase.co";

function workerFinto(risposta) {
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    chiamate.push({ url, corpo: opzioni.body ? JSON.parse(opzioni.body) : null });
    return new Response(JSON.stringify(risposta[1]), { status: risposta[0] });
  };
  return { f, chiamate };
}

test("testo della spec per il blocco", () => {
  assert.equal(MESSAGGI.bloccato, "Troppi tentativi. Ti mandiamo una nuova email.");
});

test("viaServer: il codice va al Worker, non direttamente a Supabase, e la sessione si salva", async () => {
  const w = workerFinto([200, { ok: true, sessione: { access_token: "a".repeat(40), refresh_token: "r".repeat(20), expires_in: 3600, user: { id: "u1" } } }]);
  const a = creaAccesso({ supabaseUrl: URL_FINTA, supabaseAnonKey: "anon", fetch: w.f, viaServer: true });
  const r = await a.verificaCodice(" A@Example.com ", "123 456");
  assert.equal(r.ok, true);
  assert.equal(r.sessione.utenteId, "u1");
  assert.equal(w.chiamate.length, 1);
  assert.equal(w.chiamate[0].url, "/app/api/codice");
  assert.deepEqual(w.chiamate[0].corpo, { email: "a@example.com", codice: "123456" });
});

test("viaServer: «bloccato» dal Worker arriva all'app così com'è; ogni altro errore diventa «codice»", async () => {
  const bloccato = creaAccesso({ supabaseUrl: URL_FINTA, supabaseAnonKey: "anon", fetch: workerFinto([429, { ok: false, motivo: "bloccato" }]).f, viaServer: true });
  assert.deepEqual(await bloccato.verificaCodice("a@example.com", "123456"), { ok: false, motivo: "bloccato" });
  const sbagliato = creaAccesso({ supabaseUrl: URL_FINTA, supabaseAnonKey: "anon", fetch: workerFinto([200, { ok: false, motivo: "codice" }]).f, viaServer: true });
  assert.deepEqual(await sbagliato.verificaCodice("a@example.com", "123456"), { ok: false, motivo: "codice" });
  const strano = creaAccesso({ supabaseUrl: URL_FINTA, supabaseAnonKey: "anon", fetch: workerFinto([200, { ok: false, motivo: "<b>x</b>" }]).f, viaServer: true });
  assert.deepEqual(await strano.verificaCodice("a@example.com", "123456"), { ok: false, motivo: "codice" });
});

test("la schermata del codice, se bloccato, manda subito una nuova email", () => {
  const flusso = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
  assert.match(flusso, /motivo === "bloccato"[\s\S]{0,200}mandaLink\(/);
});
