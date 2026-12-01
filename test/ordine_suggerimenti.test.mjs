// #380 spec v1 punto 2 + #3 «Suggerimenti»: dentro ogni gruppo della stanza viva le persone seguono l'ordine dei
// suggerimenti di oggi. ordineDelGiorno() mette prima chi suggerimenti() propone (affinità + sì reciproco), poi chi
// ne è escluso (3 chiamate, il mio «no») in un ordine stabile per il giorno. Il diario non entra mai.
import test from "node:test";
import assert from "node:assert/strict";
import { ordineDelGiorno, richiamereiDa } from "../api/stanze.js";

const giorno = "2026-12-08";

test("ordine: affinità più alta prima, tutti presenti una volta sola", () => {
  const altri = [
    { id: "a", affinita: 10 }, { id: "b", affinita: 80 }, { id: "c", affinita: 50 },
  ];
  assert.deepEqual(ordineDelGiorno(altri, giorno), ["b", "c", "a"]);
});

test("ordine: il sì reciproco fa salire, il no dell'altro non fa scendere sotto chi non ha risposto", () => {
  const altri = [
    { id: "a", affinita: 60 },
    { id: "b", affinita: 40, richiamerei: { mio: true, suo: true } },
    { id: "c", affinita: 61, richiamerei: { mio: true, suo: false } },
  ];
  assert.deepEqual(ordineDelGiorno(altri, giorno), ["b", "c", "a"]);
});

test("ordine: chi ho segnato con «no» e chi ha già 3 chiamate vanno in fondo, non spariscono", () => {
  const altri = [
    { id: "a", affinita: 90, richiamerei: { mio: false, suo: null } },
    { id: "b", affinita: 20 },
    { id: "c", affinita: 95, chiamate: 3 },
  ];
  const ordine = ordineDelGiorno(altri, giorno);
  assert.equal(ordine[0], "b");
  assert.deepEqual([...ordine].sort(), ["a", "b", "c"]);
});

test("ordine: stesso giorno stesso ordine, il diario non conta", () => {
  const altri = [{ id: "a", affinita: 50 }, { id: "b", affinita: 50 }, { id: "c", affinita: 50 }];
  const conDiario = altri.map((a) => ({ ...a, diario: "testo privato" }));
  assert.deepEqual(ordineDelGiorno(altri, giorno), ordineDelGiorno(altri, giorno));
  assert.deepEqual(ordineDelGiorno(conDiario, giorno), ordineDelGiorno(altri, giorno));
});

test("richiamereiDa: ultima risposta sì/no per verso, solo chiamate con «per», «salta» e vuote non contano", () => {
  const per = "io";
  const chiamate = [
    { chi: "io", con: "a", inizio: "2026-12-08T19:00:00Z" },
    { chi: "a", con: "io", inizio: "2026-12-08T20:00:00Z" },
    { chi: "b", con: "io", inizio: "2026-12-08T19:30:00Z" },
    { chi: "a", con: "b", inizio: "2026-12-08T21:00:00Z" },
  ];
  const risposte = [
    { utente_id: "io", chiamata_chi: "io", chiamata_inizio: "2026-12-08T19:00:00Z", risposta: "no", aggiornata_il: "2026-12-08T19:16:00Z" },
    { utente_id: "io", chiamata_chi: "a", chiamata_inizio: "2026-12-08T20:00:00Z", risposta: "si", aggiornata_il: "2026-12-08T20:16:00Z" },
    { utente_id: "a", chiamata_chi: "a", chiamata_inizio: "2026-12-08T20:00:00Z", risposta: "si", aggiornata_il: "2026-12-08T20:16:00Z" },
    { utente_id: "b", chiamata_chi: "b", chiamata_inizio: "2026-12-08T19:30:00Z", risposta: "salta", aggiornata_il: "2026-12-08T19:46:00Z" },
    { utente_id: "a", chiamata_chi: "a", chiamata_inizio: "2026-12-08T21:00:00Z", risposta: "no", aggiornata_il: "2026-12-08T21:16:00Z" },
  ];
  const r = richiamereiDa({ per, chiamate, risposte });
  assert.deepEqual(r.get("a"), { mio: true, suo: true });
  assert.equal(r.has("b"), false);
});
