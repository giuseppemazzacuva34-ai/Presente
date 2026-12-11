// «Chiamata persa» nella web app (issue #4, spec v1.5 del CPO dell'11/12, punto 1; D159 A: niente push).
// Alla riapertura dell'app, in cima alla stanza: «<nome> ha provato a chiamarti alle 18:42.» con «Richiama» e
// «Ho capito»; con più persone «Hai N chiamate perse.» e «Vedi» (elenco con nome, ora e «Richiama»).
// h finto, chiamata finta, nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TESTI_PERSE, oraDiRoma, righePerse, creaChiamatePerse, vistaChiamatePerse } from "../landing/app/moduli/chiamate_perse.js";
import { creaChiamata } from "../landing/app/moduli/chiamata.js";

const LEI = "11111111-2222-4333-8444-555555555555";
const LUI = "66666666-7777-4888-9999-000000000000";
const ALTRA = "77777777-7777-4888-9999-000000000000";
const NOMI = new Map([[LEI, "Giulia"], [LUI, "Marco"]]);
// 17:42 UTC = 18:42 a Roma (inverno).
const PERSA = { chi: LEI, quando: "2026-12-10T17:42:00.000Z" };

const h = (tag, a = {}, ...figli) => ({ tag, a: a || {}, f: figli.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false) });
const testo = (n) => (n === null || n === undefined ? "" : typeof n === "object" ? n.f.map(testo).join("") : String(n));
const tutti = (n, ok, out = []) => { if (n && typeof n === "object") { if (ok(n)) out.push(n); n.f.forEach((x) => tutti(x, ok, out)); } return out; };
const bottoni = (n) => tutti(n, (x) => x.tag === "button");

function finta(risposte) {
  const fatte = [];
  return {
    fatte,
    perse: async () => { fatte.push(["perse"]); return risposte.length ? risposte.shift() : { ok: true, perse: [] }; },
    persaVista: async (chi) => { fatte.push(["vista", chi]); return { ok: true }; },
  };
}
const pagina = () => {
  const ascolti = new Map();
  return { visibilityState: "visible", addEventListener: (e, f) => ascolti.set(e, f), removeEventListener: (e) => ascolti.delete(e), ascolti };
};

test("ora di Roma: 17:42 UTC d'inverno è 18:42", () => {
  assert.equal(oraDiRoma("2026-12-10T17:42:00.000Z"), "18:42");
  assert.equal(oraDiRoma("non un'ora"), "");
});

test("solo persone che la stanza mostra: chi non c'è (bloccato, uscito) non compare", () => {
  assert.deepEqual(righePerse([PERSA, { chi: ALTRA, quando: PERSA.quando }, { chi: "x", quando: "y" }], NOMI),
    [{ chi: LEI, nome: "Giulia", ora: "18:42" }]);
  assert.deepEqual(righePerse(null, NOMI), []);
});

test("una chiamata persa: testo della spec, «Richiama» e «Ho capito», annunciata dal lettore di schermo", async () => {
  const cp = creaChiamatePerse({ chiamata: finta([{ ok: true, perse: [PERSA] }]), pagina: pagina() });
  await cp.avvia();
  const richiamate = [];
  const v = vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: (id) => richiamate.push(id) });
  assert.match(testo(v), /Giulia ha provato a chiamarti alle 18:42\./);
  assert.ok(tutti(v, (x) => x.a.role === "status").length >= 1);
  const [richiama, capito] = bottoni(v);
  assert.equal(testo(richiama), "Richiama");
  assert.equal(richiama.a["aria-label"], "Richiama Giulia");
  assert.equal(richiama.a.type, "button");
  assert.equal(testo(capito), "Ho capito");
  richiama.a.onclick();
  assert.deepEqual(richiamate, [LEI]);
});

test("«Ho capito»: la riga sparisce subito e il server lo sa", async () => {
  const ch = finta([{ ok: true, perse: [PERSA] }]);
  let ridisegni = 0;
  const cp = creaChiamatePerse({ chiamata: ch, pagina: pagina(), aggiorna: () => ridisegni++ });
  await cp.avvia();
  const [, capito] = bottoni(vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: () => {} }));
  await capito.a.onclick();
  assert.equal(vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: () => {} }), null);
  assert.deepEqual(ch.fatte.at(-1), ["vista", LEI]);
  assert.ok(ridisegni >= 2);
});

test("due chiamanti: «Hai 2 chiamate perse.» e «Vedi» apre l'elenco dal più recente con «Richiama»", async () => {
  const cp = creaChiamatePerse({ chiamata: finta([{ ok: true, perse: [{ chi: LUI, quando: "2026-12-10T18:05:00.000Z" }, PERSA] }]), pagina: pagina() });
  await cp.avvia();
  let v = vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: () => {} });
  assert.match(testo(v), /Hai 2 chiamate perse\./);
  const vedi = bottoni(v).find((b) => testo(b) === "Vedi");
  assert.equal(vedi.a["aria-expanded"], "false");
  vedi.a.onclick();
  v = vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: () => {} });
  const righe = tutti(v, (x) => x.tag === "li");
  assert.equal(righe.length, 2);
  assert.match(testo(righe[0]), /Marco · 19:05/);
  assert.match(testo(righe[1]), /Giulia · 18:42/);
  assert.deepEqual(bottoni(righe[0]).map((b) => b.a["aria-label"]), ["Richiama Marco"]);
  assert.equal(bottoni(v).find((b) => testo(b) === "Vedi").a["aria-expanded"], "true");
  // «Ho capito» con più chiamate: le toglie tutte.
  const ch = finta([{ ok: true, perse: [PERSA, { chi: LUI, quando: PERSA.quando }] }]);
  const cp2 = creaChiamatePerse({ chiamata: ch, pagina: pagina() });
  await cp2.avvia();
  await bottoni(vistaChiamatePerse(h, cp2, { nomi: NOMI, richiama: () => {} })).find((b) => testo(b) === "Ho capito").a.onclick();
  assert.deepEqual(ch.fatte.at(-1), ["vista", null]);
});

test("nessuna chiamata persa, errore o chiamate spente: niente riga", async () => {
  for (const r of [{ ok: true, perse: [] }, { ok: false, motivo: "riprova" }, { ok: false, motivo: "spento" }]) {
    const cp = creaChiamatePerse({ chiamata: finta([r]), pagina: pagina() });
    await cp.avvia();
    assert.equal(vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: () => {} }), null);
  }
});

test("si rilegge quando l'app torna visibile, non a ogni ridisegno, mai in secondo piano", async () => {
  const p = pagina();
  const ch = finta([{ ok: true, perse: [] }, { ok: true, perse: [PERSA] }]);
  const cp = creaChiamatePerse({ chiamata: ch, pagina: p });
  await cp.avvia();
  await cp.avvia();
  assert.equal(ch.fatte.length, 1);
  p.visibilityState = "hidden";
  await p.ascolti.get("visibilitychange")();
  assert.equal(ch.fatte.length, 1);
  p.visibilityState = "visible";
  await p.ascolti.get("visibilitychange")();
  assert.equal(ch.fatte.length, 2);
  assert.match(testo(vistaChiamatePerse(h, cp, { nomi: NOMI, richiama: () => {} })), /Giulia ha provato/);
});

test("creaChiamata: GET /perse e POST /perse/viste col token, solo id e ora", async () => {
  const fatte = [];
  const f = async (url, init) => {
    fatte.push([url, init.method, init.body]);
    return Response.json(url.endsWith("/perse") ? { ok: true, perse: [PERSA, { chi: "x", quando: 1 }] } : { ok: true });
  };
  const c = creaChiamata({ token: () => "token-finto-1234567890", fetch: f });
  assert.deepEqual(await c.perse(), { ok: true, perse: [PERSA] });
  assert.deepEqual(await c.persaVista(LEI), { ok: true });
  assert.deepEqual(await c.persaVista(null), { ok: true });
  assert.deepEqual(fatte.map((x) => x.slice(0, 2)), [["/app/api/chiamata/perse", "GET"], ["/app/api/chiamata/perse/viste", "POST"], ["/app/api/chiamata/perse/viste", "POST"]]);
  assert.deepEqual(JSON.parse(fatte[1][2]), { chi: LEI });
  assert.deepEqual(JSON.parse(fatte[2][2]), {});
  assert.deepEqual(await c.persaVista("x"), { ok: false, motivo: "dati" });
});

test("collegato nell'app: avvio.js lo crea, flusso.js lo mostra in cima alla stanza, sw.js lo tiene con una versione nuova", () => {
  const leggi = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(leggi("../landing/app/avvio.js"), /creaChiamatePerse\(/);
  const flusso = leggi("../landing/app/moduli/flusso.js");
  assert.match(flusso, /vistaChiamatePerse\(h, chiamatePerse/);
  assert.match(flusso, /id: `compagno-\$\{p\.id\}`/);
  const sw = leggi("../landing/app/sw.js");
  assert.ok(sw.includes('"/app/moduli/chiamate_perse.js"'));
  assert.ok(!sw.includes('"presente-app-102"'), "versione della cache aumentata");
});
