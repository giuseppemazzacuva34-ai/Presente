// #380 spec v1 punto 2: nella web app le persone della stanza seguono l'ordine dei suggerimenti di oggi dato dal
// server («ordine» di GET /app/api/chiamata/pulsanti). Solo id; chi non è nell'ordine resta dopo, nell'ordine di prima.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creaChiamata } from "../landing/app/moduli/chiamata.js";
import { creaTelefono } from "../landing/app/moduli/telefono.js";

const ID1 = "aaaaaaaa-1111-4111-8111-111111111111";
const ID2 = "bbbbbbbb-2222-4222-8222-222222222222";
const ID3 = "cccccccc-3333-4333-8333-333333333333";
const risposta = (dati) => async () => new Response(JSON.stringify(dati), { status: 200, headers: { "content-type": "application/json" } });

test("creaChiamata().pulsanti(): «ordine» pulito (solo id validi, una volta), assente se il server non lo manda", async () => {
  const r = await creaChiamata({ token: async () => "tok", fetch: risposta({ ok: true, pulsanti: [], chiamate: [],
    ordine: [ID2, "x", ID1, ID2, { id: ID3 }] }) }).pulsanti();
  assert.deepEqual(r, { ok: true, pulsanti: [], chiamate: [], ordine: [ID2, ID1] });
  const senza = await creaChiamata({ token: async () => "tok", fetch: risposta({ ok: true, pulsanti: [] }) }).pulsanti();
  assert.equal("ordine" in senza, false);
});

const persone = [
  { id: ID1, nome: "Giulia", eta: 34, citta: "Torino" },
  { id: ID2, nome: "Marco", eta: 38, citta: "Asti" },
  { id: ID3, nome: "Sara", eta: 31, citta: "Cuneo" },
];

test("telefono: le persone seguono l'ordine del server; chi manca resta dopo, nell'ordine di prima", async () => {
  const t = creaTelefono({
    compagni: { leggi: async () => ({ ok: true, persone }) },
    linea: { chiama: async () => ({ ok: true, vista: null }) },
    chiamata: { pulsanti: async () => ({ ok: true, pulsanti: [], chiamate: [], ordine: [ID3, ID1] }) },
    voce: { muto: () => {}, chiudi: () => {} },
  });
  await t.caricaPersone();
  assert.deepEqual(t.modello().stanza.persone.map((p) => p.id), [ID3, ID1, ID2]);
});

test("telefono: senza «ordine» resta l'ordine della stanza", async () => {
  const t = creaTelefono({
    compagni: { leggi: async () => ({ ok: true, persone }) },
    linea: { chiama: async () => ({ ok: true, vista: null }) },
    chiamata: { pulsanti: async () => ({ ok: true, pulsanti: [], chiamate: [] }) },
    voce: { muto: () => {}, chiudi: () => {} },
  });
  await t.caricaPersone();
  assert.deepEqual(t.modello().stanza.persone.map((p) => p.id), [ID1, ID2, ID3]);
});
