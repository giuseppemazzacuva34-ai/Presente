// Lavoro del lunedì (issue #3): dalla lettura del database alla scrittura delle stanze. Database finto, dati inventati.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eseguiLunedi, primaDellApertura, recuperoDelLunedi } from "../scripts/lavoro_lunedi.mjs";
import { oraDiRoma } from "../api/stanze.js";
import { DOMANDE } from "../api/questionario.js";

const LUNEDI = oraDiRoma(2026, 11, 9, 9);
// D151 A: le stanze si compongono lunedì alle 00:30 di Roma; l'apertura resta alle 9:00.
const ALLE_0_35 = oraDiRoma(2026, 11, 9, 0, 35);

function questionario(i) {
  const risposte = {};
  for (const d of DOMANDE) risposte[d.n] = d.tipo === "multipla" ? [...Array(d.min).keys()] : d.tipo === "scala" ? d.min + (i % 2) : i % d.opzioni.length;
  const importanza = Object.fromEntries(["valori", "ritmi", "soldi", "famiglia", "conflitti", "tempo_libero"].map((t) => [t, 2]));
  return [{ versione: "v1", in_vigore_dal: "2026-11-02T08:00:00Z", risposte, importanza }];
}
// 16 persone inventate (8 donne che cercano uomini, 8 uomini che cercano donne), tutte con conferma: una Stanza Italia.
function databaseFinto({ righe = 16, giaFatta = false } = {}) {
  const chiamate = [];
  const persone = Array.from({ length: righe }, (_, i) => {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const donna = i % 2 === 0;
    return {
      profilo: { id, passo: 11, nome: "Prova", data_nascita: "1990-05-05", citta: "Roma", provincia: "RM", paese: "IT",
        mi_presento_come: donna ? "donna" : "uomo" },
      filtri: { cerco: donna ? "uomini" : "donne", consenso_cerco_il: "2026-11-01T10:00:00Z", eta_min: 25, eta_max: 50, raggio: "italia" },
      questionario: questionario(i),
    };
  });
  const rpc = async (nome, argomenti) => {
    chiamate.push({ nome, argomenti });
    if (nome === "righe_settimana") return {
      righe: persone,
      iscrizioni: Object.fromEntries(persone.map((p) => [p.profilo.id, "2026-11-08T10:00:00Z"])),
      stanze_precedenti: { [persone[1].profilo.id]: 2 },
      storico: [],
    };
    if (nome === "pulisci_stanze_chiuse") return { carte_viste: 4, richiameresti: 3 };
    if (nome === "conteggi_famiglie") return [{ codice: "roma", famiglia: "mista", totale: 16, donne: 8 }];
    if (nome === "scrivi_stanza_straordinaria") return giaFatta ? { gia_fatta: true, stanze: 0, membri: 0 }
      : { gia_fatta: false, stanze: argomenti.dati.stanze.length, membri: argomenti.dati.stanze.reduce((s, x) => s + x.membri.length, 0) };
    if (nome === "scrivi_settimana") return giaFatta ? { gia_fatta: true, stanze: 0, membri: 0 }
      : { gia_fatta: false, stanze: argomenti.dati.stanze.length, membri: argomenti.dati.stanze.reduce((s, x) => s + x.membri.length, 0) };
    throw new Error(`funzione inattesa ${nome}`);
  };
  return { rpc, chiamate, persone };
}

test("spento finché ACCESSO_APP non vale «si»: nessuna chiamata al database", async () => {
  const db = databaseFinto();
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: ALLE_0_35, accessoApp: "no", modo: "automatico" });
  assert.equal(esito.esito, "spento");
  assert.equal(db.chiamate.length, 0);
});

test("in automatico gira solo lunedì tra le 00:00 e le 8:59 di Roma, prima dell'apertura (D151 A, anche col cambio d'ora)", async () => {
  assert.equal(primaDellApertura(ALLE_0_35), true);
  assert.equal(primaDellApertura(oraDiRoma(2026, 11, 9, 1, 35)), true); // seconda partenza della notte: poi «gia_fatta»
  assert.equal(primaDellApertura(oraDiRoma(2026, 11, 9, 8, 59)), true); // ritardo di GitHub: compone comunque prima delle 9
  assert.equal(primaDellApertura(oraDiRoma(2026, 11, 9, 9, 0)), false); // la stanza è già aperta
  assert.equal(primaDellApertura(oraDiRoma(2026, 11, 9, 9, 5)), false);
  assert.equal(primaDellApertura(oraDiRoma(2026, 11, 8, 23, 35)), false); // domenica: le conferme valgono fino alle 23:59
  assert.equal(primaDellApertura(oraDiRoma(2027, 4, 5, 0, 35)), true); // lunedì d'estate (22:35 UTC di domenica)
  assert.equal(primaDellApertura(oraDiRoma(2027, 4, 4, 23, 35)), false); // domenica d'estate
  assert.equal(primaDellApertura(oraDiRoma(2026, 11, 10, 0, 35)), false); // martedì
  const db = databaseFinto();
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: oraDiRoma(2026, 11, 10, 0, 35), accessoApp: "si", modo: "automatico" });
  assert.equal(esito.esito, "fuori_orario");
  assert.equal(db.chiamate.length, 0);
});

// 14/12: GitHub ha fatto partire le esecuzioni programmate alle 11:09 e alle 11:57 di Roma, dopo l'apertura: con la sola
// finestra 0:00–8:59 le stanze della settimana non si sarebbero mai formate. Recupero: lunedì dalle 9:00 alle 23:59
// si scrivono comunque le stanze di QUESTA settimana (apertura delle 9:00 di oggi), mai quelle del lunedì dopo.
test("recupero: lunedì dopo le 9:00 (ritardo di GitHub) scrive comunque le stanze di questa settimana", async () => {
  assert.equal(recuperoDelLunedi(oraDiRoma(2026, 11, 9, 9, 0)), true);
  assert.equal(recuperoDelLunedi(oraDiRoma(2026, 11, 9, 11, 9)), true);
  assert.equal(recuperoDelLunedi(oraDiRoma(2026, 11, 9, 23, 59)), true);
  assert.equal(recuperoDelLunedi(oraDiRoma(2026, 11, 9, 8, 59)), false); // prima delle 9 vale la finestra normale
  assert.equal(recuperoDelLunedi(oraDiRoma(2026, 11, 10, 0, 5)), false); // martedì: troppo tardi
  assert.equal(recuperoDelLunedi(oraDiRoma(2026, 11, 8, 23, 35)), false); // domenica
  assert.equal(recuperoDelLunedi(oraDiRoma(2027, 4, 5, 11, 0)), true); // lunedì d'estate
  const db = databaseFinto();
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: oraDiRoma(2026, 11, 9, 11, 9), accessoApp: "si", modo: "automatico" });
  assert.equal(esito.esito, "scritto");
  assert.equal(esito.recupero, true);
  assert.equal(db.chiamate[0].argomenti.apre, LUNEDI.toISOString()); // le conferme di questo lunedì, non del prossimo
  const dati = db.chiamate.find((c) => c.nome === "scrivi_settimana").argomenti.dati;
  assert.equal(dati.apre_il, LUNEDI.toISOString());
});

test("recupero: se le stanze erano già scritte nella notte, «già fatta» e nient'altro", async () => {
  const db = databaseFinto({ giaFatta: true });
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: oraDiRoma(2026, 11, 9, 11, 57), accessoApp: "si", modo: "automatico" });
  assert.equal(esito.esito, "gia_fatta");
});

test("lunedì alle 00:35: legge le righe dell'apertura, conta le aree dal database e scrive le stanze", async () => {
  const db = databaseFinto();
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: ALLE_0_35, accessoApp: "si", modo: "automatico" });
  assert.deepEqual(db.chiamate.map((c) => c.nome), ["righe_settimana", "conteggi_famiglie", "pulisci_stanze_chiuse", "scrivi_settimana"]);
  assert.deepEqual(esito.pulizia, { carte_viste: 4, richiameresti: 3 }); // solo numeri: carte viste e «La richiameresti?» delle stanze chiuse
  assert.equal(db.chiamate[0].argomenti.apre, LUNEDI.toISOString());
  const dati = db.chiamate[3].argomenti.dati;
  assert.equal(dati.apre_il, LUNEDI.toISOString());
  assert.ok(dati.stanze.length >= 1);
  for (const s of dati.stanze) {
    assert.equal(s.tipo, "italia"); // Roma ha 16 profili: non è accesa
    assert.ok(s.membri.length >= 6 && s.membri.length <= 12);
    for (const m of s.membri) assert.deepEqual(Object.keys(m).sort(), ["gratis", "utente_id"]);
  }
  const tutti = dati.stanze.flatMap((s) => s.membri);
  const secondo = tutti.find((m) => m.utente_id === db.persone[1].profilo.id);
  if (secondo) assert.equal(secondo.gratis, false); // ha già fatto 2 stanze
  assert.equal(esito.esito, "scritto");
  assert.equal(esito.stanze, dati.stanze.length);
  assert.equal(esito.membri, tutti.length);
});

test("modo prova: calcola ma non scrive nulla", async () => {
  const db = databaseFinto();
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: new Date(LUNEDI.getTime() - 3 * 86400000), accessoApp: "si", modo: "prova" });
  assert.equal(esito.esito, "prova");
  assert.ok(!db.chiamate.some((c) => c.nome === "scrivi_settimana" || c.nome === "pulisci_stanze_chiuse"));
  assert.ok(esito.stanze >= 1);
});

test("seconda esecuzione nella stessa settimana: il database dice «già fatta» e il riassunto lo riporta", async () => {
  const db = databaseFinto({ giaFatta: true });
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: ALLE_0_35, accessoApp: "si", modo: "automatico" });
  assert.equal(esito.esito, "gia_fatta");
});

test("il riassunto ha solo numeri: nessun id, nome o data di nascita", async () => {
  const db = databaseFinto({ righe: 15 });
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: ALLE_0_35, accessoApp: "si", modo: "automatico" });
  const testo = JSON.stringify(esito);
  assert.ok(!/00000000-0000-4000/.test(testo), testo);
  assert.ok(!/Prova|1990-05-05/.test(testo), testo);
  for (const v of Object.values(esito.attesa)) assert.equal(typeof v, "number");
});

test("legge ACCESSO_APP da wrangler.jsonc (oggi «tester»: il lavoro resta spento, parte solo con «si»)", async () => {
  const { readFileSync } = await import("node:fs");
  const { accessoDaWrangler } = await import("../scripts/lavoro_lunedi.mjs");
  assert.equal(accessoDaWrangler('"vars": { "ACCESSO_APP": "si" }'), "si");
  assert.equal(accessoDaWrangler("{}"), "no");
  assert.equal(accessoDaWrangler('"vars": { "ACCESSO_APP": "tester" }'), "tester");
  assert.equal(accessoDaWrangler(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")), "tester");
});

// ── Stanza straordinaria del test interno (D158 A): solo a mano, dopo la decisione di Giuseppe. ──
const MERCOLEDI = oraDiRoma(2026, 11, 11, 9, 0); // settimana aperta lunedì 9/11, chiude domenica 15/11 alle 21
const LUNEDI_DOPO = oraDiRoma(2026, 11, 16, 9);

test("straordinaria: a settimana aperta legge le conferme del lunedì dopo e scrive la stanza di questa settimana", async () => {
  const db = databaseFinto();
  const esito = await eseguiLunedi({ rpc: db.rpc, adesso: MERCOLEDI, accessoApp: "tester", modo: "straordinaria" });
  assert.deepEqual(db.chiamate.map((c) => c.nome), ["righe_settimana", "conteggi_famiglie", "scrivi_stanza_straordinaria"]);
  assert.equal(db.chiamate[0].argomenti.apre, LUNEDI_DOPO.toISOString());
  const dati = db.chiamate[2].argomenti.dati;
  assert.equal(dati.apre_il, LUNEDI.toISOString());
  assert.equal(dati.chiude_il, oraDiRoma(2026, 11, 15, 21).toISOString());
  assert.ok(dati.stanze.length >= 1);
  assert.equal(esito.esito, "scritto");
  assert.equal(esito.membri, dati.stanze.reduce((s, x) => s + x.membri.length, 0));
});

test("straordinaria: mai fuori dalla settimana aperta né con meno di 3 giorni alla chiusura", async () => {
  for (const adesso of [ALLE_0_35, oraDiRoma(2026, 11, 15, 21, 0), oraDiRoma(2026, 11, 12, 21, 1)]) {
    const db = databaseFinto();
    const esito = await eseguiLunedi({ rpc: db.rpc, adesso, accessoApp: "tester", modo: "straordinaria" });
    assert.equal(esito.esito, "fuori_orario", adesso.toISOString());
    assert.equal(db.chiamate.length, 0);
  }
  const db = databaseFinto();
  assert.equal((await eseguiLunedi({ rpc: db.rpc, adesso: oraDiRoma(2026, 11, 12, 20, 59), accessoApp: "tester", modo: "straordinaria" })).esito, "scritto");
});

test("straordinaria: spenta con ACCESSO_APP «no»; in prova solo numeri; una seconda volta «già fatta»", async () => {
  const spento = databaseFinto();
  assert.equal((await eseguiLunedi({ rpc: spento.rpc, adesso: MERCOLEDI, accessoApp: "no", modo: "straordinaria" })).esito, "spento");
  assert.equal(spento.chiamate.length, 0);
  const prova = databaseFinto();
  const p = await eseguiLunedi({ rpc: prova.rpc, adesso: MERCOLEDI, accessoApp: "tester", modo: "straordinaria_prova" });
  assert.equal(p.esito, "prova");
  assert.ok(p.stanze >= 1);
  assert.ok(!prova.chiamate.some((c) => c.nome.startsWith("scrivi") || c.nome === "pulisci_stanze_chiuse"));
  const fatta = databaseFinto({ giaFatta: true });
  assert.equal((await eseguiLunedi({ rpc: fatta.rpc, adesso: MERCOLEDI, accessoApp: "tester", modo: "straordinaria" })).esito, "gia_fatta");
});

test("il modo viene solo da MODO, e la straordinaria solo se scritta per intero", async () => {
  const { modoDa } = await import("../scripts/lavoro_lunedi.mjs");
  assert.equal(modoDa("prova"), "prova");
  assert.equal(modoDa("straordinaria"), "straordinaria");
  assert.equal(modoDa("straordinaria_prova"), "straordinaria_prova");
  assert.equal(modoDa(""), "automatico");
  assert.equal(modoDa("Straordinaria"), "automatico");
});
