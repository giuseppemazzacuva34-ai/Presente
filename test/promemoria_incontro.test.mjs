// Promemoria dell'incontro (issue #6, spec v1 del CPO del 3/11, passo 5: «Il giorno prima alle 18:00 e 2 ore prima»,
// testo «Domani alle <ora> incontri <nome> · <locale>»). Linea «sviluppatore-b».
// Solo il calcolo di quale promemoria tocca adesso e del suo testo: serve qualunque sia la scelta di D157
// (riga nell'app, elenco nel pannello o email). Orari in ora di Roma (anche col cambio d'ora).
import { test } from "node:test";
import assert from "node:assert/strict";
import { promemoriaDovuto, TESTI_PROMEMORIA } from "../landing/app/moduli/promemoria_incontro.js";

// Giovedì 3/12/2026 alle 20:30 di Roma (inverno: UTC+1).
const base = { orario: "2026-12-03T19:30:00Z", nome: "Marta", luogo: "Bar Centrale · Via Roma 1, Milano" };
const a = (iso) => new Date(iso);

test("prima delle 18:00 di Roma del giorno prima: nessun promemoria", () => {
  assert.equal(promemoriaDovuto(base, a("2026-12-02T16:59:00Z")), null);
});

test("dalle 18:00 di Roma del giorno prima: «Domani alle <ora> incontri <nome> · <locale>»", () => {
  const p = promemoriaDovuto(base, a("2026-12-02T17:00:00Z"));
  assert.deepEqual(p, { tipo: "giorno_prima", testo: "Domani alle 20:30 incontri Marta · Bar Centrale · Via Roma 1, Milano" });
});

test("il promemoria del giorno prima vale fino a mezzanotte di Roma, poi nessuno fino a 2 ore prima", () => {
  assert.equal(promemoriaDovuto(base, a("2026-12-02T22:59:00Z")).tipo, "giorno_prima");
  assert.equal(promemoriaDovuto(base, a("2026-12-02T23:00:00Z")), null);
  assert.equal(promemoriaDovuto(base, a("2026-12-03T17:29:00Z")), null);
});

test("da 2 ore prima fino all'ora: promemoria «due_ore» con ora, nome e luogo", () => {
  const p = promemoriaDovuto(base, a("2026-12-03T17:30:00Z"));
  assert.equal(p.tipo, "due_ore");
  assert.equal(p.testo, TESTI_PROMEMORIA.dueOre("20:30", "Marta", "Bar Centrale · Via Roma 1, Milano"));
  assert.equal(promemoriaDovuto(base, a("2026-12-03T19:29:00Z")).tipo, "due_ore");
  assert.equal(promemoriaDovuto(base, a("2026-12-03T19:30:00Z")), null);
});

test("ora legale: il 18:00 del giorno prima è in ora di Roma (UTC+2 in estate)", () => {
  const estate = { ...base, orario: "2027-06-10T18:00:00Z" }; // 20:00 a Roma
  assert.equal(promemoriaDovuto(estate, a("2027-06-09T15:59:00Z")), null);
  assert.equal(promemoriaDovuto(estate, a("2027-06-09T16:00:00Z")).testo, "Domani alle 20:00 incontri Marta · Bar Centrale · Via Roma 1, Milano");
});

test("incontro alle 10:00 confermato la sera prima tardi: il promemoria del giorno prima vale lo stesso", () => {
  const mattina = { ...base, orario: "2026-12-03T09:00:00Z" }; // 10:00 a Roma
  assert.equal(promemoriaDovuto(mattina, a("2026-12-02T21:45:00Z")).tipo, "giorno_prima");
  assert.equal(promemoriaDovuto(mattina, a("2026-12-03T06:59:00Z")), null);
  assert.equal(promemoriaDovuto(mattina, a("2026-12-03T07:00:00Z")).tipo, "due_ore");
});

test("dati mancanti o non validi: nessun promemoria (mai un testo con buchi)", () => {
  for (const d of [null, undefined, "x", {}, { ...base, orario: "boh" }, { ...base, orario: null },
    { ...base, nome: "" }, { ...base, nome: 3 }, { ...base, luogo: "  " }, { ...base, luogo: undefined }]) {
    assert.equal(promemoriaDovuto(d, a("2026-12-03T18:00:00Z")), null);
  }
});

test("nome e luogo senza spazi in più; nessun altro campo entra nel testo", () => {
  const p = promemoriaDovuto({ ...base, nome: "  Marta ", luogo: " Bar Centrale ", cognome: "Rossi", email: "x@y.it" }, a("2026-12-02T18:00:00Z"));
  assert.equal(p.testo, "Domani alle 20:30 incontri Marta · Bar Centrale");
  assert.ok(!p.testo.includes("Rossi") && !p.testo.includes("@"));
});

test("i testi sono congelati", () => {
  assert.ok(Object.isFrozen(TESTI_PROMEMORIA));
});
