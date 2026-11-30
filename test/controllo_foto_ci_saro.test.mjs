// #6 spec v1 «Casi limite» · «Foto non sue»: chi è in controllo non può dire «Ci sarò lunedì» (il database rifiuta
// con l'errore «controllo_foto», migrazione 20261128115237_controllo_foto.sql). L'app deve dirlo con un messaggio
// suo, non con «Non siamo riusciti a salvare». Supabase è finto: nessuna rete, nessun dato reale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creaStanza } from "../landing/app/moduli/stanza.js";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const crea = (stato, corpo) => creaStanza({
  supabaseUrl: BASE, supabaseAnonKey: "anon", token: async () => "tok",
  fetch: async () => new Response(JSON.stringify(corpo), { status: stato }),
});

test("entra: il database rifiuta per il controllo delle foto (23514 «controllo_foto») → motivo «controllo_foto»", async () => {
  const r = await crea(400, { code: "23514", message: "controllo_foto", details: null, hint: null }).entra();
  assert.deepEqual(r, { ok: false, motivo: "controllo_foto" });
});

test("entra: un altro 400 resta «salvataggio» (non si scambia per il controllo delle foto)", async () => {
  assert.deepEqual(await crea(400, { code: "23514", message: "altro" }).entra(), { ok: false, motivo: "salvataggio" });
  assert.deepEqual(await crea(400, "non json").entra(), { ok: false, motivo: "salvataggio" });
  assert.deepEqual(await crea(500, { message: "controllo_foto" }).entra(), { ok: false, motivo: "salvataggio" });
});

test("la home ha un messaggio suo per «controllo_foto», senza nomi né chi ha risposto «No»", () => {
  const src = readFileSync(new URL("../landing/app/moduli/flusso.js", import.meta.url), "utf8");
  const blocco = src.slice(src.indexOf("const MESSAGGI_STANZA = {"), src.indexOf("};", src.indexOf("const MESSAGGI_STANZA = {")));
  const riga = blocco.split("\n").find((l) => /^\s*controllo_foto:/.test(l));
  assert.ok(riga, "manca MESSAGGI_STANZA.controllo_foto");
  assert.match(riga, /foto/);
  assert.match(riga, /stanz/);
});
