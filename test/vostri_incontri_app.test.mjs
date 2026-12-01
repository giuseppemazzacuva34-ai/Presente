// «I vostri incontri» nella home (issue #6, spec v1 del CPO del 3/11, punto 1 «Vi incontrate»), passo 3m della linea
// «sviluppatore-b». Il modulo legge GET /app/api/incontro?elenco=1 (passo 3l) col token e trasforma
// { porta, nome, stato, scadenza, orario, esito } in righe brevi per la home, con il pulsante che apre «Il vostro
// incontro». Niente email, numeri o luoghi; solo in memoria. Rete finta: nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { TESTI_VOSTRI_INCONTRI as T, righeVostriIncontri, creaVostriIncontri, vistaVostriIncontri } from "../landing/app/moduli/vostri_incontri.js";

const P1 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const P2 = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const P3 = "cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const P4 = "dddddddd-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const ADESSO = new Date("2026-11-25T10:00:00Z");

test("una riga per stato, con il nome o «l'altra persona»", () => {
  const r = righeVostriIncontri([
    { porta: P1, nome: "Bruno", stato: "da_fissare", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: null },
    { porta: P2, nome: null, stato: "proposto", scadenza: "2026-12-02T20:00:00Z", orario: "2026-11-28T19:00:00Z", esito: null },
    { porta: P3, nome: "Carla", stato: "confermato", scadenza: "2026-12-02T20:00:00Z", orario: "2026-11-28T19:30:00Z", esito: null },
  ], ADESSO);
  assert.deepEqual(r, [
    { porta: P3, nome: "Carla", titolo: "Con Carla", testo: "Ci vediamo sabato 28 novembre alle 20:30", apri: T.apri },
    { porta: P2, nome: null, titolo: "Con l'altra persona", testo: T.proposto, apri: T.apri },
    { porta: P1, nome: "Bruno", titolo: "Con Bruno", testo: "Da fissare entro mercoledì 2 dicembre", apri: T.apri },
  ]);
});

test("incontri chiusi: solo quello avvenuto (per la valutazione), dopo quelli in corso", () => {
  const r = righeVostriIncontri([
    { porta: P1, nome: "Bruno", stato: "concluso", scadenza: "2026-12-02T20:00:00Z", orario: "2026-11-20T19:00:00Z", esito: "avvenuto" },
    { porta: P2, nome: "Dario", stato: "concluso", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: "scaduto" },
    { porta: P3, nome: "Ettore", stato: "concluso", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: "annullato" },
    { porta: P4, nome: "Carla", stato: "da_fissare", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: null },
  ], ADESSO);
  assert.deepEqual(r.map((x) => [x.porta, x.testo]), [[P4, "Da fissare entro mercoledì 2 dicembre"], [P1, T.avvenuto]]);
});

test("dati strani → nessuna riga, mai un errore", () => {
  for (const x of [null, undefined, "x", {}, [null, 3, { porta: "x" }, { porta: P1, stato: "inventato" }]]) {
    assert.deepEqual(righeVostriIncontri(x, ADESSO), []);
  }
  // Data illeggibile: la riga resta, senza la data.
  const r = righeVostriIncontri([{ porta: P1, nome: "Bruno", stato: "confermato", scadenza: "boh", orario: "boh", esito: null }], ADESSO);
  assert.equal(r[0].testo, T.confermatoSenzaOra);
});

test("leggi: GET col token, solo l'elenco; 401 → accesso, guasto → lettura, rete giù → rete", async () => {
  const viste = [];
  const ok = creaVostriIncontri({ token: () => "tok", fetch: async (u, o) => { viste.push([u, o.method, o.headers.authorization]);
    return Response.json({ ok: true, incontri: [{ porta: P1, nome: "Bruno", stato: "da_fissare", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: null }] }); } });
  const r = await ok.leggi(ADESSO);
  assert.deepEqual(viste, [["/app/api/incontro?elenco=1", "GET", "Bearer tok"]]);
  assert.equal(r.ok, true);
  assert.equal(r.righe.length, 1);
  assert.deepEqual(await creaVostriIncontri({ token: () => null, fetch: async () => { throw new Error("no"); } }).leggi(), { ok: false, motivo: "accesso" });
  assert.deepEqual(await creaVostriIncontri({ token: () => "t", fetch: async () => new Response("", { status: 401 }) }).leggi(), { ok: false, motivo: "accesso" });
  assert.deepEqual(await creaVostriIncontri({ token: () => "t", fetch: async () => new Response("", { status: 500 }) }).leggi(), { ok: false, motivo: "lettura" });
  assert.deepEqual(await creaVostriIncontri({ token: () => "t", fetch: async () => Response.json({ ok: false }) }).leggi(), { ok: false, motivo: "lettura" });
  assert.deepEqual(await creaVostriIncontri({ token: () => "t", fetch: async () => { throw new Error("giù"); } }).leggi(), { ok: false, motivo: "rete" });
});

// h finto: oggetti semplici, così si controlla la vista senza browser.
const h = (tag, attr = {}, ...figli) => ({ tag, attr, figli: figli.flat().filter((x) => x !== null && x !== undefined && x !== false) });
const testi = (n) => (typeof n === "string" ? [n] : n && n.figli ? n.figli.flatMap(testi) : []);
const bottoni = (n) => (n && n.figli ? (n.tag === "button" ? [n] : []).concat(n.figli.flatMap(bottoni)) : []);

test("vista: nessuna riga → niente; con righe → titolo e un pulsante «Apri» per incontro", () => {
  assert.equal(vistaVostriIncontri(h, [], { apri: () => {} }), null);
  const aperti = [];
  const righe = righeVostriIncontri([{ porta: P1, nome: "Bruno", stato: "da_fissare", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: null }], ADESSO);
  const v = vistaVostriIncontri(h, righe, { apri: (porta, opz) => aperti.push([porta, opz]) });
  assert.equal(v.attr.role, "region");
  assert.equal(v.attr["aria-label"], T.titolo);
  assert.ok(testi(v).includes(T.titolo));
  assert.ok(testi(v).includes("Con Bruno"));
  const b = bottoni(v);
  assert.equal(b.length, 1);
  assert.equal(b[0].attr.type, "button");
  b[0].attr.onclick();
  assert.deepEqual(aperti, [[P1, { nome: "Bruno" }]]);
});

// D157 A (Giuseppe, 30/11): aprendo l'app il giorno prima (dalle 18) o nelle 2 ore prima, una riga in alto nel riquadro
// «Domani alle <ora> incontri <nome> · <locale>». Il calcolo è promemoria_incontro.js; il luogo arriva solo se confermato.
const CONF = { porta: P3, nome: "Marta", stato: "confermato", scadenza: "2026-12-05T20:00:00Z", orario: "2026-12-03T19:30:00Z", esito: null, luogo: "Caffè Prova" };

test("D157 A: leggi tiene da parte nome, orario e luogo dei soli incontri confermati", async () => {
  const v = creaVostriIncontri({ token: () => "t", fetch: async () => Response.json({ ok: true, incontri: [CONF,
    { porta: P1, nome: "Bruno", stato: "da_fissare", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: null, luogo: null }] }) });
  const r = await v.leggi();
  assert.deepEqual(r.promemoria, [{ nome: "Marta", orario: "2026-12-03T19:30:00Z", luogo: "Caffè Prova" }]);
});

test("D157 A: la riga del promemoria in cima al riquadro, solo quando tocca", () => {
  const righe = righeVostriIncontri([CONF]);
  const promemoria = [{ nome: "Marta", orario: CONF.orario, luogo: "Caffè Prova" }];
  const giornoPrima = vistaVostriIncontri(h, righe, { apri: () => {}, promemoria, adesso: new Date("2026-12-02T17:30:00Z") });
  assert.equal(giornoPrima.figli[0].attr.role, "status");
  assert.deepEqual(testi(giornoPrima.figli[0]), ["Domani alle 20:30 incontri Marta · Caffè Prova"]);
  const presto = vistaVostriIncontri(h, righe, { apri: () => {}, promemoria, adesso: new Date("2026-12-02T10:00:00Z") });
  assert.ok(!testi(presto).some((t) => t.startsWith("Domani")));
  assert.equal(presto.figli[0].tag, "h2");
});

test("D157 A: collegato nella home (flusso.js passa i promemoria letti) e il modulo del calcolo è nella cache dell'app", async () => {
  const { readFileSync } = await import("node:fs");
  const flusso = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
  assert.match(flusso, /vostri\.promemoria = r\.promemoria/);
  assert.match(flusso, /promemoria: vostri\.promemoria/);
  const sw = readFileSync(new URL("../landing/app/sw.js", import.meta.url), "utf8");
  assert.match(sw, /\/app\/moduli\/promemoria_incontro\.js/);
});

// D159 (proposta A del CTO, 1/12: nella beta avvisi ad app aperta): in cima al riquadro «<nome> ti ha avvisato: è già lì
// e ti aspetta.» e «<nome> arriva con <n> minuti di ritardo.», solo per gli incontri confermati e aperti.
test("D159: leggi tiene da parte gli avvisi dell'altra persona (già lì, ritardo) dei soli incontri confermati e aperti", async () => {
  const v = creaVostriIncontri({ token: () => "t", fetch: async () => Response.json({ ok: true, incontri: [
    { ...CONF, avvisato_altro: true, ritardo_altro: 15 },
    { porta: P1, nome: "Bruno", stato: "da_fissare", scadenza: "2026-12-02T20:00:00Z", orario: null, esito: null, avvisato_altro: true, ritardo_altro: 30 },
    { ...CONF, porta: P2, nome: "Carlo", avvisato_altro: false, ritardo_altro: 0 }] }) });
  const r = await v.leggi();
  assert.deepEqual(r.avvisi, ["Marta ti ha avvisato: è già lì e ti aspetta.", "Marta arriva con 15 minuti di ritardo."]);
});

test("D159: gli avvisi in cima al riquadro, prima del promemoria; testi uguali a quelli della schermata dell'incontro", async () => {
  const { TESTI_AVVISO } = await import("../landing/app/moduli/avvisa_qui.js");
  const { TESTI_INCONTRO } = await import("../landing/app/moduli/incontro.js");
  assert.equal(TESTI_AVVISO.arrivato, "<nome> ti ha avvisato: è già lì e ti aspetta.");
  assert.equal(TESTI_INCONTRO.ritardoAltro, "<nome> arriva con <n> minuti di ritardo.");
  const righe = righeVostriIncontri([CONF]);
  const v = vistaVostriIncontri(h, righe, { apri: () => {}, avvisi: ["Marta arriva con 15 minuti di ritardo."],
    promemoria: [{ nome: "Marta", orario: CONF.orario, luogo: "Caffè Prova" }], adesso: new Date("2026-12-03T18:30:00Z") });
  assert.equal(v.figli[0].attr.role, "status");
  assert.deepEqual(testi(v.figli[0]), ["Marta arriva con 15 minuti di ritardo."]);
  assert.deepEqual(testi(v.figli[1]), ["Oggi alle 20:30 incontri Marta · Caffè Prova"]);
  const senza = vistaVostriIncontri(h, righe, { apri: () => {}, adesso: new Date("2026-12-01T10:00:00Z") });
  assert.equal(senza.figli[0].tag, "h2");
});

test("D159: collegato nella home (flusso.js passa gli avvisi letti)", async () => {
  const { readFileSync } = await import("node:fs");
  const flusso = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
  assert.match(flusso, /vostri\.avvisi = r\.avvisi/);
  assert.match(flusso, /avvisi: vostri\.avvisi/);
});

// D159: con l'app aperta, nelle ore dell'incontro l'elenco si rilegge ogni minuto, così «è già lì» e «in ritardo»
// arrivano senza chiudere e riaprire. Da 2 ore prima a 90 minuti dopo l'ora (fine del check-in col ritardo più lungo).
test("D159: rilettura solo vicino all'ora di un incontro confermato", async () => {
  const { serveRilettura, RILEGGI_OGNI_MS } = await import("../landing/app/moduli/vostri_incontri.js");
  assert.equal(RILEGGI_OGNI_MS, 60000);
  const dati = [{ nome: "Marta", orario: "2026-12-03T19:30:00Z", luogo: "Caffè Prova" }];
  assert.equal(serveRilettura(dati, new Date("2026-12-03T17:00:00Z")), false);
  assert.equal(serveRilettura(dati, new Date("2026-12-03T17:31:00Z")), true);
  assert.equal(serveRilettura(dati, new Date("2026-12-03T20:59:00Z")), true);
  assert.equal(serveRilettura(dati, new Date("2026-12-03T21:01:00Z")), false);
  assert.equal(serveRilettura([], new Date("2026-12-03T19:30:00Z")), false);
  assert.equal(serveRilettura([{ orario: "ieri" }], new Date("2026-12-03T19:30:00Z")), false);
});

test("D159: la home rilegge l'elenco ogni minuto solo quando serve, con un solo timer", async () => {
  const { readFileSync } = await import("node:fs");
  const flusso = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
  assert.match(flusso, /serveRilettura\(vostri\.promemoria\)/);
  assert.match(flusso, /if \(!vostri\.timer/);
  assert.match(flusso, /RILEGGI_OGNI_MS/);
});
