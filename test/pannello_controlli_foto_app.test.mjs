// «Foto non sue» nella pagina del pannello di chi decide (issue #6 spec v1 «Casi limite»: revisione di Giuseppe;
// D51 A) · linea «sviluppatore-b». Il modulo parla solo con /app/api/pannello/controlli_foto e /verifica_foto col
// token di chi decide. Rete finta: nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { vociControlliFoto, creaPannello } from "../landing/app/moduli/pannello.js";

const P = "aaaaaaaa-2222-4333-8444-555555555555";
const ADESSO = new Date("2026-11-30T10:00:00Z");
const RIGA = { persona: P, nome: "Ada", scade_il: "2026-12-03T12:00:00Z", tua: false };

test("voci leggibili: chi, quanto resta dei 7 giorni; la propria si vede ma non si verifica", () => {
  const [v, w, z] = vociControlliFoto([
    RIGA,
    { ...RIGA, nome: null, tua: true },
    { ...RIGA, scade_il: "2026-11-29T10:00:00Z" },
    { persona: "x" },
    null,
  ], ADESSO);
  assert.equal(v.persona, P);
  assert.equal(v.titolo, "Ada: due «No» a «Le foto erano davvero sue?»");
  assert.equal(v.scade, "Restano 3 g 2 h");
  assert.equal(v.puoiVerificare, true);
  assert.equal(v.nota, "");
  assert.equal(w.titolo, "Senza nome: due «No» a «Le foto erano davvero sue?»");
  assert.equal(w.puoiVerificare, false);
  assert.equal(w.nota, "Il controllo è tuo: lo chiude un'altra persona.");
  assert.equal(z.scade, "Scaduta da 1 g");
  assert.equal(vociControlliFoto("x").length, 0);
});

test("client: elenco e verifica al Worker col token; mai campi in più", async () => {
  const chieste = [];
  const f = async (url, init = {}) => {
    chieste.push([url, init.method, init.headers.authorization, init.body ? JSON.parse(init.body) : null]);
    if (url.endsWith("/controlli_foto")) return Response.json({ ok: true, controlli: [RIGA] });
    return Response.json({ ok: true });
  };
  const p = creaPannello({ token: () => "tok", fetch: f });
  assert.deepEqual(await p.controlliFoto(), { ok: true, controlli: [RIGA] });
  assert.deepEqual(await p.verificaFoto({ persona: P, extra: 1 }), { ok: true });
  assert.deepEqual(chieste, [
    ["/app/api/pannello/controlli_foto", "GET", "Bearer tok", null],
    ["/app/api/pannello/verifica_foto", "POST", "Bearer tok", { id: P }],
  ]);
});

test("client: id controllato prima di partire; rifiuto del server passato alla pagina", async () => {
  let chiamate = 0;
  const f = async () => { chiamate++; return Response.json({ ok: false, motivo: "nessun_controllo" }); };
  const p = creaPannello({ token: () => "tok", fetch: f });
  assert.deepEqual(await p.verificaFoto({ persona: "x" }), { ok: false, motivo: "id" });
  assert.equal(chiamate, 0);
  assert.deepEqual(await p.verificaFoto({ persona: P }), { ok: false, motivo: "nessun_controllo" });
});

test("pagina: tasto «Foto non sue» nella coda, elenco con verifica e messaggi chiari", () => {
  const js = readFileSync(new URL("../landing/app/pannello_avvio.js", import.meta.url), "utf8");
  assert.match(js, /testo: "Foto non sue"/);
  assert.match(js, /async function mostraControlliFoto\(p\)/);
  assert.match(js, /h\("h1", \{ testo: "Foto non sue" \}\)/);
  assert.match(js, /Nessuna persona in controllo foto\./);
  assert.match(js, /nessun_controllo: "Non salvato: questa persona non è più in controllo\."/);
  assert.match(js, /propria_foto: /);
  assert.match(js, /testo: "Segna come verificata"/);
  assert.doesNotMatch(js, /innerHTML/);
});
