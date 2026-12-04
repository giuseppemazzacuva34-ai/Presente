// #8 v1.2 (CPO, 4/12), punto 2 «Questionario finale», passo 2 della linea «sviluppatore»: la riga in cima all'app e le
// 6 domande. Il telefono chiede al database solo «lo vedo?» (questionario_beta_per_me, vero/falso) e scrive la propria
// risposta con il proprio token (regola per riga); non rilegge mai le risposte. Nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creaQuestionarioBeta, controllaRisposte, vistaRigaQuestionario, vistaQuestionario,
  TESTI_QUESTIONARIO_BETA as T } from "../landing/app/moduli/questionario_beta.js";

const leggiFile = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const h = (tag, attributi = {}, ...figli) => ({ tag, attributi: attributi || {}, figli: figli.flat(Infinity).filter((x) => x != null && x !== false) });
const testi = (n) => (typeof n === "string" ? [n] : n && n.figli ? n.figli.flatMap(testi) : []);
const trova = (n, f) => (n && n.figli ? [n].filter(f).concat(n.figli.flatMap((x) => trova(x, f))) : []);
const BASE = "https://abcdefghijklmnopqrst.supabase.co";

function finto(risposta) {
  const chiamate = [];
  const f = async (url, opzioni = {}) => {
    chiamate.push({ url, metodo: opzioni.method || "GET", corpo: opzioni.body ? JSON.parse(opzioni.body) : null,
      auth: opzioni.headers && opzioni.headers.authorization, apikey: opzioni.headers && opzioni.headers.apikey });
    return risposta instanceof Response ? risposta.clone() : Response.json(risposta);
  };
  return { f, chiamate };
}
const crea = (f, token = () => "tok") => creaQuestionarioBeta({ supabaseUrl: BASE, supabaseAnonKey: "anon", token, fetch: f });

test("testi della spec v1.2 e le 6 domande della v1, invariate", () => {
  assert.equal(T.riga, "Com'è andata la tua prima settimana? 6 domande, 2 minuti.");
  assert.equal(T.rispondo, "Rispondo");
  assert.equal(T.nonOra, "Non ora");
  assert.deepEqual(T.domande.map((d) => [d.id, d.tipo, d.testo]), [
    ["d1", "scala", "Quanto ti è piaciuta la settimana?"],
    ["d2", "scala", "Consiglieresti Presente! a un'amica o un amico?"],
    ["d3", "testo", "In che punto ti sei fermata/o o hai avuto dubbi?"],
    ["d4", "scala", "La chiamata solo voce ti ha fatto sentire a tuo agio?"],
    ["d5", "scala", "Ti sei sentita/o al sicuro?"],
    ["d6", "testo", "Una cosa da cambiare subito"],
  ]);
  assert.deepEqual(T.domande.filter((d) => d.tipo === "scala").map((d) => [d.da, d.a]), [[1, 5], [0, 10], [1, 5], [1, 5]]);
});

test("controllaRisposte: stessi limiti della tabella, testi ripuliti, vuoto rifiutato", () => {
  assert.deepEqual(controllaRisposte({ d1: 4, d2: 0, d3: "  boh  ", d6: "" }), { ok: true, corpo: { d1: 4, d2: 0, d3: "boh" } });
  assert.deepEqual(controllaRisposte({}), { ok: false, motivo: "vuoto" });
  assert.deepEqual(controllaRisposte({ d3: "   " }), { ok: false, motivo: "vuoto" });
  for (const r of [{ d1: 6 }, { d1: 0 }, { d2: 11 }, { d4: 2.5 }, { d5: "3" }, { d3: "a".repeat(501) }]) {
    assert.equal(controllaRisposte(r).ok, false, JSON.stringify(r));
  }
  assert.equal(controllaRisposte({ d6: "a".repeat(500) }).ok, true);
  // Campi estranei (chi risponde, date) non partono mai: chi risponde lo dice solo il token.
  assert.deepEqual(controllaRisposte({ d1: 5, utente_id: "x", risposto_il: "y" }), { ok: true, corpo: { d1: 5 } });
});

test("perMe: chiede solo vero/falso al database col proprio token", async () => {
  const s = finto(true);
  assert.deepEqual(await crea(s.f).perMe(), { ok: true, visibile: true });
  assert.deepEqual(s.chiamate, [{ url: `${BASE}/rest/v1/rpc/questionario_beta_per_me`, metodo: "POST", corpo: {},
    auth: "Bearer tok", apikey: "anon" }]);
  assert.deepEqual(await crea(finto(false).f).perMe(), { ok: true, visibile: false });
});

test("perMe: forma sconosciuta, errore, rete o senza accesso → non si mostra", async () => {
  for (const x of ["true", 1, null, { visibile: true }, new Response("{}", { status: 500 })]) {
    assert.equal((await crea(finto(x).f).perMe()).ok, false, JSON.stringify(x));
  }
  assert.deepEqual(await crea(async () => { throw new Error("giù"); }).perMe(), { ok: false, motivo: "rete" });
  const s = finto(true);
  assert.deepEqual(await crea(s.f, () => null).perMe(), { ok: false, motivo: "accesso" });
  assert.equal(s.chiamate.length, 0);
});

test("invia: scrive solo le risposte, senza rileggerle; chi risponde lo dice il token", async () => {
  const s = finto(new Response(null, { status: 201 }));
  assert.deepEqual(await crea(s.f).invia({ d1: 5, d2: 9, d3: "qui", d4: 4, d5: 5, d6: "niente" }), { ok: true });
  assert.equal(s.chiamate.length, 1);
  assert.equal(s.chiamate[0].url, `${BASE}/rest/v1/questionario_beta`);
  assert.equal(s.chiamate[0].metodo, "POST");
  assert.equal(s.chiamate[0].auth, "Bearer tok");
  assert.deepEqual(s.chiamate[0].corpo, { d1: 5, d2: 9, d3: "qui", d4: 4, d5: 5, d6: "niente" });
});

test("invia: già risposto, fuori finestra, rete, sessione scaduta, risposte non valide", async () => {
  assert.deepEqual(await crea(finto(new Response("{}", { status: 409 })).f).invia({ d1: 3 }), { ok: false, motivo: "gia_risposto" });
  assert.deepEqual(await crea(finto(new Response("{}", { status: 403 })).f).invia({ d1: 3 }), { ok: false, motivo: "chiuso" });
  assert.deepEqual(await crea(finto(new Response("{}", { status: 401 })).f).invia({ d1: 3 }), { ok: false, motivo: "accesso" });
  assert.deepEqual(await crea(finto(new Response("{}", { status: 500 })).f).invia({ d1: 3 }), { ok: false, motivo: "rifiutato" });
  assert.deepEqual(await crea(async () => { throw new Error("giù"); }).invia({ d1: 3 }), { ok: false, motivo: "rete" });
  const s = finto(new Response(null, { status: 201 }));
  assert.deepEqual(await crea(s.f).invia({}), { ok: false, motivo: "vuoto" });
  assert.equal(s.chiamate.length, 0);
});

test("indirizzo Supabase non valido → errore subito", () => {
  assert.throws(() => creaQuestionarioBeta({ supabaseUrl: "https://esempio.com", supabaseAnonKey: "a", token: () => "t" }));
});

test("riga in cima: testo, «Rispondo» e «Non ora» come pulsanti", () => {
  const apri = () => {};
  const nonOra = () => {};
  const v = vistaRigaQuestionario(h, { apri, nonOra });
  assert.ok(testi(v).includes(T.riga));
  const bottoni = trova(v, (n) => n.tag === "button");
  assert.deepEqual(bottoni.map((b) => testi(b).join("")), ["Rispondo", "Non ora"]);
  assert.ok(bottoni.every((b) => b.attributi.type === "button"));
  assert.equal(bottoni[0].attributi.onclick, apri);
  assert.equal(bottoni[1].attributi.onclick, nonOra);
});

test("le domande: ogni scala è un gruppo con legenda e voci etichettate; testi con etichetta visibile e max 500", () => {
  const v = vistaQuestionario(h, { risposte: { d1: 4 }, invio: false, errore: "" }, { scegli() {}, scrivi() {}, invia() {}, chiudi() {} });
  const gruppi = trova(v, (n) => n.tag === "fieldset");
  assert.equal(gruppi.length, 4);
  for (const g of gruppi) {
    assert.equal(g.figli[0].tag, "legend");
    const voci = trova(g, (n) => n.tag === "input");
    assert.ok(voci.length === 5 || voci.length === 11);
    assert.ok(voci.every((i) => i.attributi.type === "radio"));
    // Ogni pallino sta dentro la sua etichetta (si sceglie anche toccando il numero, da tastiera con le frecce).
    assert.equal(trova(g, (n) => n.tag === "label").length, voci.length);
  }
  assert.equal(trova(gruppi[0], (n) => n.tag === "input" && n.attributi.checked === true).length, 1);
  const aree = trova(v, (n) => n.tag === "textarea");
  assert.equal(aree.length, 2);
  for (const a of aree) {
    assert.equal(a.attributi.maxlength, "500");
    assert.equal(trova(v, (n) => n.tag === "label" && n.attributi.for === a.attributi.id).length, 1);
  }
  const bottoni = trova(v, (n) => n.tag === "button").map((b) => testi(b).join(""));
  assert.deepEqual(bottoni, [T.invia, T.chiudi]);
});

test("dopo l'invio: grazie e nient'altro; errore con role=alert", () => {
  const fatto = vistaQuestionario(h, { risposte: {}, inviato: true }, {});
  assert.ok(testi(fatto).includes(T.grazie));
  assert.equal(trova(fatto, (n) => n.tag === "fieldset").length, 0);
  const err = vistaQuestionario(h, { risposte: {}, errore: T.errori.rete }, {});
  assert.equal(trova(err, (n) => n.attributi && n.attributi.role === "alert").length, 1);
});

test("collegato: avvio crea il modulo, flusso mette la riga in cima alla home, il telefono lo salva per offline", () => {
  const avvio = leggiFile("../landing/app/avvio.js");
  assert.match(avvio, /import \{ creaQuestionarioBeta \} from "\/app\/moduli\/questionario_beta\.js"/);
  assert.match(avvio, /questionarioBeta/);
  const flusso = leggiFile("../landing/app/moduli/flusso.js");
  assert.match(flusso, /opzioni\.questionarioBeta/);
  assert.equal((flusso.match(/bloccoQuestionarioBeta\(\)/g) || []).length >= 2, true, "riga nella home prima e dopo la stanza");
  assert.match(leggiFile("../landing/app/sw.js"), /"\/app\/moduli\/questionario_beta\.js"/);
});
