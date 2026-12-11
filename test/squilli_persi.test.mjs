// «Chiamata persa» nella beta (issue #4, spec v1.5 del CPO dell'11/12, punto 1; D159 A: niente push).
// Uno squillo che scade senza risposta lascia un segno SOLO sul server (chi, con, quando); rifiuto e annullamento no.
// Il Durable Object lo scrive dopo aver salvato lo stato e riprova come per la riga del registro. Solo dati inventati.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nuovaChiamata, scadenze, rifiuta, chiudi } from "../api/stato_chiamata.js";
import { GestoreChiamata, RIPROVA_MS, TENTATIVI } from "../api/chiamata_do.js";
import { segnaSquilloPerso, chiamatePerse, chiamataPersaVista, pulisciSquilliPersi } from "../api/squilli_persi.js";
import { oraDiRoma } from "../api/stanze.js";

const T0 = oraDiRoma(2026, 11, 10, 20);
const CHIUDE = oraDiRoma(2026, 11, 15, 21);
const s = (n) => new Date(T0.getTime() + n * 1000);
const A = "aaaaaaaa-0000-4000-8000-00000000000a";
const B = "bbbbbbbb-0000-4000-8000-00000000000b";
const squilla = () => nuovaChiamata({ chi: A, con: B, adesso: T0, chiusuraStanza: CHIUDE, sessioneChi: "sessioneA123", midChi: "0" });

test("squillo scaduto: segno «squillo perso» con solo chi, con e quando", () => {
  const r = scadenze(squilla(), s(30));
  assert.equal(r.stato.fase, "finita");
  assert.equal(r.riga, null);
  assert.deepEqual(r.perso, { chi: A, con: B, quando: s(30).toISOString() });
  assert.deepEqual(Object.keys(r.perso), ["chi", "con", "quando"]);
});

test("rifiuto, annullamento o squillo non ancora scaduto: nessun segno", () => {
  assert.equal(rifiuta(squilla(), { da: B, adesso: s(3) }).perso, undefined);
  assert.equal(chiudi(squilla(), { da: A, adesso: s(3), esito: "chiusa" }).perso, undefined);
  assert.equal(scadenze(squilla(), s(29)).perso, undefined);
});

function archivio() {
  const dati = new Map();
  let allarme = null;
  return {
    get allarme() { return allarme; },
    async get(k) { return dati.has(k) ? structuredClone(dati.get(k)) : undefined; },
    async put(k, v) {
      if (typeof k === "object") for (const [a, b] of Object.entries(k)) dati.set(a, structuredClone(b));
      else dati.set(k, structuredClone(v));
    },
    async deleteAll() { dati.clear(); },
    async setAlarm(t) { allarme = typeof t === "number" ? t : t.getTime(); },
    async deleteAlarm() { allarme = null; },
  };
}

function prepara(esitiPerso) {
  const storage = archivio();
  let ora = T0.getTime();
  const persi = [];
  const g = new GestoreChiamata({
    storage,
    adesso: () => new Date(ora),
    chiudiSessione: async () => ({ ok: true }),
    registra: async () => true,
    segnaPerso: async (p) => { persi.push(p); return esitiPerso.length ? esitiPerso.shift() : true; },
  });
  return { g, storage, persi, vai: (secondi) => { ora = T0.getTime() + secondi * 1000; } };
}
const APRI = { chi: A, con: B, chiusuraStanza: CHIUDE.getTime(), sessioneChi: "sessioneA123", midChi: "0" };

test("Durable Object: all'allarme dello squillo scrive il segno una volta", async () => {
  const { g, storage, persi, vai } = prepara([]);
  await g.apri(APRI);
  vai(30);
  await g.allarme();
  assert.deepEqual(persi, [{ chi: A, con: B, quando: s(30).toISOString() }]);
  assert.equal((await storage.get("attesa")).perso ?? null, null);
  vai(31);
  await g.allarme();
  assert.equal(persi.length, 1);
});

test("Durable Object: se il database non risponde riprova, poi lascia perdere", async () => {
  const { g, storage, persi, vai } = prepara([false, true]);
  await g.apri(APRI);
  vai(30);
  await g.allarme();
  assert.equal(persi.length, 1);
  assert.equal(storage.allarme, s(30).getTime() + RIPROVA_MS);
  vai(60);
  await g.allarme();
  assert.equal(persi.length, 2);
  assert.equal((await storage.get("attesa")).perso ?? null, null);

  const sempreNo = prepara(Array(TENTATIVI + 2).fill(false));
  await sempreNo.g.apri(APRI);
  for (let i = 0; i <= TENTATIVI + 1; i++) { sempreNo.vai(30 + i * 30); await sempreNo.g.allarme(); }
  assert.equal(sempreNo.persi.length, TENTATIVI);
});

test("Durable Object: rifiuto o annullamento non scrivono nessun segno", async () => {
  for (const passo of [(g) => g.rifiuta({ da: B }), (g) => g.chiudi({ da: A, esito: "chiusa" })]) {
    const { g, persi, vai } = prepara([]);
    await g.apri(APRI);
    vai(3);
    await passo(g);
    vai(30);
    await g.allarme();
    assert.equal(persi.length, 0);
  }
});

// --- Letture e scritture sul database (solo server, chiave service_role) ---
const ENV = { SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "servizio-finto" };
function rete(risposta) {
  const chiamate = [];
  const f = async (url, init) => { chiamate.push({ url, init }); return typeof risposta === "function" ? risposta() : risposta; };
  return { f, chiamate };
}
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });

test("segnaSquilloPerso: RPC segna_squillo_perso con chi, con e quando; ok solo con risposta del database", async () => {
  const { f, chiamate } = rete(json("ok"));
  assert.equal(await segnaSquilloPerso(ENV, { chi: A, con: B, quando: s(30).toISOString() }, f), true);
  assert.match(chiamate[0].url, /\/rest\/v1\/rpc\/segna_squillo_perso$/);
  assert.deepEqual(JSON.parse(chiamate[0].init.body), { p_chi: A, p_con: B, p_quando: s(30).toISOString() });
  // «fuori» (non più nella stessa stanza) è una risposta valida: non si riprova.
  assert.equal(await segnaSquilloPerso(ENV, { chi: A, con: B, quando: s(30).toISOString() }, rete(json("fuori")).f), true);
  assert.equal(await segnaSquilloPerso(ENV, { chi: A, con: B, quando: s(30).toISOString() }, rete(json({}, 500)).f), false);
  assert.equal(await segnaSquilloPerso(ENV, { chi: "x", con: B, quando: s(30).toISOString() }, rete(json("ok")).f), false);
  assert.equal(await segnaSquilloPerso({}, { chi: A, con: B, quando: s(30).toISOString() }, rete(json("ok")).f), false);
  assert.equal(await segnaSquilloPerso(ENV, { chi: A, con: B, quando: "ieri" }, rete(json("ok")).f), false);
});

test("chiamatePerse: solo { chi, quando } validi, null se il database non risponde", async () => {
  const { f, chiamate } = rete(json([{ chi: A, quando: "2026-12-10T17:42:00+00:00", nome: "non deve passare" }, { chi: "x", quando: "y" }]));
  assert.deepEqual(await chiamatePerse(ENV, B, f), [{ chi: A, quando: "2026-12-10T17:42:00.000Z" }]);
  assert.match(chiamate[0].url, /\/rest\/v1\/rpc\/chiamate_perse$/);
  assert.deepEqual(JSON.parse(chiamate[0].init.body), { p_utente: B });
  assert.equal(await chiamatePerse(ENV, B, rete(json({}, 500)).f), null);
  assert.equal(await chiamatePerse(ENV, "x", rete(json([])).f), null);
});

test("chiamataPersaVista: una persona o tutte; pulisciSquilliPersi: solo un numero", async () => {
  const uno = rete(json(1));
  assert.equal(await chiamataPersaVista(ENV, B, A, uno.f), true);
  assert.deepEqual(JSON.parse(uno.chiamate[0].init.body), { p_utente: B, p_chi: A });
  const tutte = rete(json(3));
  assert.equal(await chiamataPersaVista(ENV, B, null, tutte.f), true);
  assert.deepEqual(JSON.parse(tutte.chiamate[0].init.body), { p_utente: B, p_chi: null });
  assert.equal(await chiamataPersaVista(ENV, B, "x", rete(json(1)).f), false);
  assert.equal(await chiamataPersaVista(ENV, B, A, rete(json({}, 500)).f), false);
  assert.deepEqual(await pulisciSquilliPersi({ ...ENV, ACCESSO_APP: "si" }, rete(json(4)).f), { esito: "fatto", squilli_persi: 4 });
  assert.deepEqual(await pulisciSquilliPersi({ ...ENV, ACCESSO_APP: "no" }, rete(json(4)).f), { esito: "spento" });
  assert.deepEqual(await pulisciSquilliPersi({ ...ENV, ACCESSO_APP: "si" }, rete(json({}, 500)).f), { esito: "errore" });
});

test("il lavoro orario del Worker cancella i segni delle stanze chiuse", async () => {
  const { default: worker } = await import("../worker/index.js");
  const vere = globalThis.fetch;
  const chiamate = [];
  globalThis.fetch = async (url) => { chiamate.push(new URL(url).pathname); return json(0); };
  try {
    const attese = [];
    await worker.scheduled({ cron: "23 * * * *" }, { ...ENV, ACCESSO_APP: "si" }, { waitUntil: (p) => attese.push(p) });
    await Promise.all(attese);
  } finally {
    globalThis.fetch = vere;
  }
  assert.ok(chiamate.includes("/rest/v1/rpc/pulisci_squilli_persi"));
});
