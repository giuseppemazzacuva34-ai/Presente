// Blocco dei codici sbagliati lato server (issue #2 v1.2, richiesta del CISO del 18/12).
//
// POST /app/api/codice { email, codice }: il Worker inoltra il codice di 6 cifre a Supabase (/auth/v1/verify, chiave
// pubblica) e conta i codici sbagliati per email nel database (public.codici_sbagliati, solo impronta SHA-256).
//  - 1°-4° sbagliato: { ok: false, motivo: "codice" };
//  - 5° sbagliato: { ok: false, motivo: "bloccato" } («Troppi tentativi. Ti mandiamo una nuova email.»);
//  - dal 6°: 429 «bloccato» SENZA chiedere a Supabase, anche se il codice è giusto, finché non parte una nuova email
//    (POST /app/api/accesso azzera il contatore) o passa 1 ora dall'ultimo sbagliato.
// Chi manda il codice direttamente a Supabase saltando il Worker trova l'aggancio «Custom Access Token»
// (public.blocco_codici_hook), che nega il token a un'email bloccata.
// Database irraggiungibile: nessuna verifica (si resta chiusi). Nei log niente: né email né codici né token.

import { modoAccesso } from "./accesso_tester.js";

export const PERCORSO_CODICE = "/app/api/codice";
export const LIMITE_CODICI = 5;
const URL_SUPABASE = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const EMAIL_VALIDA = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ATTESA_SUPABASE_MS = 5000;

// Stessa formula del database (blocco_codici_hook): sha256('presente-codici:' || email minuscola), esadecimale.
export async function improntaEmail(email) {
  const pulita = String(email || "").trim().toLowerCase();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("presente-codici:" + pulita));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function risposta(stato, corpo) {
  return new Response(JSON.stringify(corpo), {
    status: stato,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function entro(ms, promessa) {
  let timer;
  return Promise.race([promessa, new Promise((_, no) => { timer = setTimeout(() => no(new Error("tempo scaduto")), ms); })])
    .finally(() => clearTimeout(timer));
}

function datiSupabase(env, f) {
  const base = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anon = String(env.SUPABASE_ANON_KEY || "").trim();
  const servizio = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!URL_SUPABASE.test(base) || !anon || !servizio) return null;
  // fetch va chiamato da solo, mai come metodo: sui Workers lancia «Illegal invocation» (guasto del 30/11).
  return { base, anon, servizio, f: (url, opzioni) => f(url, opzioni) };
}

// Funzione del database con la chiave del server: il valore restituito, oppure undefined se qualcosa non va.
async function rpc(s, nome, argomenti) {
  try {
    const r = await entro(ATTESA_SUPABASE_MS, s.f(`${s.base}/rest/v1/rpc/${nome}`, {
      method: "POST",
      headers: { apikey: s.servizio, authorization: `Bearer ${s.servizio}`, "content-type": "application/json" },
      body: JSON.stringify(argomenti),
    }));
    if (!r.ok) {
      console.error(`codice: ${nome} risposta ${r.status}`);
      return undefined;
    }
    const testo = await r.text();
    return testo ? JSON.parse(testo) : null;
  } catch (e) {
    console.error(`codice: ${nome} errore`, e && e.name);
    return undefined;
  }
}

// Dopo una nuova email (worker/accesso_tester.js): si ricomincia da zero. Mai bloccante per l'invio.
export async function azzeraCodiciSbagliati(env, f, email) {
  const s = datiSupabase(env, f);
  if (!s) return;
  await rpc(s, "azzera_codici_sbagliati", { p_impronta: await improntaEmail(email) });
}

async function troppeRichieste(request, env) {
  if (!env.LIMITE_ACCESSO) return false;
  try {
    const { success } = await env.LIMITE_ACCESSO.limit({ key: "codice:" + (request.headers.get("cf-connecting-ip") || "sconosciuto") });
    return !success;
  } catch {
    return false;
  }
}

export async function codiceAccesso(request, env, f = fetch) {
  if (request.method !== "POST") return new Response("Metodo non ammesso.", { status: 405, headers: { allow: "POST" } });
  if (modoAccesso(env) === "no") return risposta(404, { ok: false, motivo: "spento" });
  const origine = request.headers.get("origin");
  if (!origine || origine !== new URL(request.url).origin) return risposta(403, { ok: false, motivo: "origine" });

  let corpo = null;
  try { corpo = await request.json(); } catch { corpo = null; }
  const email = typeof corpo?.email === "string" ? corpo.email.trim().toLowerCase() : "";
  const codice = typeof corpo?.codice === "string" ? corpo.codice.replace(/\s+/g, "") : "";
  if (!EMAIL_VALIDA.test(email) || email.length > 254) return risposta(400, { ok: false, motivo: "email" });
  if (!/^\d{6}$/.test(codice)) return risposta(400, { ok: false, motivo: "codice" });
  if (await troppeRichieste(request, env)) return risposta(429, { ok: false, motivo: "troppe" });

  const s = datiSupabase(env, f);
  if (!s) return risposta(503, { ok: false, motivo: "generico" });
  const impronta = await improntaEmail(email);

  const bloccato = await rpc(s, "codici_bloccati", { p_impronta: impronta });
  if (bloccato === undefined) return risposta(503, { ok: false, motivo: "generico" });
  if (bloccato === true) return risposta(429, { ok: false, motivo: "bloccato" });

  let verifica;
  try {
    verifica = await entro(ATTESA_SUPABASE_MS, s.f(`${s.base}/auth/v1/verify`, {
      method: "POST",
      headers: { apikey: s.anon, "content-type": "application/json" },
      body: JSON.stringify({ type: "email", email, token: codice }),
    }));
  } catch {
    return risposta(503, { ok: false, motivo: "rete" });
  }
  let dati = null;
  try { dati = await verifica.json(); } catch { /* corpo vuoto */ }

  if (verifica.ok && dati?.access_token && dati?.refresh_token) {
    await rpc(s, "azzera_codici_sbagliati", { p_impronta: impronta });
    const durata = Number(dati.expires_in) > 0 ? Number(dati.expires_in) : 3600;
    // Solo ciò che serve all'app: niente email né altri dati del profilo.
    return risposta(200, { ok: true, sessione: { access_token: dati.access_token, refresh_token: dati.refresh_token, expires_in: durata,
      user: { id: dati.user?.id || null } } });
  }
  if (verifica.status === 429) return risposta(429, { ok: false, motivo: "troppe" });
  // Supabase non risponde come previsto (5xx): non è colpa del codice, non si conta.
  if (verifica.status >= 500 || verifica.ok) return risposta(503, { ok: false, motivo: "generico" });

  const totale = await rpc(s, "codice_sbagliato", { p_impronta: impronta });
  if (typeof totale === "number" && totale >= LIMITE_CODICI) return risposta(429, { ok: false, motivo: "bloccato" });
  return risposta(200, { ok: false, motivo: "codice" });
}
