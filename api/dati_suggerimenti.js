// Suggerimenti di oggi (#3) per l'ordine della stanza viva (#380 spec v1 punto 2): le due letture che servono, solo
// dal server con la chiave service_role (secret del Worker, mai nel telefono).
// - questionario dei membri in vigore all'apertura della stanza (per l'affinità, che non esce mai dal server);
// - risposte sì/no a «La richiameresti?» della stanza (la tabella la legge solo il server).
// Il diario non si legge mai. Nei log solo il codice di risposta, mai indirizzi con id o dati.
// Qualunque problema → null: l'ordine semplicemente manca e la stanza resta com'è.

import { questionarioInVigore } from "./settimana.js";

const URL_SUPABASE = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ATTESA_MS = 1500;

function server(env) {
  const base = String(env?.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const chiave = String(env?.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return URL_SUPABASE.test(base) && chiave ? { base, headers: { apikey: chiave, authorization: `Bearer ${chiave}` } } : null;
}

async function leggi(s, percorso, f) {
  let timer;
  try {
    const r = await Promise.race([
      f(`${s.base}/rest/v1/${percorso}`, { headers: s.headers }),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error("tempo scaduto")), ATTESA_MS); }),
    ]);
    if (!r.ok) {
      console.error("dati suggerimenti: risposta", r.status);
      return null;
    }
    const righe = await r.json();
    return Array.isArray(righe) ? righe : null;
  } catch (e) {
    console.error("dati suggerimenti: errore", e && e.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// → { ok: true, questionari: Map id → { versione, risposte, importanza }, risposte: [righe sì/no] } | null
export async function datiSuggerimentiDb(env, { stanza, chi, membri }, f = fetch) {
  const s = server(env);
  const ids = (Array.isArray(membri) ? membri : []).filter((id) => UUID.test(id || ""));
  if (!s || !UUID.test(chi || "") || !UUID.test(stanza?.id || "") || !(stanza.apre instanceof Date) || !ids.includes(chi)) return null;
  const [righeQ, risposte] = await Promise.all([
    leggi(s, `questionario?utente_id=in.(${ids.join(",")})&select=utente_id,in_vigore_dal,versione,risposte,importanza`, f),
    leggi(s, `richiameresti?stanza_id=eq.${stanza.id}&risposta=in.(si,no)&select=utente_id,chiamata_chi,chiamata_inizio,risposta,aggiornata_il`, f),
  ]);
  if (!righeQ || !risposte) return null;
  const perPersona = new Map();
  for (const r of righeQ) {
    if (!ids.includes(r.utente_id)) continue;
    if (!perPersona.has(r.utente_id)) perPersona.set(r.utente_id, []);
    perPersona.get(r.utente_id).push(r);
  }
  const questionari = new Map();
  for (const [id, righe] of perPersona) {
    const q = questionarioInVigore(righe, stanza.apre);
    if (q) questionari.set(id, q);
  }
  return {
    ok: true,
    questionari,
    risposte: risposte
      .filter((r) => UUID.test(r.utente_id || "") && UUID.test(r.chiamata_chi || "") && (r.risposta === "si" || r.risposta === "no"))
      .map(({ utente_id, chiamata_chi, chiamata_inizio, risposta, aggiornata_il }) => ({ utente_id, chiamata_chi, chiamata_inizio, risposta, aggiornata_il })),
  };
}
