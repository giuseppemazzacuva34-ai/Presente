// Codici d'invito nel pannello di chi decide (issue #8 passo 2, D154 B): Giuseppe crea i codici nuovi e copia i link
// personali da mandare a mano. Il modulo parla solo con /app/api/pannello/inviti col token di chi decide. Rete finta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creaPannello, linkInviti } from "../landing/app/moduli/pannello.js";

test("creaInviti manda il numero e restituisce codici e scadenza", async () => {
  const viste = [];
  const p = creaPannello({ token: () => "tok", fetch: async (url, op) => { viste.push([url, op.method, JSON.parse(op.body)]); return Response.json({ ok: true, codici: ["ABCDEFGH23"], scade: "2026-12-06T22:59:59.999Z" }); } });
  assert.deepEqual(await p.creaInviti(1), { ok: true, codici: ["ABCDEFGH23"], scade: "2026-12-06T22:59:59.999Z" });
  assert.deepEqual(viste, [["/app/api/pannello/inviti", "POST", { quanti: 1 }]]);
});

test("creaInviti: numero fuori da 1-20 non parte; codici di forma strana scartati", async () => {
  let chiamate = 0;
  const p = creaPannello({ token: () => "tok", fetch: async () => { chiamate++; return Response.json({ ok: true, codici: ["ABCDEFGH23", "<b>x</b>", 5], scade: "2026-12-06T22:59:59.999Z" }); } });
  assert.deepEqual(await p.creaInviti(0), { ok: false, motivo: "dati" });
  assert.deepEqual(await p.creaInviti(21), { ok: false, motivo: "dati" });
  assert.equal(chiamate, 0);
  assert.deepEqual((await p.creaInviti(3)).codici, ["ABCDEFGH23"]);
});

test("linkInviti: un link personale per codice, sull'app del sito; scadenza in ora di Roma", () => {
  const l = linkInviti(["ABCDEFGH23", "ZZZZZZZZ22"], "2026-12-06T22:59:59.999Z", "https://presenteincontri.app");
  assert.deepEqual(l.link, ["https://presenteincontri.app/app/?invito=ABCDEFGH23", "https://presenteincontri.app/app/?invito=ZZZZZZZZ22"]);
  assert.equal(l.scade, "Valgono fino a domenica 6 dicembre alle 23:59. Ogni link si usa una volta sola.");
});
