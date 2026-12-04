// Incontro dopo il doppio sì (issue #6, spec v1 del CPO del 3/11, punti 2 e 3). Passo 2c, linea «sviluppatore-b».
//   POST /app/api/incontro  { azione: "proponi", porta, orario (ISO), locale | luogo }  → proponi_incontro
//        «Proponi quando e dove» e «Propongo un'altra data»: esito «proposto» o «controproposto»
//   POST /app/api/incontro  { azione: "rispondi", porta, risposta: "accetto" | "annulla" } → rispondi_incontro
//        esito «confermato» o «annullato»
//   POST /app/api/incontro  { azione: "checkin", porta }                              → checkin_incontro
//        «Sono qui»: esito «sono_qui» (si aspetta l'altro) o «avvenuto» (segnale pronto, caparre sbloccate) (passo 2g)
//   GET  /app/api/incontro?porta=<id>                                                → stato_incontro
//        { ok: true, incontro: { stato, scadenza, orario, locale, luogo, proposta_mia, proposta_scade,
//          controproposte_rimaste, azioni, ritardo_minuti, esito,
//          checkin_mio, checkin_altro, checkin_da, checkin_fino, segnale, disdetta } }  (passi 2d, 2h e 2q)
//   POST /app/api/incontro  { azione: "disdici", porta }                              → disdici_incontro
//        «Disdici» (spec v1.1, passo 2m): esito «disdetto» (da fissare) o «disdetto_tardi» (buca di chi disdice)
//   POST /app/api/incontro  { azione: "annulla", porta }                              → annulla_incontro
//        «Annulla l'incontro» (passo 2o): esito «annullato», crediti a entrambi, poi nessuna proposta
//   POST /app/api/incontro  { azione: "ritardo", porta, minuti: 15 | 30 }             → ritardo_incontro
//        «Arrivo in ritardo» (spec v1, casi limite): una volta sola, sposta la finestra del check-in; nello stato
//        «ritardo_mio» solo sì/no.
//   POST /app/api/incontro  { azione: "cambia_luogo", porta, locale | luogo }       → cambia_luogo
//   POST /app/api/incontro  { azione: "rispondi_cambio", porta, risposta: "accetto" | "rifiuto" } → rispondi_cambio_luogo
//        «Cambia luogo» (spec v1, casi limite): fino a 1 ora prima, con conferma dell'altra persona; nello stato
//        «cambio_luogo» { mio, locale, luogo, scade } | null, mai chi l'ha chiesto (ripulito da soloCambioLuogo).
//   POST /app/api/incontro  { azione: "avvisa_qui", porta }                          → avvisa_sono_qui
//        «Avvisa <nome> che sei qui» (spec v1 punto 6): dopo 15 minuti di attesa, una volta sola; nello stato
//        «avviso_qui_da» (orario o null) e «avvisato_mio» / «avvisato_altro» solo sì/no.
//   POST /app/api/incontro  { azione: "valuta", porta, presentato, foto_sue, come_in_chiamata, sicuro } → valuta_incontro
//        Valutazione D20 (passo 3c): esito «grazie» o «racconta» (con «No» alla sicurezza: proporre la segnalazione, #7)
//   POST /app/api/incontro  { azione: "racconta", porta, testo }                     → racconta_valutazione
//        «Sì, racconto» (passo 3h): il racconto (1-1000 caratteri) va nella segnalazione da 1 ora già partita; «raccontato»
//   GET  /app/api/incontro?riepilogo=1                                              → riepilogo_valutazioni
//        Passo 3i (D20): { ok: true, riepilogo: { valutati, bollini, no_ricevuti } } della persona del token, alla
//        cieca; mai la singola valutazione né la domanda sulla sicurezza (ripulito da soloRiepilogo).
//   GET  /app/api/incontro?elenco=1                                                 → miei_incontri
//        Passo 3l: { ok: true, incontri: [{ porta, nome, stato, scadenza, orario, esito }] } della persona del token,
//        per raggiungere dalla home la schermata «Il vostro incontro» (ripulito da soloIncontroElenco).
//   POST /app/api/incontro  { azione: "contesta", domanda, testo }                  → contesta_no
//        «Contesta» un «No» ricevuto (spec v1.3 punto 2): testo 10-500 caratteri; esito «inviata» o «nessun_no»
//        (già contestato, oltre 14 giorni o nessun «No» visibile). Senza porta: chi ha risposto non si nomina mai.
//   GET  /app/api/incontro?contestazioni=1                                          → stato_contestazioni_no
//        { ok: true, contestazioni: { <domanda>: { contestabile, stato } } }, mai id, nomi o date (soloContestazioni).
//   GET  /app/api/incontro?controllo_foto=1                                         → controllo_foto
//   GET  /app/api/incontro?esito_foto=1                                             → esito_controllo_foto
//   POST /app/api/incontro { azione: "esito_foto_visto" }                           → esito_controllo_foto_visto
//        #6 v1.5 «Foto non sue»: { ok: true, controllo: { attivo: false } | { attivo: true, scaduto } } della persona
//        del token. Mai la data (direbbe quando è arrivato il secondo «No»), mai chi né quale incontro.
//   Passo 2u (D143 B): il GET aggiunge a «incontro» locali [{ id, nome, indirizzo, tipo, fascia, da_verificare }] (quelli
//   che chi legge può proporre) e locale_scelto { nome, indirizzo, da_verificare } | null, da locali_incontro. Se quella
//   lettura non va, l'incontro si legge lo stesso, senza locali.
// Chi propone o risponde lo dice SOLO il token, mai il corpo. Le regole (orari 10:00–23:00 di Roma ogni 30 minuti da
// domani alla scadenza, un solo luogo, 3 controproposte, 48 ore, scadenza, crediti) le applica il database: qui solo
// la forma dei dati. Spento finché ACCESSO_APP non vale «si». Nei log solo nomi delle funzioni e codici, mai dati.
import { risposta, chiEDavvero, leggiCorpo } from "./supporto_api.js";
import { controllaRisposte, VALUTAZIONE } from "../api/valutazione.js";
import { INCONTRO } from "../api/incontro.js";

export const PERCORSO_INCONTRO = "/app/api/incontro";
const CORPO_MASSIMO = 8 * 1024; // passo 3h: il racconto arriva a 1000 caratteri, anche di 4 byte
const ATTESA_SUPABASE_MS = 1500;
const TESTO_MASSIMO = 200; // il database ammette 80 caratteri: qui si scarta solo ciò che è chiaramente sbagliato
const RACCONTO_MASSIMO = 1000; // come il modulo di segnalazione e il database (racconta_valutazione)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const URL_SUPABASE = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const RISPOSTE = ["accetto", "annulla"];
const RISPOSTE_CAMBIO = ["accetto", "rifiuto"]; // «Cambia luogo»: la risposta dell'altra persona
const RIUSCITI = { proponi_incontro: ["proposto", "controproposto"], rispondi_incontro: ["confermato", "annullato"],
  checkin_incontro: ["sono_qui", "avvenuto"],
  // Passo 2m (spec v1.1): «Disdici» → «disdetto» (torna da fissare) o «disdetto_tardi» (buca di chi disdice).
  disdici_incontro: ["disdetto", "disdetto_tardi"],
  // Passo 2o (spec v1.1): «Annulla l'incontro» da «da fissare» o con una proposta in corso → crediti a entrambi.
  annulla_incontro: ["annullato"],
  // Passo 3c (D20): valutazione dopo l'incontro avvenuto.
  valuta_incontro: ["grazie", "racconta"],
  // Passo 3h: «Sì, racconto» dopo «No» alla sicurezza.
  racconta_valutazione: ["raccontato"],
  // Spec v1.3 punto 2: «Contesta» un «No».
  contesta_no: ["inviata"],
  // Spec v1, casi limite: «Arrivo in ritardo» (+15 o +30 minuti, una volta sola).
  ritardo_incontro: ["ritardo"],
  // Spec v1: «Ero lì» e «Non riesco a fare il check-in» (contestazione della buca).
  contesta_buca: ["inviata"],
  // Spec v1, casi limite: «Cambia luogo» con conferma dell'altra persona.
  cambia_luogo: ["proposto"],
  rispondi_cambio_luogo: ["cambiato", "rifiutato"],
  // Spec v1 punto 6: «Avvisa <nome> che sei qui».
  avvisa_sono_qui: ["avvisato"] };
const RIFIUTI = {
  proponi_incontro: ["orario_non_valido", "prima_di_domani", "fuori_orario", "non_sul_passo", "dopo_la_scadenza",
    "luogo_non_valido", "attendi_risposta", "controproposte_finite", "gia_confermato", "incontro_chiuso", "incontro_scaduto"],
  rispondi_incontro: ["nessuna_proposta", "proposta_scaduta", "non_puoi_rispondere", "orario_passato", "incontro_chiuso",
    "incontro_scaduto"],
  checkin_incontro: ["troppo_presto", "troppo_tardi", "non_confermato", "gia_fatto", "incontro_chiuso"],
  disdici_incontro: ["non_confermato", "troppo_tardi", "incontro_chiuso", "incontro_scaduto"],
  annulla_incontro: ["gia_confermato", "incontro_chiuso", "incontro_scaduto"],
  valuta_incontro: ["non_avvenuto", "chiusa", "gia_fatta", "risposta_non_valida"],
  racconta_valutazione: ["testo_non_valido", "nessuna_segnalazione", "gia_raccontato"],
  contesta_no: ["testo_non_valido", "domanda_non_valida", "nessun_no"],
  ritardo_incontro: ["non_confermato", "incontro_chiuso", "ritardo_non_valido", "ritardo_gia_usato", "gia_fatto", "troppo_tardi"],
  contesta_buca: ["testo_non_valido", "non_contestabile", "gia_inviata"],
  cambia_luogo: ["non_confermato", "incontro_chiuso", "troppo_tardi", "luogo_non_valido", "stesso_luogo", "attendi_risposta",
    "rispondi_prima"],
  rispondi_cambio_luogo: ["nessun_cambio", "non_puoi_rispondere", "troppo_tardi", "non_confermato", "incontro_chiuso"],
  avvisa_sono_qui: ["non_confermato", "incontro_chiuso", "non_ancora_qui", "gia_arrivato", "troppo_presto", "gia_avvisato",
    "troppo_tardi"],
};
const NON_TROVATO = ["non_nella_porta", "nessun_incontro"];
// Campi dello stato che arrivano al telefono: solo questi, anche se il database ne mandasse altri.
const CAMPI_STATO = ["stato", "scadenza", "orario", "locale", "luogo", "proposta_mia", "proposta_scade",
  "controproposte_rimaste", "azioni", "ritardo_minuti", "esito",
  // Passo 2h: check-in «Sono qui» (solo sì/no, mai orari esatti dell'altro), finestra e segnale dopo i due check-in.
  "checkin_mio", "checkin_altro", "checkin_da", "checkin_fino", "segnale",
  // Passo 2q (spec v1.1): disdetta in tempo { mia, il, orario }, ripulita da soloDisdetta.
  "disdetta"];
const STATI = ["da_fissare", "proposto", "confermato", "concluso"];
const dati = () => risposta(400, { ok: false, motivo: "dati" });
const riprova = () => risposta(503, { ok: false, motivo: "riprova" });

function entro(ms, promessa) {
  let timer;
  return Promise.race([promessa, new Promise((_, no) => { timer = setTimeout(() => no(new Error("tempo scaduto")), ms); })])
    .finally(() => clearTimeout(timer));
}

function server(env) {
  const base = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const chiave = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return URL_SUPABASE.test(base) && chiave ? { base, chiave } : null;
}

async function rpc(s, nome, argomenti, f) {
  try {
    const r = await entro(ATTESA_SUPABASE_MS, f(`${s.base}/rest/v1/rpc/${nome}`, {
      method: "POST",
      headers: { apikey: s.chiave, authorization: `Bearer ${s.chiave}`, "content-type": "application/json" },
      body: JSON.stringify(argomenti),
    }));
    if (!r.ok) {
      console.error(`incontro: ${nome} risposta ${r.status}`);
      return undefined;
    }
    return await r.json();
  } catch (e) {
    console.error(`incontro: ${nome} errore`, e && e.name);
    return undefined;
  }
}

// Esito del database → risposta al telefono. Un esito che non conosciamo è un guasto: «riprova», mai un successo.
async function esegui(s, nome, argomenti, f) {
  const esito = await rpc(s, nome, argomenti, f);
  if (RIUSCITI[nome].includes(esito)) return risposta(200, { ok: true, esito });
  if (RIFIUTI[nome].includes(esito)) return risposta(200, { ok: false, motivo: esito });
  if (NON_TROVATO.includes(esito)) return risposta(404, { ok: false, motivo: "non_trovato" });
  if (esito !== undefined) console.error(`incontro: ${nome} esito sconosciuto`);
  return riprova();
}

// Testo facoltativo: assente → null; stringa non troppo lunga → così com'è (gli spazi li toglie il database); altro → errore.
function testo(x) {
  if (x === undefined || x === null) return { valore: null };
  if (typeof x !== "string" || x.length > TESTO_MASSIMO) return { errore: true };
  return { valore: x };
}

export async function incontroApi(request, env, f = fetch) {
  if (new URL(request.url).pathname !== PERCORSO_INCONTRO) return risposta(404, { ok: false, motivo: "non_trovato" });
  if (String(env.ACCESSO_APP || "").trim() !== "si") return risposta(404, { ok: false, motivo: "spento" });
  if (request.method !== "POST" && request.method !== "GET") return risposta(405, { ok: false, motivo: "metodo" }, { allow: "GET, POST" });
  if (await troppeRichieste(request, env)) return risposta(429, { ok: false, motivo: "troppe" });
  const s = server(env);
  if (!s) return riprova();
  const chi = await chiEDavvero(request, env, f);
  if (chi.errore) return chi.errore;
  if (request.method === "GET" && new URL(request.url).searchParams.get("riepilogo") === "1") return riepilogo(s, chi, f);
  if (request.method === "GET" && new URL(request.url).searchParams.get("elenco") === "1") return elenco(s, chi, f);
  if (request.method === "GET" && new URL(request.url).searchParams.get("contestazioni") === "1") return contestazioni(s, chi, f);
  if (request.method === "GET" && new URL(request.url).searchParams.get("buca") === "1") return statoBuca(s, request, chi, f);
  if (request.method === "GET" && new URL(request.url).searchParams.get("controllo_foto") === "1") return controlloFoto(s, chi, f);
  if (request.method === "GET" && new URL(request.url).searchParams.get("esito_foto") === "1") return esitoFoto(s, chi, f);
  if (request.method === "GET") return stato(s, request, chi, f);

  const corpo = await leggiCorpo(request, CORPO_MASSIMO);
  if (corpo.errore) return corpo.errore;
  const { azione, porta } = corpo.dati || {};
  if (azione === "contesta") return contesta(s, chi, corpo.dati, f);
  if (azione === "esito_foto_visto") return esitoFotoVisto(s, chi, f);
  if (!UUID.test(String(porta || ""))) return dati();

  if (azione === "proponi") {
    const { orario } = corpo.dati;
    if (typeof orario !== "string" || !ISO.test(orario) || !Number.isFinite(Date.parse(orario))) return dati();
    const locale = testo(corpo.dati.locale);
    const luogo = testo(corpo.dati.luogo);
    if (locale.errore || luogo.errore) return dati();
    return esegui(s, "proponi_incontro",
      { p_porta: porta, p_persona: chi.id, p_orario: new Date(Date.parse(orario)).toISOString(), p_locale: locale.valore, p_luogo: luogo.valore }, f);
  }
  if (azione === "rispondi") {
    const { risposta: scelta } = corpo.dati;
    if (!RISPOSTE.includes(scelta)) return dati();
    return esegui(s, "rispondi_incontro", { p_porta: porta, p_persona: chi.id, p_risposta: scelta }, f);
  }
  if (azione === "checkin") return esegui(s, "checkin_incontro", { p_porta: porta, p_persona: chi.id }, f);
  if (azione === "disdici") return esegui(s, "disdici_incontro", { p_porta: porta, p_persona: chi.id }, f);
  if (azione === "annulla") return esegui(s, "annulla_incontro", { p_porta: porta, p_persona: chi.id }, f);
  if (azione === "ritardo") {
    const { minuti } = corpo.dati;
    if (!INCONTRO.ritardi.includes(minuti)) return dati();
    return esegui(s, "ritardo_incontro", { p_porta: porta, p_persona: chi.id, p_minuti: minuti }, f);
  }
  if (azione === "valuta") {
    const v = controllaRisposte(corpo.dati);
    if (!v.ok) return dati();
    return esegui(s, "valuta_incontro", { p_porta: porta, p_persona: chi.id, p_presentato: v.risposte.presentato,
      p_foto_sue: v.risposte.foto_sue, p_come_in_chiamata: v.risposte.come_in_chiamata, p_sicuro: v.risposte.sicuro }, f);
  }
  if (azione === "cambia_luogo") {
    const locale = testo(corpo.dati.locale);
    const luogo = testo(corpo.dati.luogo);
    if (locale.errore || luogo.errore) return dati();
    return esegui(s, "cambia_luogo", { p_porta: porta, p_persona: chi.id, p_locale: locale.valore, p_luogo: luogo.valore }, f);
  }
  if (azione === "rispondi_cambio") {
    const { risposta: scelta } = corpo.dati;
    if (!RISPOSTE_CAMBIO.includes(scelta)) return dati();
    return esegui(s, "rispondi_cambio_luogo", { p_porta: porta, p_persona: chi.id, p_risposta: scelta }, f);
  }
  if (azione === "avvisa_qui") return esegui(s, "avvisa_sono_qui", { p_porta: porta, p_persona: chi.id }, f);
  if (azione === "contesta_buca") return contestaBuca(s, chi, porta, corpo.dati.testo, f);
  if (azione === "racconta") {
    const t = corpo.dati.testo;
    if (typeof t !== "string" || !t.trim() || [...t].length > RACCONTO_MASSIMO) return dati();
    return esegui(s, "racconta_valutazione", { p_porta: porta, p_persona: chi.id, p_testo: t }, f);
  }
  return dati();
}

// Disdetta nello stato (passo 2q): solo «mia» sì/no e due orari, mai chi ha disdetto. Forma diversa → null.
const orarioONull = (v) => v === null || (typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)));
const TIPI_LOCALE = ["bar", "wine bar", "caffè", "bistrot", "cocktail bar", "enoteca"];
const LOCALI_MASSIMI = 40;
const breve = (v, max) => typeof v === "string" && v.length >= 1 && v.length <= max;
function soloLocale(l) {
  if (!l || typeof l !== "object" || Array.isArray(l) || !UUID.test(String(l.id)) || !breve(l.nome, 80)
    || !breve(l.indirizzo, 120) || !TIPI_LOCALE.includes(l.tipo) || typeof l.da_verificare !== "boolean"
    || !(l.fascia === null || l.fascia === undefined || breve(l.fascia, 40))) return null;
  return { id: l.id, nome: l.nome, indirizzo: l.indirizzo, tipo: l.tipo, fascia: l.fascia ?? null, da_verificare: l.da_verificare };
}
function soloScelto(l) {
  if (!l || typeof l !== "object" || !breve(l.nome, 80) || !breve(l.indirizzo, 120) || typeof l.da_verificare !== "boolean") return null;
  return { nome: l.nome, indirizzo: l.indirizzo, da_verificare: l.da_verificare };
}
function soloLocali(r) {
  const elenco = r && typeof r === "object" && Array.isArray(r.locali) ? r.locali.map(soloLocale).filter(Boolean).slice(0, LOCALI_MASSIMI) : [];
  return { locali: elenco, locale_scelto: r && typeof r === "object" ? soloScelto(r.scelto) : null };
}
function soloDisdetta(d) {
  if (!d || typeof d !== "object" || Array.isArray(d) || typeof d.mia !== "boolean") return null;
  const il = d.il ?? null;
  const orario = d.orario ?? null;
  if (!orarioONull(il) || !orarioONull(orario)) return null;
  return { mia: d.mia, il, orario };
}

// Richiesta di «Cambia luogo» nello stato: solo «mio» sì/no, un luogo (locale o scritto, max 80) e la scadenza della
// conferma; mai chi l'ha chiesta. Forma diversa → null.
function soloCambioLuogo(c) {
  if (!c || typeof c !== "object" || Array.isArray(c) || typeof c.mio !== "boolean") return null;
  const locale = c.locale ?? null;
  const luogo = c.luogo ?? null;
  if ((locale === null) === (luogo === null) || ![locale, luogo].every((v) => v === null || breve(v, 80))) return null;
  if (typeof c.scade !== "string" || c.scade.length > 40 || Number.isNaN(Date.parse(c.scade))) return null;
  return { mio: c.mio, locale, luogo, scade: c.scade };
}

// Stato dell'incontro per la persona del token. Un errore noto → 404 senza dire perché; una risposta di forma
// sconosciuta è un guasto → «riprova».
async function stato(s, request, chi, f) {
  const porta = new URL(request.url).searchParams.get("porta") || "";
  if (!UUID.test(porta)) return dati();
  const r = await rpc(s, "stato_incontro", { p_porta: porta, p_persona: chi.id }, f);
  if (r && typeof r === "object" && NON_TROVATO.includes(r.errore)) return risposta(404, { ok: false, motivo: "non_trovato" });
  if (!r || typeof r !== "object" || !STATI.includes(r.stato) || !Array.isArray(r.azioni)) {
    if (r !== undefined) console.error("incontro: stato_incontro forma sconosciuta");
    return riprova();
  }
  const incontro = Object.fromEntries(CAMPI_STATO.map((k) => [k, r[k] ?? null]));
  incontro.disdetta = soloDisdetta(r.disdetta);
  incontro.ritardo_mio = r.ritardo_mio === true; // solo sì/no, mai chi ha dichiarato il ritardo
  incontro.cambio_luogo = soloCambioLuogo(r.cambio_luogo); // «Cambia luogo»: mai chi l'ha chiesto
  // «Avvisa <nome> che sei qui»: un orario (o null) e due sì/no, mai chi ha avvisato.
  incontro.avviso_qui_da = typeof r.avviso_qui_da === "string" && orarioONull(r.avviso_qui_da) ? r.avviso_qui_da : null;
  incontro.avvisato_mio = r.avvisato_mio === true;
  incontro.avvisato_altro = r.avvisato_altro === true;
  Object.assign(incontro, soloLocali(await rpc(s, "locali_incontro", { p_porta: porta, p_persona: chi.id }, f)));
  return risposta(200, { ok: true, incontro });
}

// Riepilogo alla cieca (passo 3i): solo i tre campi previsti; bollini solo dal terzo incontro valutato; «no» solo
// sulle tre domande dei fatti, mai sulla sicurezza. Forma sconosciuta → guasto («riprova»), mai un riepilogo inventato.
const DOMANDE = VALUTAZIONE.domande.map((d) => d.id);
const intero = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
function soloRiepilogo(r) {
  if (!r || typeof r !== "object" || Array.isArray(r) || !intero(r.valutati, 100000) || !Array.isArray(r.no_ricevuti)) return null;
  let bollini = null;
  if (r.valutati >= VALUTAZIONE.bolliniDopo && r.bollini !== null && r.bollini !== undefined) {
    if (typeof r.bollini !== "object" || !DOMANDE.every((d) => intero(r.bollini[d], r.valutati))) return null;
    bollini = Object.fromEntries(DOMANDE.map((d) => [d, r.bollini[d]]));
  }
  return { valutati: r.valutati, bollini, no_ricevuti: DOMANDE.filter((d) => r.no_ricevuti.includes(d)) };
}
async function riepilogo(s, chi, f) {
  const r = soloRiepilogo(await rpc(s, "riepilogo_valutazioni", { p_persona: chi.id }, f));
  if (!r) return riprova();
  return risposta(200, { ok: true, riepilogo: r });
}

// Elenco degli incontri (passo 3l): solo sette campi (il luogo solo se confermato, D157 A); righe di forma sbagliata si scartano, una risposta che non è un
// elenco è un guasto («riprova»).
const ESITI = ["avvenuto", "buca_a", "buca_b", "disdetto", "scaduto", "nessun_checkin", "contestato", "in_revisione", "annullato"];
function soloIncontroElenco(x) {
  if (!x || typeof x !== "object" || !UUID.test(String(x.porta)) || !STATI.includes(x.stato)) return null;
  if (typeof x.scadenza !== "string" || !orarioONull(x.scadenza) || !orarioONull(x.orario ?? null)) return null;
  const esito = x.esito ?? null;
  if (esito !== null && !ESITI.includes(esito)) return null;
  // D157 A (30/11): il luogo serve alla riga del promemoria nella home; solo per l'incontro confermato.
  const luogo = x.stato === "confermato" && breve(x.luogo, 120) ? x.luogo : null;
  // D159 (1/12, avvisi ad app aperta): solo per l'incontro confermato e aperto, solo ciò che ha fatto l'altra persona.
  const aperto = x.stato === "confermato" && esito === null;
  const avvisato_altro = aperto && x.avvisato_altro === true;
  const ritardo_altro = aperto && [15, 30].includes(x.ritardo_altro) ? x.ritardo_altro : 0;
  return { porta: x.porta, nome: breve(x.nome, 40) ? x.nome : null, stato: x.stato, scadenza: x.scadenza, orario: x.orario ?? null, esito, luogo,
    avvisato_altro, ritardo_altro };
}
async function elenco(s, chi, f) {
  const r = await rpc(s, "miei_incontri", { p_persona: chi.id }, f);
  if (!Array.isArray(r)) return riprova();
  return risposta(200, { ok: true, incontri: r.map(soloIncontroElenco).filter(Boolean).slice(0, 50) });
}

// Limite di frequenza: stesso binding gratuito delle altre richieste (LIMITE_PROVINCIA), chiave a parte. L'IP serve
// solo a contare in memoria, mai salvato.
async function troppeRichieste(request, env) {
  if (!env.LIMITE_PROVINCIA) return false;
  try {
    const { success } = await env.LIMITE_PROVINCIA.limit({ key: "incontro:" + (request.headers.get("cf-connecting-ip") || "sconosciuto") });
    return !success;
  } catch {
    return false;
  }
}

// «Contesta» un «No» (spec v1.3 punto 2): solo le tre domande dei fatti; testo 10-500 caratteri senza gli spazi ai
// lati (come il database, che lo ricontrolla). Il testo non va mai nei log.
const CONTESTA_MIN = 10;
const CONTESTA_MAX = 500;
async function contesta(s, chi, d, f) {
  if (!DOMANDE.includes(d.domanda) || typeof d.testo !== "string") return dati();
  const lunghezza = [...d.testo.trim()].length;
  if (lunghezza < CONTESTA_MIN || lunghezza > CONTESTA_MAX) return risposta(200, { ok: false, motivo: "testo_non_valido" });
  return esegui(s, "contesta_no", { p_persona: chi.id, p_domanda: d.domanda, p_testo: d.testo }, f);
}

// Stato delle contestazioni: per ognuna delle tre domande solo { contestabile, stato }; righe di forma sbagliata si
// scartano, una risposta che non è un oggetto è un guasto («riprova»).
const STATI_CONTESTAZIONE = ["in_attesa", "accolta", "respinta"];
function soloContestazioni(r) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  const fuori = {};
  for (const d of DOMANDE) {
    const x = r[d];
    if (!x || typeof x !== "object" || typeof x.contestabile !== "boolean") continue;
    const stato = x.stato ?? null;
    if (stato !== null && !STATI_CONTESTAZIONE.includes(stato)) continue;
    fuori[d] = { contestabile: x.contestabile, stato };
  }
  return fuori;
}
async function contestazioni(s, chi, f) {
  const r = soloContestazioni(await rpc(s, "stato_contestazioni_no", { p_persona: chi.id }, f));
  if (!r) return riprova();
  return risposta(200, { ok: true, contestazioni: r });
}

// «Ero lì» / «Non riesco a fare il check-in» (spec v1, linea B, passo 2): testo 10-500 caratteri senza gli spazi ai lati,
// come contesta_buca nel database, che lo ricontrolla insieme a chi può contestare e quando. Il testo non va nei log.
async function contestaBuca(s, chi, porta, t, f) {
  if (typeof t !== "string") return dati();
  const lunghezza = [...t.trim()].length;
  if (lunghezza < CONTESTA_MIN || lunghezza > CONTESTA_MAX) return risposta(200, { ok: false, motivo: "testo_non_valido" });
  return esegui(s, "contesta_buca", { p_porta: porta, p_persona: chi.id, p_testo: t }, f);
}

// Stato della contestazione della buca: solo { contestabile, stato }; null del database (non nella porta) → 404;
// qualunque altra forma è un guasto («riprova»).
async function statoBuca(s, request, chi, f) {
  const porta = new URL(request.url).searchParams.get("porta") || "";
  if (!UUID.test(porta)) return dati();
  const r = await rpc(s, "stato_contestazione_buca", { p_porta: porta, p_persona: chi.id }, f);
  if (r === null) return risposta(404, { ok: false, motivo: "non_trovato" });
  const stato = r && typeof r === "object" && !Array.isArray(r) ? r.stato ?? null : undefined;
  if (stato === undefined || typeof r.contestabile !== "boolean" || !(stato === null || STATI_CONTESTAZIONE.includes(stato))) {
    if (r !== undefined) console.error("incontro: stato_contestazione_buca forma sconosciuta");
    return riprova();
  }
  return risposta(200, { ok: true, contestazione: { contestabile: r.contestabile, stato } });
}

// #6 v1.5 «Foto non sue»: lo stato del proprio controllo. Il database dà { attivo, scade_il }; al telefono arriva solo
// se è attivo e se il tempo consigliato (7 giorni) è passato. Forma sconosciuta → «riprova», mai «nessun controllo».
async function controlloFoto(s, chi, f) {
  const r = await rpc(s, "controllo_foto", { p_persona: chi.id }, f);
  if (r && typeof r === "object" && !Array.isArray(r)) {
    if (r.attivo === false) return risposta(200, { ok: true, controllo: { attivo: false } });
    const scade = r.attivo === true && typeof r.scade_il === "string" ? Date.parse(r.scade_il) : NaN;
    if (Number.isFinite(scade)) return risposta(200, { ok: true, controllo: { attivo: true, scaduto: scade <= Date.now() } });
  }
  if (r !== undefined) console.error("incontro: controllo_foto forma sconosciuta");
  return riprova();
}

// #6 v1.5 punto 5: l'esito «Verificata», una volta sola (riga in cima all'app, D159 A). Solo 'verificata' o null.
async function esitoFoto(s, chi, f) {
  const r = await rpc(s, "esito_controllo_foto", { p_persona: chi.id }, f);
  if (r === null || r === "verificata") return risposta(200, { ok: true, esito: r });
  if (r !== undefined) console.error("incontro: esito_controllo_foto forma sconosciuta");
  return riprova();
}

// «Ho capito»: l'esito non torna più. Sempre e solo per la persona del token.
async function esitoFotoVisto(s, chi, f) {
  const r = await rpc(s, "esito_controllo_foto_visto", { p_persona: chi.id }, f);
  if (Number.isInteger(r) && r >= 0) return risposta(200, { ok: true });
  if (r !== undefined) console.error("incontro: esito_controllo_foto_visto forma sconosciuta");
  return riprova();
}
