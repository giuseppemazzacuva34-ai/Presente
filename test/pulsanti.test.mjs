// Chiamate solo voce (issue #4, spec v1.3 § 2, passo 3c-5b-2a): il testo sul pulsante «Chiama» di ogni persona della
// stanza PRIMA del tocco. Il server calcola con le stesse regole di api/chiamate.js e dà al telefono solo
// { id, testo } per chi ha il pulsante spento con uno dei 6 testi; tutti gli altri restano «Chiama».
// Sospesi e blocchi non danno mai un testo: l'altra persona non deve scoprirlo (#7 spec v1.1).
// Tutto finto: nessuna rete, nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pulsantiStanza } from "../api/pulsanti.js";
import { datiPerPulsanti } from "../api/dati_chiamata.js";
import { datiSuggerimentiDb } from "../api/dati_suggerimenti.js";
import { chiamataApi, PERCORSO_CHIAMATA } from "../worker/chiamata_api.js";
import { oraDiRoma } from "../api/stanze.js";
import { TESTI_PULSANTE } from "../api/chiamate.js";
import { TEMI } from "../api/questionario.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const E = "55555555-5555-4555-8555-555555555555";
const S = "99999999-9999-4999-8999-999999999999";
const APRE = oraDiRoma(2026, 11, 9, 9);
const CHIUDE = oraDiRoma(2026, 11, 15, 21);
const ADESSO = oraDiRoma(2026, 11, 10, 20);

function finti({ dati = {}, linee = {}, stanza = { id: S, apre: APRE, chiude: CHIUDE } } = {}) {
  const chieste = [];
  return {
    chieste,
    stanzaDi: async () => stanza,
    datiPerPulsanti: async (q) => {
      chieste.push(q);
      return { ok: true, membri: [A, B, C, D, E], chiamate: [], blocchi: [], profili: new Map(), permessi: new Set(),
        sospesi: new Set(), ...dati };
    },
    centralino: (id) => { assert.equal(id, S); return { linea: async (per) => linee[per] || null }; },
  };
}

const tre = (x, y) => [1, 2, 3].map((g) => ({ chi: x, con: y, inizio: oraDiRoma(2026, 11, 9, 10 + g).toISOString(), durata: 120 }));

test("nessun impedimento: lista vuota, tutti restano «Chiama»", async () => {
  const d = finti();
  assert.deepEqual(await pulsantiStanza({ per: A, adesso: ADESSO }, d), { ok: true, pulsanti: [], chiamate: [] });
  assert.deepEqual(d.chieste[0].chi, A);
});

test("i testi della spec, uno per persona, mai per sé", async () => {
  const d = finti({
    linee: { [C]: { chiamata: "x" } },
    dati: {
      chiamate: tre(A, B),
      profili: new Map([[D, { fascia: { da: "21:00", a: "23:00" }, pausa: null, soloConPermesso: false }],
        [E, { fascia: null, pausa: null, soloConPermesso: true }]]),
    },
  });
  const r = await pulsantiStanza({ per: A, adesso: ADESSO }, d);
  assert.equal(r.ok, true);
  assert.deepEqual(r.pulsanti, [
    { id: B, testo: TESTI_PULSANTE.tre_con_lei },
    { id: C, testo: TESTI_PULSANTE.occupato },
    { id: D, testo: "Disponibile da 21:00" },
    { id: E, testo: TESTI_PULSANTE.serve_permesso },
  ]);
  assert.ok(!r.pulsanti.some((p) => p.id === A));
});

test("permesso dato: niente «Chiedi di parlare»", async () => {
  const d = finti({ dati: { profili: new Map([[E, { fascia: null, pausa: null, soloConPermesso: true }]]), permessi: new Set([E]) } });
  assert.deepEqual((await pulsantiStanza({ per: A, adesso: ADESSO }, d)).pulsanti, []);
});

test("5 chiamate mie oggi: il testo vale per tutti", async () => {
  const oggi = [0, 1, 2, 3, 4].map((i) => ({ chi: A, con: [B, C, D, E, B][i], inizio: oraDiRoma(2026, 11, 10, 10 + i).toISOString(), durata: 100 }));
  const r = await pulsantiStanza({ per: A, adesso: ADESSO }, finti({ dati: { chiamate: oggi } }));
  // B ha già 2 chiamate con A, ma «5 mie» viene prima di tutto tranne «3 volte».
  assert.deepEqual(r.pulsanti.map((p) => p.testo), Array(4).fill(TESTI_PULSANTE.cinque_oggi));
});

test("sospesi e bloccati: nessun testo (non si scopre), si vede «Chiama» e decide il tocco", async () => {
  const d = finti({ dati: { sospesi: new Set([B]), blocchi: [{ chi: C, bloccato: A }], chiamate: tre(A, B) } });
  assert.deepEqual((await pulsantiStanza({ per: A, adesso: ADESSO }, d)).pulsanti, []);
});

test("io sospeso o fuori dalla stanza: lista vuota", async () => {
  assert.deepEqual((await pulsantiStanza({ per: A, adesso: ADESSO }, finti({ dati: { sospesi: new Set([A]), chiamate: tre(A, B) } }))).pulsanti, []);
  assert.deepEqual(await pulsantiStanza({ per: A, adesso: ADESSO }, finti({ stanza: null })), { ok: true, pulsanti: [], chiamate: [] });
});

test("database che non risponde o id sbagliato", async () => {
  const d = finti();
  d.datiPerPulsanti = async () => ({ ok: false, motivo: "riprova" });
  assert.deepEqual(await pulsantiStanza({ per: A, adesso: ADESSO }, d), { ok: false, motivo: "riprova" });
  assert.deepEqual(await pulsantiStanza({ per: "x", adesso: ADESSO }, finti()), { ok: false, motivo: "dati" });
});

// --- Letture dal database --------------------------------------------------------------------------------------------
const ENV = { SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chiave-server" };
const STANZA = { id: S, apre: APRE, chiude: CHIUDE };

function finto(risposte) {
  const chieste = [];
  const f = async (url, init) => {
    const u = decodeURIComponent(url);
    chieste.push({ url: u, init });
    for (const [pezzo, r] of risposte) if (u.includes(pezzo)) return r instanceof Error ? Promise.reject(r) : new Response(JSON.stringify(r), { status: 200 });
    return new Response("[]", { status: 200 });
  };
  return { f, chieste };
}

test("datiPerPulsanti: membri, chiamate di tutti, blocchi miei, profili, permessi verso di me, sospesi", async () => {
  const { f, chieste } = finto([
    ["membri_stanza", [{ utente_id: A }, { utente_id: B }, { utente_id: "rotto" }]],
    ["/chiamate?", [{ chi: A, con: B, inizio: "2026-11-09T10:00:00+00:00", durata: 120, extra: 1 }]],
    ["blocchi", [{ chi: B, bloccato: A }]],
    ["profili", [{ id: B, fascia_da: "19:00", fascia_a: "24:00", pausa_il: "2026-11-10", solo_con_permesso: true }, { id: A, fascia_da: "x" }]],
    ["permessi_chiamata", [{ utente_id: B }]],
    ["rpc/sospesi_tra", [{ persona: B }]],
  ]);
  const r = await datiPerPulsanti(ENV, { stanza: STANZA, chi: A }, f);
  assert.equal(r.ok, true);
  assert.deepEqual(r.membri, [A, B]);
  assert.deepEqual(r.chiamate, [{ chi: A, con: B, inizio: "2026-11-09T10:00:00+00:00", durata: 120 }]);
  assert.deepEqual(r.blocchi, [{ chi: B, bloccato: A }]);
  assert.deepEqual(r.profili.get(B), { fascia: { da: "19:00", a: "24:00" }, pausa: "2026-11-10", soloConPermesso: true });
  assert.deepEqual(r.profili.get(A), { fascia: null, pausa: null, soloConPermesso: false });
  assert.deepEqual([...r.permessi], [B]);
  assert.deepEqual([...r.sospesi], [B]);
  const testo = chieste.map((c) => c.url).join("\n");
  assert.ok(testo.includes(`membri_stanza?stanza_id=eq.${S}&select=utente_id`));
  assert.ok(testo.includes(`or=(chi.in.(${A},${B}),con.in.(${A},${B}))`));
  assert.ok(testo.includes(`profili?id=in.(${A},${B})&select=id,fascia_da,fascia_a,pausa_il,solo_con_permesso`));
  assert.ok(testo.includes(`permessi_chiamata?permesso_a=eq.${A}&select=utente_id`));
  assert.ok(!/nome|foto|questionario|diario/.test(testo));
  // #7: sospesi con la regola del database (sospesi_tra), POST con gli id validi dei membri, mai la tabella.
  const rpc = chieste.find((c) => c.url.endsWith("/rest/v1/rpc/sospesi_tra"));
  assert.equal(rpc.init.method, "POST");
  assert.deepEqual(JSON.parse(rpc.init.body), { p_persone: [A, B] });
  assert.equal(testo.includes("sospensioni?"), false);
  for (const c of chieste) assert.equal(c.init.headers.apikey, "chiave-server");
  assert.ok(chieste.length <= 6);
});

test("datiPerPulsanti: una lettura che non va → riprova; id sbagliati → nessuna lettura", async () => {
  const { f } = finto([["membri_stanza", [{ utente_id: A }]], ["rpc/sospesi_tra", new Error("rete")]]);
  assert.deepEqual(await datiPerPulsanti(ENV, { stanza: STANZA, chi: A }, f), { ok: false, motivo: "riprova" });
  const vuoto = finto([]);
  assert.deepEqual(await datiPerPulsanti(ENV, { stanza: STANZA, chi: "' or 1=1" }, vuoto.f), { ok: false, motivo: "riprova" });
  assert.deepEqual(await datiPerPulsanti({}, { stanza: STANZA, chi: A }, vuoto.f), { ok: false, motivo: "riprova" });
  assert.equal(vuoto.chieste.length, 0);
});

// --- Richiesta del Worker GET /app/api/chiamata/pulsanti -----------------------------------------------------------
const ID = "11111111-2222-4333-8444-555555555555";
const TOKEN = "eyJhbGciOi.utente-di-prova.firma12345";
const ENV_W = { ACCESSO_APP: "si", SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "chiave-server-finta" };
const auth = async (url) => (new URL(url).pathname === "/auth/v1/user" ? Response.json({ id: ID }) : new Response("{}", { status: 404 }));
const get = (percorso, metodo = "GET") => new Request("https://presenteincontri.app" + percorso, { method: metodo, headers: { authorization: `Bearer ${TOKEN}` } });

test("GET /pulsanti: chi lo dice il token; passano solo id validi e solo i 6 testi della spec", async () => {
  const ricevute = [];
  const op = { pulsantiStanza: async (q) => { ricevute.push(q); return { ok: true, pulsanti: [
    { id: B, testo: TESTI_PULSANTE.occupato }, { id: C, testo: "Disponibile domani dalle 9:00" },
    { id: D, testo: "Sospesa per una segnalazione" }, { id: "rotto", testo: TESTI_PULSANTE.occupato }, { id: E, testo: TESTI_PULSANTE.tre_con_lei, motivo: "tre_con_lei" },
  ] }; } };
  const r = await chiamataApi(get(PERCORSO_CHIAMATA + "/pulsanti"), ENV_W, auth, op);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { ok: true, pulsanti: [
    { id: B, testo: TESTI_PULSANTE.occupato }, { id: C, testo: "Disponibile domani dalle 9:00" }, { id: E, testo: TESTI_PULSANTE.tre_con_lei },
  ], chiamate: [] });
  assert.equal(ricevute[0].per, ID);
});

test("GET /pulsanti: POST non va, database giù → 503 riprova, spento senza ACCESSO_APP", async () => {
  const op = { pulsantiStanza: async () => ({ ok: false, motivo: "riprova" }) };
  assert.equal((await chiamataApi(get(PERCORSO_CHIAMATA + "/pulsanti", "POST"), ENV_W, auth, op)).status, 405);
  const giu = await chiamataApi(get(PERCORSO_CHIAMATA + "/pulsanti"), ENV_W, auth, op);
  assert.equal(giu.status, 503);
  assert.deepEqual(await giu.json(), { ok: false, motivo: "riprova" });
  assert.equal((await chiamataApi(get(PERCORSO_CHIAMATA + "/pulsanti"), { ...ENV_W, ACCESSO_APP: "no" }, auth, op)).status, 404);
  const rotto = { pulsantiStanza: async () => { throw new Error("x"); } };
  assert.equal((await chiamataApi(get(PERCORSO_CHIAMATA + "/pulsanti"), ENV_W, auth, rotto)).status, 503);
});

// #380 spec v1 punto 2: «ordine» = l'ordine dei suggerimenti di oggi per la stanza viva. Solo se il server ha i dati
// dei suggerimenti; mai chi è sospeso o in un blocco; il questionario resta sul server (al telefono solo id).
const Q_A = { versione: "v1", importanza: Object.fromEntries(Object.keys(TEMI).map((t) => [t, 3])),
  risposte: { 1: [0, 1], 2: 1, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0, 13: [0, 1], 14: 0, 15: [0, 1, 2] } };
const Q_LONTANO = { versione: "v1", importanza: Q_A.importanza,
  risposte: { 1: [2, 3], 2: 5, 3: 2, 4: 2, 5: 2, 6: 2, 7: 1, 8: 2, 9: 2, 10: 1, 11: 2, 12: 1, 13: [2, 3], 14: 1, 15: [3, 4, 5] } };

function conSuggerimenti(extra = {}, sugg = {}) {
  const d = finti(extra);
  d.datiSuggerimenti = async (q) => {
    d.chiestiSugg = q;
    return { ok: true, questionari: new Map([[A, Q_A], [B, Q_LONTANO], [C, Q_A], [D, Q_LONTANO], [E, Q_LONTANO]]), risposte: [], ...sugg };
  };
  return d;
}

test("ordine: affinità più alta prima, poi gli altri; mai per sé", async () => {
  const d = conSuggerimenti();
  const r = await pulsantiStanza({ per: A, adesso: ADESSO }, d);
  assert.equal(r.ordine[0], C);
  assert.deepEqual([...r.ordine].sort(), [B, C, D, E].sort());
  assert.equal(d.chiestiSugg.chi, A);
});

test("ordine: il sì reciproco fa salire, 3 chiamate fanno scendere in fondo", async () => {
  const inizio = oraDiRoma(2026, 11, 9, 20).toISOString();
  const d = conSuggerimenti(
    { dati: { chiamate: [{ chi: A, con: D, inizio, durata: 300 }, ...tre(A, C)] } },
    { risposte: [
      { utente_id: A, chiamata_chi: A, chiamata_inizio: inizio, risposta: "si", aggiornata_il: inizio },
      { utente_id: D, chiamata_chi: A, chiamata_inizio: inizio, risposta: "si", aggiornata_il: inizio },
    ] },
  );
  const r = await pulsantiStanza({ per: A, adesso: ADESSO }, d);
  assert.equal(r.ordine[0], D);
  assert.equal(r.ordine.at(-1), C);
});

test("ordine: niente sospesi né blocchi; senza dati dei suggerimenti nessun ordine, i pulsanti restano", async () => {
  const d = conSuggerimenti({ dati: { sospesi: new Set([B]), blocchi: [{ chi: E, bloccato: A }] } });
  const r = await pulsantiStanza({ per: A, adesso: ADESSO }, d);
  assert.deepEqual([...r.ordine].sort(), [C, D].sort());
  const giu = finti();
  giu.datiSuggerimenti = async () => null;
  const r2 = await pulsantiStanza({ per: A, adesso: ADESSO }, giu);
  assert.equal(r2.ok, true);
  assert.equal("ordine" in r2, false);
});

test("ordine: chi è sospeso non riceve nessun ordine", async () => {
  const d = conSuggerimenti({ dati: { sospesi: new Set([A]) } });
  const r = await pulsantiStanza({ per: A, adesso: ADESSO }, d);
  assert.equal("ordine" in r, false);
});

test("GET /pulsanti: «ordine» passa solo con id validi, senza doppioni, mai altri campi", async () => {
  const op = { pulsantiStanza: async () => ({ ok: true, pulsanti: [], chiamate: [], ordine: [C, "rotto", B, C, { id: D }, E] }) };
  const r = await chiamataApi(get(PERCORSO_CHIAMATA + "/pulsanti"), ENV_W, auth, op);
  assert.deepEqual(await r.json(), { ok: true, pulsanti: [], chiamate: [], ordine: [C, B, E] });
});

test("datiSuggerimentiDb: questionari in vigore all'apertura e risposte sì/no della stanza, solo server", async () => {
  const { f, chieste } = finto([
    ["/questionario?", [
      { utente_id: A, in_vigore_dal: "2026-11-02T08:00:00+00:00", versione: "v1", risposte: { 1: [0, 1] }, importanza: {} },
      { utente_id: A, in_vigore_dal: "2026-11-16T08:00:00+00:00", versione: "v1", risposte: { 1: [2, 3] }, importanza: {} },
      { utente_id: B, in_vigore_dal: "2026-11-02T08:00:00+00:00", versione: "v1", risposte: { 2: 1 }, importanza: {} },
      { utente_id: "rotto", in_vigore_dal: "2026-11-02T08:00:00+00:00", versione: "v1", risposte: {}, importanza: {} },
    ]],
    ["/richiameresti?", [
      { utente_id: A, chiamata_chi: A, chiamata_inizio: "2026-11-09T19:00:00+00:00", risposta: "si", aggiornata_il: "2026-11-09T19:16:00+00:00", extra: 1 },
    ]],
  ]);
  const r = await datiSuggerimentiDb(ENV, { stanza: STANZA, chi: A, membri: [A, B, "rotto"] }, f);
  assert.equal(r.ok, true);
  assert.deepEqual(r.questionari.get(A).risposte, { 1: [0, 1] });
  assert.deepEqual(r.questionari.get(B).risposte, { 2: 1 });
  assert.equal(r.questionari.has("rotto"), false);
  assert.deepEqual(r.risposte, [{ utente_id: A, chiamata_chi: A, chiamata_inizio: "2026-11-09T19:00:00+00:00", risposta: "si", aggiornata_il: "2026-11-09T19:16:00+00:00" }]);
  const testo = chieste.map((c) => c.url).join("\n");
  assert.ok(testo.includes(`questionario?utente_id=in.(${A},${B})&select=utente_id,in_vigore_dal,versione,risposte,importanza`));
  assert.ok(testo.includes(`richiameresti?stanza_id=eq.${S}&risposta=in.(si,no)&select=utente_id,chiamata_chi,chiamata_inizio,risposta,aggiornata_il`));
  assert.ok(chieste.every((c) => c.init.headers.authorization === "Bearer chiave-server"));
});

test("datiSuggerimentiDb: una lettura che non va → null; id sbagliati → nessuna lettura", async () => {
  const { f } = finto([["/richiameresti?", new Error("rete")]]);
  assert.equal(await datiSuggerimentiDb(ENV, { stanza: STANZA, chi: A, membri: [A, B] }, f), null);
  const vuoto = finto([]);
  assert.equal(await datiSuggerimentiDb(ENV, { stanza: STANZA, chi: "x", membri: [A] }, vuoto.f), null);
  assert.equal(await datiSuggerimentiDb({}, { stanza: STANZA, chi: A, membri: [A] }, vuoto.f), null);
  assert.equal(vuoto.chieste.length, 0);
});
