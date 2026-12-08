// #3 spec v1.5 DEFINITIVA (D146 A) punto 1: al passo «Data di nascita» si entra solo con 18–60 anni compiuti.
// Oltre 60: messaggio, «Esci», nessuna data salvata. Sotto 18: invariato. Date inventate, giorno fisso.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { esitoNascita, TESTI_OLTRE } from "../landing/app/moduli/eta_iscrizione.js";

const leggi = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const OGGI = new Date(2026, 11, 8, 22, 0); // 8 dicembre 2026, ora di Roma

test("61 anni compiuti → oltre (nessun profilo)", () => {
  assert.equal(esitoNascita("1965-12-08", OGGI), "oltre");
  assert.equal(esitoNascita("1950-03-01", OGGI), "oltre");
});

test("60 anni e 364 giorni → entra", () => {
  assert.equal(esitoNascita("1965-12-09", OGGI), "ok");
});

test("18 anni compiuti oggi → entra; 17 anni e 364 giorni → minorenne (come oggi)", () => {
  assert.equal(esitoNascita("2008-12-08", OGGI), "ok");
  assert.equal(esitoNascita("2008-12-09", OGGI), "minorenne");
});

test("data vuota o impossibile → non valida", () => {
  assert.equal(esitoNascita("", OGGI), "non_valida");
  assert.equal(esitoNascita("1990-02-30", OGGI), "non_valida");
  assert.equal(esitoNascita("1900-01-01", OGGI), "non_valida");
});

test("testi della spec: messaggio e pulsante «Esci»", () => {
  assert.equal(TESTI_OLTRE.titolo, "Per ora Presente è per chi ha tra 18 e 60 anni. Ci dispiace.");
  assert.equal(TESTI_OLTRE.esci, "Esci");
});

test("flusso: oltre 60 mostra il messaggio con role=alert e non salva la data", () => {
  const flusso = leggi("../landing/app/moduli/flusso.js");
  const blocco = flusso.slice(flusso.indexOf("  eta() {"), flusso.indexOf("  regole() {"));
  assert.match(blocco, /esitoNascita\(stato\.dataNascita\)/);
  assert.match(blocco, /stato\.oltreEta/);
  assert.match(blocco, /TESTI_OLTRE\.titolo/);
  assert.match(blocco, /role: "alert"/);
  // il salvataggio della data arriva solo dopo il controllo «oltre»
  assert.ok(blocco.indexOf('esito === "oltre"') < blocco.indexOf("salvaProfilo({ data_nascita"));
});

test("service worker: il modulo nuovo è in cache e la versione è salita", () => {
  const sw = leggi("../landing/app/sw.js");
  assert.ok(sw.includes('"/app/moduli/eta_iscrizione.js"'));
  assert.ok(!sw.includes('"presente-app-100"'));
});
