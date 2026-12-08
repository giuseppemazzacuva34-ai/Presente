// Prova degli avvisi di sicurezza ogni giorno finché l'esito non è «spedito» (#7; richiesta del Coordinatore
// dell'8/12 dopo il controllo del CISO del 7/12: AVVISO_PROVA era ferma al 6/12 e nessuno l'aveva spostata).
// AVVISO_PROVA = "ogni giorno hh:mmZ" (ora UTC): una email al giorno in quel minuto; appena in D1 c'è un esito
// «spedito» la prova si ferma da sola. Nessun dato reale: D1 e fetch finti.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { avvisoDiProva } from "../worker/avviso_prova.js";

const OGNI_GIORNO = "ogni giorno 12:30Z";
const GIORNO1 = Date.parse("2026-12-09T12:30:00Z") + 1500;
const GIORNO2 = Date.parse("2026-12-10T12:30:00Z") + 900;
const BASE = { AVVISO_PROVA: OGNI_GIORNO, BREVO_API_KEY: "brevo-finta", EMAIL_SICUREZZA: "casella@example.org" };

// D1 finto che ricorda gli esiti e risponde alla domanda «c'è già uno spedito?».
function dbFinto(righeIniziali = []) {
  const righe = [...righeIniziali];
  return {
    righe,
    prepare(q) {
      const esegui = (v) => ({
        run: async () => { if (/^INSERT/i.test(q)) righe.push(v); return {}; },
        first: async () => (/SELECT/i.test(q) ? (righe.find((r) => r[1] === "spedito") ? { si: 1 } : null) : null),
      });
      return { bind: (...v) => esegui(v), ...esegui([]) };
    },
  };
}
function finto(stato = 201) {
  const viste = [];
  const f = async (url) => { viste.push(String(url)); return new Response("{}", { status: stato }); };
  return { f, viste };
}

test("ogni giorno alle 12:30Z parte la prova e l'esito porta la data del giorno", async () => {
  const DB = dbFinto();
  const { f, viste } = finto(401);
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, GIORNO1, f), { esito: "errore" });
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, GIORNO2, f), { esito: "errore" });
  assert.equal(viste.length, 2);
  assert.deepEqual(DB.righe.map((r) => r[0]), ["2026-12-09T12:30Z", "2026-12-10T12:30Z"]);
});

test("fuori dal minuto del giorno non parte niente", async () => {
  const DB = dbFinto();
  const { f, viste } = finto();
  for (const quando of [GIORNO1 + 60000, GIORNO1 - 120000, Date.parse("2026-12-09T13:30:00Z")]) {
    assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, quando, f), { esito: "spento" });
  }
  assert.equal(viste.length, 0);
  assert.equal(DB.righe.length, 0);
});

test("dopo il primo «spedito» la prova si ferma da sola", async () => {
  const DB = dbFinto();
  const { f, viste } = finto(201);
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, GIORNO1, f), { esito: "spedito" });
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, GIORNO2, f), { esito: "gia_spedito" });
  assert.equal(viste.length, 1);
  assert.equal(DB.righe.length, 1);
});

test("i giorni con segreti mancanti non fermano la prova: si riprova il giorno dopo", async () => {
  const DB = dbFinto([["2026-12-06T12:30Z", "segreti_mancanti", 0, ""]]);
  const { f, viste } = finto(201);
  assert.deepEqual(await avvisoDiProva({ ...BASE, BREVO_API_KEY: "", DB }, GIORNO1, f), { esito: "segreti_mancanti" });
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB }, GIORNO2, f), { esito: "spedito" });
  assert.equal(viste.length, 1);
});

test("database rotto: la prova va avanti lo stesso", async () => {
  const rotto = { prepare() { throw new Error("d1 giù"); } };
  const { f } = finto(201);
  assert.deepEqual(await avvisoDiProva({ ...BASE, DB: rotto }, GIORNO1, f), { esito: "spedito" });
});

test("orari non validi restano spenti", async () => {
  const { f, viste } = finto();
  for (const v of ["ogni giorno 25:30Z", "ogni giorno 12:60Z", "ogni giorno 12:30", "ogni giorno"]) {
    assert.deepEqual(await avvisoDiProva({ ...BASE, AVVISO_PROVA: v }, GIORNO1, f), { esito: "spento" });
  }
  assert.equal(viste.length, 0);
});

test("wrangler.jsonc: la prova gira ogni giorno alle 13:30 di Roma (12:30Z d'inverno)", () => {
  const wr = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.match(wr, /"AVVISO_PROVA": "ogni giorno 12:30Z"/);
});
