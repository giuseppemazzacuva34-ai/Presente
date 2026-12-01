// Esito della prova email degli avvisi di sicurezza salvato in D1 (#7; richiesta del Coordinatore del 1/12:
// Brevo non ha mai ricevuto la richiesta e i log del Worker non restano). Solo minuto, esito e codice: mai indirizzi
// o testi. Linea «sviluppatore-b». Nessun dato reale: D1 e fetch finti.
import { test } from "node:test";
import assert from "node:assert/strict";
import { avvisoDiProva } from "../worker/avviso_prova.js";

const MINUTO = "2026-12-01T12:30Z";
const DENTRO = Date.parse("2026-12-01T12:30:00Z") + 1500;
const BASE = { AVVISO_PROVA: MINUTO, BREVO_API_KEY: "brevo-finta", EMAIL_SICUREZZA: "casella@example.org" };

function dbFinto() {
  const righe = [];
  const sql = [];
  return {
    righe, sql,
    prepare(q) {
      sql.push(q);
      return { bind: (...v) => ({ run: async () => { if (/^INSERT/i.test(q)) righe.push(v); return {}; } }), run: async () => ({}) };
    },
  };
}
const risposta = (stato, corpo = "{}") => async () => new Response(corpo, { status: stato });

test("spedito: salva minuto, «spedito» e il codice HTTP di Brevo", async () => {
  const DB = dbFinto();
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, DENTRO, risposta(201)), { esito: "spedito" });
  assert.deepEqual(DB.righe, [[MINUTO, "spedito", 201, ""]]);
});

test("Brevo rifiuta: salva il codice HTTP e il codice d'errore di Brevo, mai il messaggio", async () => {
  const DB = dbFinto();
  const corpo = JSON.stringify({ code: "unauthorized", message: "Key not found casella@example.org 1.2.3.4" });
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, DENTRO, risposta(401, corpo)), { esito: "errore" });
  assert.deepEqual(DB.righe, [[MINUTO, "errore", 401, "unauthorized"]]);
  assert.doesNotMatch(JSON.stringify(DB.righe), /@|Key not found|1\.2\.3\.4/);
});

test("codice d'errore strano di Brevo: tenute solo lettere, cifre e trattini bassi (max 40)", async () => {
  const DB = dbFinto();
  await avvisoDiProva({ ...BASE, DB }, DENTRO, risposta(400, JSON.stringify({ code: "a@b.c <x> " + "z".repeat(80) })));
  assert.equal(DB.righe[0][3], "abcx" + "z".repeat(36));
});

test("segreti mancanti e rete rotta: salvato l'esito, nessun dato", async () => {
  const DB = dbFinto();
  await avvisoDiProva({ ...BASE, BREVO_API_KEY: "", DB }, DENTRO, risposta(201));
  await avvisoDiProva({ ...BASE, DB }, DENTRO, async () => { throw new TypeError("rete"); });
  assert.deepEqual(DB.righe, [[MINUTO, "segreti_mancanti", 0, ""], [MINUTO, "errore", 0, "TypeError"]]);
});

test("fuori dal minuto: niente nel database", async () => {
  const DB = dbFinto();
  await avvisoDiProva({ ...BASE, DB }, DENTRO + 60000, risposta(201));
  assert.equal(DB.sql.length, 0);
});

test("database rotto o assente: la prova va avanti lo stesso", async () => {
  const rotto = { prepare() { throw new Error("d1 giù"); } };
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB: rotto }, DENTRO, risposta(201)), { esito: "spedito" });
  assert.deepEqual(await avvisoDiProva(BASE, DENTRO, risposta(201)), { esito: "spedito" });
});
