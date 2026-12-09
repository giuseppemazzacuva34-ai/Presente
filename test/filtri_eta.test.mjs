// #3 spec v1.5 DEFINITIVA (D146 A) punto 2: filtri «da / a» solo 18–60 e proposta iniziale = età ± 7.
// Dati inventati, nessuna rete.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { filtriEtaValidi, propostaFiltriEta, etaCompiuta } from "../landing/app/moduli/eta_iscrizione.js";
import { creaSalvataggio, statoDaSalvato } from "../landing/app/moduli/salvataggio.js";

const leggi = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const OGGI = new Date(2026, 11, 9);

test("filtri età: ammessi solo valori interi 18–60 con «da» non oltre «a»", () => {
  assert.equal(filtriEtaValidi(18, 60), true);
  assert.equal(filtriEtaValidi(30, 30), true);
  assert.equal(filtriEtaValidi(17, 40), false);
  assert.equal(filtriEtaValidi(25, 61), false);
  assert.equal(filtriEtaValidi(25, 99), false);
  assert.equal(filtriEtaValidi(40, 30), false);
  assert.equal(filtriEtaValidi(25.5, 40), false);
  assert.equal(filtriEtaValidi(null, 40), false);
});

test("età compiuta dalla data di nascita", () => {
  assert.equal(etaCompiuta("2007-12-09", OGGI), 19);
  assert.equal(etaCompiuta("2007-12-10", OGGI), 18);
  assert.equal(etaCompiuta("non-una-data", OGGI), null);
});

test("proposta iniziale: età ± 7 sempre dentro 18–60 (19 e 58 anni)", () => {
  assert.deepEqual(propostaFiltriEta(19), { etaMin: 18, etaMax: 26 });
  assert.deepEqual(propostaFiltriEta(58), { etaMin: 51, etaMax: 60 });
  assert.deepEqual(propostaFiltriEta(35), { etaMin: 28, etaMax: 42 });
  assert.deepEqual(propostaFiltriEta(63), { etaMin: 56, etaMax: 60 }); // già iscritto che ha superato i 60
  assert.equal(propostaFiltriEta(null), null);
});

test("salvataggio: filtri età fuori 18–60 non partono verso il database", async () => {
  const chiamate = [];
  const f = async (url, o = {}) => { chiamate.push({ url, o }); return new Response("null", { status: 201 }); };
  const a = creaSalvataggio({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", supabaseAnonKey: "anon",
    token: async () => "t", utenteId: () => "11111111-2222-4333-8444-555555555555", fetch: f });
  const r = await a.salvaFiltri({ eta_min: 25, eta_max: 99, raggio: "citta" });
  assert.equal(r.ok, false);
  assert.equal(chiamate.length, 0);
  assert.equal((await a.salvaFiltri({ eta_min: 25, eta_max: 60, raggio: "citta" })).ok, true);
  assert.equal(chiamate.length, 1);
});

test("rientro: filtri già salvati restano quelli scelti (nessuna nuova proposta)", () => {
  const s = { cerco: [], etaMin: 25, etaMax: 40, questionario: { risposte: {}, importanza: {} } };
  statoDaSalvato(s, { filtri: { eta_min: 30, eta_max: 45 } });
  assert.equal(s.etaScelta, true);
  assert.equal(s.etaMin, 30);
  const v = { cerco: [], etaMin: 25, etaMax: 40, questionario: { risposte: {}, importanza: {} } };
  statoDaSalvato(v, { filtri: { cerco: null } });
  assert.notEqual(v.etaScelta, true);
});

test("flusso «Chi cerchi»: limiti 18–60, proposta ± 7 se non ancora scelto, avviso con role=alert", () => {
  const flusso = leggi("../landing/app/moduli/flusso.js");
  const blocco = flusso.slice(flusso.indexOf("  cerchi() {"), flusso.indexOf("  voce() {"));
  assert.match(blocco, /filtriEtaValidi\(stato\.etaMin, stato\.etaMax\)/);
  assert.match(blocco, /propostaFiltriEta\(/);
  assert.match(blocco, /!stato\.etaScelta/);
  assert.match(blocco, /role: "alert"[^\n]*Età da 18 a 60/);
  assert.doesNotMatch(blocco, /99/);
});

test("database: migrazione porta i vecchi valori dentro 18–60 e cambia i vincoli", () => {
  const m = leggi("../supabase/migrations/20261209220000_filtri_eta_18_60.sql");
  assert.match(m, /update public\.filtri/);
  assert.match(m, /between 18 and 60/);
});
