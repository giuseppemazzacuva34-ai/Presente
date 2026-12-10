// Issue #4 spec v1 (criterio «Chiudi e segnala»: chiude in meno di 1 secondo, blocca i due, apre il modulo) e D32 A
// (blocco immediato e definitivo, l'altra persona non lo sa). Come per lo svelamento (#65, 7d-3a): il blocco lo fa il
// server appena il Durable Object chiude con «chiudi_e_segnala», non quando (e se) si invia il modulo della #7.
// Solo dati inventati, nessuna rete.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chiudiChiamata } from "../api/apri_chiamata.js";
import { bloccaDalServer } from "../api/blocco_server.js";
import { dipendenze } from "../worker/chiamata_api.js";
import { oraDiRoma } from "../api/stanze.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const STANZA = "99999999-9999-4999-8999-999999999999";
const ADESSO = oraDiRoma(2026, 11, 10, 20);
const ENV = { SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "chiave-di-prova-non-reale" };

function finti({ chiudi, blocca } = {}) {
  const blocchi = [];
  const linee = { [A]: { chiamata: "c-1", ruolo: "chi", altra: B }, [B]: { chiamata: "c-1", ruolo: "con", altra: A } };
  const d = {
    stanzaDi: async () => ({ id: STANZA, apre: ADESSO, chiude: ADESSO }),
    centralino: () => ({ linea: async (per) => linee[per] || null }),
    chiamata: () => ({
      chiudi: async (x) => (chiudi ? chiudi(x)
        : { ok: true, vista: { fase: "finita" }, ...(x.esito === "chiudi_e_segnala" ? { segnala: true } : {}) }),
    }),
    blocca: async (chi, bloccato) => { blocchi.push({ chi, bloccato }); return blocca ? blocca() : true; },
  };
  return { d, blocchi };
}

test("«Chiudi e segnala»: chi preme blocca subito l'altra persona, prima di rispondere al telefono", async () => {
  const { d, blocchi } = finti();
  const r = await chiudiChiamata({ per: B, segnala: true, adesso: ADESSO }, d);
  assert.deepEqual(r, { ok: true, vista: { fase: "finita" }, segnala: true });
  assert.deepEqual(blocchi, [{ chi: B, bloccato: A }]);
});

test("«Chiudi» normale: nessun blocco", async () => {
  const { d, blocchi } = finti();
  await chiudiChiamata({ per: A, segnala: false, adesso: ADESSO }, d);
  assert.deepEqual(blocchi, []);
});

test("«Chiudi e segnala» rifiutato dal Durable Object (chiamata già finita): nessun blocco", async () => {
  const { d, blocchi } = finti({ chiudi: () => ({ ok: false, motivo: "finita" }) });
  assert.deepEqual(await chiudiChiamata({ per: A, segnala: true, adesso: ADESSO }, d), { ok: false, motivo: "finita" });
  const g = finti({ chiudi: () => ({ ok: true, vista: { fase: "finita" } }) }); // chiusa prima dall'altra: niente «segnala»
  await chiudiChiamata({ per: A, segnala: true, adesso: ADESSO }, g.d);
  assert.deepEqual([...blocchi, ...g.blocchi], []);
});

test("blocco non riuscito: la chiamata resta chiusa e il modulo si apre (il blocco lo rifà l'invio del modulo)", async () => {
  for (const blocca of [() => false, () => { throw new Error("rete"); }]) {
    const { d } = finti({ blocca });
    assert.deepEqual(await chiudiChiamata({ per: B, segnala: true, adesso: ADESSO }, d), { ok: true, vista: { fase: "finita" }, segnala: true });
  }
});

test("bloccaDalServer: una riga in public.blocchi, ripetibile senza doppioni, solo chi e bloccato", async () => {
  const fatte = [];
  const f = async (url, init) => { fatte.push({ url, init }); return new Response(null, { status: 201 }); };
  assert.equal(await bloccaDalServer(ENV, { chi: B, bloccato: A }, f), true);
  assert.equal(fatte.length, 1);
  assert.equal(fatte[0].url, `${ENV.SUPABASE_URL}/rest/v1/blocchi?on_conflict=chi,bloccato`);
  assert.equal(fatte[0].init.method, "POST");
  assert.match(fatte[0].init.headers.prefer, /resolution=ignore-duplicates/);
  assert.deepEqual(JSON.parse(fatte[0].init.body), { chi: B, bloccato: A });
});

test("bloccaDalServer: configurazione mancante, id non validi o uguali, errore o rete giù → false; nei log mai gli id", async () => {
  const ok = async () => new Response(null, { status: 201 });
  assert.equal(await bloccaDalServer({}, { chi: B, bloccato: A }, ok), false);
  assert.equal(await bloccaDalServer(ENV, { chi: "x", bloccato: A }, ok), false);
  assert.equal(await bloccaDalServer(ENV, { chi: A, bloccato: A }, ok), false);
  const scritti = [];
  const prima = console.error;
  console.error = (...x) => scritti.push(x.join(" "));
  try {
    // 409: l'altra persona ha già eliminato l'account (chiave esterna): nessun blocco, niente da fare.
    assert.equal(await bloccaDalServer(ENV, { chi: B, bloccato: A }, async () => new Response("x", { status: 409 })), false);
    assert.equal(await bloccaDalServer(ENV, { chi: B, bloccato: A }, async () => { throw new Error("rete"); }), false);
  } finally { console.error = prima; }
  assert.equal(scritti.some((s) => s.includes(A) || s.includes(B) || s.includes(ENV.SUPABASE_SERVICE_ROLE_KEY)), false);
});

test("Worker: le dipendenze vere hanno blocca, che scrive con la chiave del server", async () => {
  const fatte = [];
  const f = async (url, init) => { fatte.push({ url, init }); return new Response(null, { status: 201 }); };
  const d = dipendenze(ENV, f);
  assert.equal(await d.blocca(B, A), true);
  assert.ok(fatte[0].url.endsWith("/rest/v1/blocchi?on_conflict=chi,bloccato"));
  assert.equal(fatte[0].init.headers.authorization, `Bearer ${ENV.SUPABASE_SERVICE_ROLE_KEY}`);
});
