// Accesso solo per i tester (richiesta di Giuseppe del 22/11): terzo valore di ACCESSO_APP, «tester».
//
// - «no»: l'app resta in anteprima, come oggi.
// - «tester»: il login con email funziona SOLO per gli indirizzi scritti nel segreto EMAIL_TESTER (Cloudflare → Workers →
//   presente → Settings → Variables and Secrets), separati da virgola. Per tutti gli altri: «accesso non ancora aperto»
//   e nessuna email parte. L'elenco non sta mai nel repository, nella plancia, nelle risposte o nei log.
// - «si»: accesso aperto a tutti (dopo informativa e revisione del CISO), l'app chiede l'email direttamente a Supabase.
//
// POST /app/api/accesso { email, invito? } (solo con «tester»): se l'email è in elenco il Worker crea l'account se manca (chiave
// service_role, solo qui sul server) e chiede a Supabase l'email con link e codice SENZA creare account
// (create_user: false). Così, con le iscrizioni libere chiuse in Supabase, nessuno fuori elenco può entrare neanche
// chiamando Supabase da solo. Nei log niente: né email né codici né risposte di Supabase.
//
// Codici d'invito (issue #8 passo 2, D154 B): chi non è in elenco entra se 1) l'email è di un account già nato da un
// invito (email_invitata), oppure 2) porta un codice valido dal link personale. Il codice si riserva (una volta sola,
// atomico nel database), l'account nasce con il segno app_metadata.tester_invito = true e l'invito si lega all'account.
// Se l'account non nasce il codice si rilascia. A Supabase va solo l'impronta SHA-256, mai il codice.
// Motivi per l'app: invito_assente, invito_usato, invito_scaduto, email_esistente (testi della spec #8 v1.1 punto 4).

import { pulisciInvito, formatoInvito, improntaInvito } from "./inviti_tester.js";
import { improntaEmail } from "./codice_accesso.js";

export const PERCORSO_ACCESSO_TESTER = "/app/api/accesso";
const URL_SUPABASE = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const EMAIL_VALIDA = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ATTESA_SUPABASE_MS = 5000;

export function modoAccesso(env) {
  const valore = String(env?.ACCESSO_APP || "").trim();
  return valore === "si" || valore === "tester" ? valore : "no";
}

// Vero con «si» e con «tester»: le API dell'app rispondono (con «tester» solo alle persone in elenco, personaAmmessa).
export function accessoAperto(env) {
  return modoAccesso(env) !== "no";
}

function pulisci(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function elenco(env) {
  return String(env?.EMAIL_TESTER || "").split(/[\s,;]+/).map(pulisci).filter(Boolean);
}

export function emailAmmessa(env, email) {
  const cercata = pulisci(email);
  if (!cercata) return false;
  return elenco(env).includes(cercata);
}

// Per le API dell'app, dopo aver letto la persona dal token (/auth/v1/user): con «tester» passa solo chi ha
// l'email in elenco e confermata.
export function personaAmmessa(env, persona) {
  const modo = modoAccesso(env);
  if (modo === "si") return Boolean(persona);
  if (modo !== "tester" || !persona) return false;
  if (!persona.email_confirmed_at) return false;
  // Codici d'invito del test interno (D154 = B): il segno lo scrive solo il server nell'app_metadata quando l'invito
  // viene usato (worker/inviti_tester.js). Lo user_metadata, che la persona può cambiare, non conta.
  if (persona.app_metadata?.tester_invito === true) return true;
  return emailAmmessa(env, persona.email);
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

async function troppeRichieste(request, env) {
  if (!env.LIMITE_ACCESSO) return false;
  try {
    const { success } = await env.LIMITE_ACCESSO.limit({ key: "accesso:" + (request.headers.get("cf-connecting-ip") || "sconosciuto") });
    return !success;
  } catch {
    return false;
  }
}

export async function accessoTester(request, env, f = fetch) {
  if (request.method !== "POST") return new Response("Metodo non ammesso.", { status: 405, headers: { allow: "POST" } });
  if (modoAccesso(env) !== "tester") return risposta(404, { ok: false, motivo: "spento" });
  const origine = request.headers.get("origin");
  const nostra = new URL(request.url).origin;
  if (!origine || origine !== nostra) return risposta(403, { ok: false, motivo: "origine" });
  if (await troppeRichieste(request, env)) return risposta(429, { ok: false, motivo: "troppe" });

  let corpo = null;
  try { corpo = await request.json(); } catch { corpo = null; }
  const email = pulisci(corpo?.email);
  if (!EMAIL_VALIDA.test(email) || email.length > 254) return risposta(400, { ok: false, motivo: "email" });

  const base = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anon = String(env.SUPABASE_ANON_KEY || "").trim();
  const servizio = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const pronto = URL_SUPABASE.test(base) && anon && servizio;
  // fetch va chiamato da solo, mai come metodo (s.f(...)): sui Workers lancia «Illegal invocation» (guasto del 30/11).
  const s = { base, anon, servizio, f: (url, opzioni) => f(url, opzioni) };

  try {
    if (emailAmmessa(env, email)) {
      if (!pronto) return risposta(200, { ok: false, motivo: "generico" });
      // 1. Account del tester, se manca (422 = esiste già). Email già confermata: entra con link o codice.
      const crea = await creaAccount(s, { email, email_confirm: true });
      if (!crea.ok && crea.status !== 422) return risposta(200, { ok: false, motivo: "generico" });
      return await mandaEmail(s, email, nostra);
    }
    // Fuori elenco: solo il database risponde «è già entrato con un invito?» (vero/falso). Nessuna email altrimenti.
    if (!pronto) return risposta(200, { ok: false, motivo: "non_aperto" });
    const invitata = await rpc(s, "email_invitata", { p_email: email });
    if (invitata === undefined) return risposta(200, { ok: false, motivo: "generico" });
    if (invitata === true) return await mandaEmail(s, email, nostra);
    if (corpo?.invito === undefined || corpo?.invito === null || corpo?.invito === "") return risposta(200, { ok: false, motivo: "non_aperto" });
    return await entraConInvito(s, email, corpo.invito, nostra);
  } catch {
    return risposta(200, { ok: false, motivo: "generico" });
  }
}

async function entraConInvito(s, email, grezzo, nostra) {
  const codice = typeof grezzo === "string" ? pulisciInvito(grezzo) : "";
  if (!formatoInvito(codice)) return risposta(200, { ok: false, motivo: "invito_assente" });
  const impronta = await improntaInvito(codice);
  const stato = await rpc(s, "stato_invito_tester", { p_impronta: impronta });
  if (stato === undefined) return risposta(200, { ok: false, motivo: "generico" });
  if (stato !== "valido") {
    const motivo = { usato: "invito_usato", scaduto: "invito_scaduto" }[stato] || "invito_assente";
    return risposta(200, { ok: false, motivo });
  }
  // Riserva atomica: tra due schede insieme ne passa una sola.
  const riservato = await rpc(s, "riserva_invito_tester", { p_impronta: impronta });
  if (riservato === undefined) return risposta(200, { ok: false, motivo: "generico" });
  if (riservato !== true) return risposta(200, { ok: false, motivo: "invito_usato" });
  let crea;
  try {
    crea = await creaAccount(s, { email, email_confirm: true, app_metadata: { tester_invito: true } });
  } catch {
    crea = null;
  }
  const id = crea && crea.ok ? await crea.json().then((d) => d && d.id).catch(() => null) : null;
  if (!id) {
    await rpc(s, "rilascia_invito_tester", { p_impronta: impronta });
    return risposta(200, { ok: false, motivo: crea && crea.status === 422 ? "email_esistente" : "generico" });
  }
  const legato = await rpc(s, "conferma_invito_tester", { p_impronta: impronta, p_utente: id });
  if (legato !== true) return risposta(200, { ok: false, motivo: "generico" });
  return await mandaEmail(s, email, nostra);
}

function creaAccount(s, dati) {
  return entro(ATTESA_SUPABASE_MS, s.f(`${s.base}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: s.servizio, authorization: `Bearer ${s.servizio}`, "content-type": "application/json" },
    body: JSON.stringify(dati),
  }));
}

// 2. Email con link e codice di 6 cifre; il link riporta all'app. Senza creare account (create_user: false).
async function mandaEmail(s, email, nostra) {
  const ritorno = encodeURIComponent(nostra + "/app/");
  const otp = await entro(ATTESA_SUPABASE_MS, s.f(`${s.base}/auth/v1/otp?redirect_to=${ritorno}`, {
    method: "POST",
    headers: { apikey: s.anon, "content-type": "application/json" },
    body: JSON.stringify({ email, create_user: false }),
  }));
  if (otp.status === 429) return risposta(200, { ok: false, motivo: "troppe" });
  if (!otp.ok) return risposta(200, { ok: false, motivo: "generico" });
  // Nuova email = nuovo codice: si azzerano i codici sbagliati (#2 v1.2, worker/codice_accesso.js).
  await rpc(s, "azzera_codici_sbagliati", { p_impronta: await improntaEmail(email) });
  return risposta(200, { ok: true });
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
      console.error(`accesso: ${nome} risposta ${r.status}`);
      return undefined;
    }
    return await r.json();
  } catch (e) {
    console.error(`accesso: ${nome} errore`, e && e.name);
    return undefined;
  }
}

// Passo 2. Con «tester», prima di ogni API dell'app (tranne /app/api/accesso): chi è lo dice Supabase leggendo il token.
// Restituisce null se la persona è in elenco (l'API può rispondere), altrimenti la risposta da dare subito.
// Se Supabase non risponde non si passa mai: 503.
export async function cancelloTester(request, env, f = fetch) {
  const token = (request.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9._-]{20,4096})$/);
  if (!token) return risposta(401, { ok: false, motivo: "accesso" });
  const base = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const servizio = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!URL_SUPABASE.test(base) || !servizio) return risposta(503, { ok: false, motivo: "generico" });
  let persona;
  try {
    const chi = await entro(ATTESA_SUPABASE_MS, f(`${base}/auth/v1/user`, { headers: { apikey: servizio, authorization: `Bearer ${token[1]}` } }));
    if (chi.status === 401 || chi.status === 403) return risposta(401, { ok: false, motivo: "accesso" });
    if (!chi.ok) return risposta(503, { ok: false, motivo: "generico" });
    persona = await chi.json();
  } catch {
    return risposta(503, { ok: false, motivo: "generico" });
  }
  return personaAmmessa(env, persona) ? null : risposta(403, { ok: false, motivo: "non_aperto" });
}
