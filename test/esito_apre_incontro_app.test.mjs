// Issue #65, ultimo passo della linea A (spec v1 del CPO, punto «Doppio sì → proposta d'incontro della #6»): sull'esito
// «doppio sì» della porta c'è un pulsante che chiude la porta e apre «Il vostro incontro» (incontro.js, linea B) di quella
// porta, con il nome già noto (solo in memoria). Con l'esito «chiusa», o senza schermata dell'incontro, nessun pulsante.
// h finto, svelamento finto, nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TESTI, creaPortaSvelamento, vistaPorta } from "../landing/app/moduli/svelamento.js";
import { TESTI_SVELAMENTO } from "../api/svelamento.js";

const PORTA = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const LEI = "11111111-2222-4333-8444-555555555555";
const MARTEDI = new Date("2026-11-17T10:00:00Z");
const esito = (extra = {}) => ({ porta: PORTA, con: LEI, nome: "Giulia", eta: 31, esito: "doppio_si",
  esito_il: "2026-11-17T09:00:00Z", testo: TESTI_SVELAMENTO.doppioSi, ...extra });
const stato = (esiti) => ({ saldo: 0, caparra: 100, beta: true, porte: [], svelate: [], esiti });

const h = (tag, a = {}, ...figli) => ({ tag, a: a || {}, f: figli.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false) });
const testo = (n) => (n === null || n === undefined ? "" : typeof n === "object" ? n.f.map(testo).join("") : String(n));
const tutti = (n, ok, out = []) => { if (n && typeof n === "object") { if (ok(n)) out.push(n); n.f.forEach((x) => tutti(x, ok, out)); } return out; };
const bottone = (n, t) => tutti(n, (x) => x.tag === "button" && testo(x) === t)[0];

async function porta(esiti) {
  const sv = { async leggi() { return { ok: true, stato: stato(esiti) }; } };
  const ps = creaPortaSvelamento({ svelamento: sv, adesso: () => MARTEDI });
  await ps.apri(PORTA);
  return ps;
}

test("testo del pulsante: provvisorio, in linea con «Ora fissate l'incontro.» del server", () => {
  assert.equal(TESTI.fissaIncontro, "Fissa l'incontro");
});

test("doppio sì: «Fissa l'incontro» chiude la porta e apre l'incontro di quella porta con il nome", async () => {
  const ps = await porta([esito()]);
  const aperti = [];
  const v = vistaPorta(h, ps, { incontro: (p, opz) => aperti.push([p, opz]) });
  const b = bottone(v, TESTI.fissaIncontro);
  assert.ok(b, "manca il pulsante sull'esito doppio sì");
  assert.equal(b.a.type, "button");
  b.a.onclick();
  assert.deepEqual(aperti, [[PORTA, { nome: "Giulia" }]]);
  assert.equal(ps.modello().aperta, false);
});

test("esito «chiusa»: nessun pulsante per l'incontro", async () => {
  const ps = await porta([esito({ esito: "chiusa", testo: TESTI_SVELAMENTO.chiusa })]);
  const v = vistaPorta(h, ps, { incontro: () => {} });
  assert.equal(bottone(v, TESTI.fissaIncontro), undefined);
});

test("senza la schermata dell'incontro (telefono spento): nessun pulsante, resta solo l'esito", async () => {
  const ps = await porta([esito()]);
  const v = vistaPorta(h, ps);
  assert.equal(bottone(v, TESTI.fissaIncontro), undefined);
  assert.ok(tutti(v, (x) => x.a.role === "status" && testo(x) === TESTI_SVELAMENTO.doppioSi).length);
});

test("flusso: la porta riceve l'apertura dell'incontro (incontroVostro.apri)", () => {
  const flusso = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
  const riga = flusso.split("\n").find((r) => r.includes("vistaPorta(h, portaSvelamento"));
  assert.ok(riga, "manca la riga che disegna la porta");
  assert.match(riga, /incontro:/);
  assert.match(flusso, /incontroVostro\.apri\(porta, opz\)/);
});
