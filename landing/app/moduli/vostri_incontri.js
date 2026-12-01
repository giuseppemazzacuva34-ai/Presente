// «I vostri incontri» nella home (issue #6, spec v1 del CPO del 3/11, punto 1 «Vi incontrate»). Passo 3m della linea
// «sviluppatore-b».
// Legge GET /app/api/incontro?elenco=1 (worker/incontro_api.js → miei_incontri, passi 3k-3l): chi chiede lo dice solo
// il token. Arrivano solo { porta, nome, stato, scadenza, orario, esito }: qui diventano righe brevi con il pulsante che
// apre «Il vostro incontro» (incontro.js). Mai email o numeri; il luogo solo dell'incontro confermato, per il promemoria (D157 A). Niente salvataggi locali, niente log.
// Il modulo non tocca la pagina: la home lo disegna con vistaVostriIncontri.

import { promemoriaDovuto } from "./promemoria_incontro.js"; // D157 A: la riga del promemoria (#6 spec v1, passo 5)
import { TESTI_AVVISO } from "./avvisa_qui.js"; // D159: «<nome> ti ha avvisato: è già lì e ti aspetta.»

const PERCORSO = "/app/api/incontro?elenco=1";
const IN_CORSO = ["confermato", "proposto", "da_fissare"]; // ordine nella home: prima quello già fissato

export const TESTI_VOSTRI_INCONTRI = Object.freeze({
  // Provvisori, da rivedere con «contenuti».
  titolo: "I vostri incontri",
  con: "Con <nome>",
  altraPersona: "l'altra persona",
  daFissare: "Da fissare entro <giorno>",
  daFissareSenzaData: "Da fissare",
  proposto: "C'è una proposta in corso",
  confermato: "Ci vediamo <giorno> alle <ora>",
  confermatoSenzaOra: "Incontro confermato",
  avvenuto: "Vi siete visti: com'è andata?",
  apri: "Apri",
  // D159: uguale a TESTI_INCONTRO.ritardoAltro di incontro.js (un test controlla che restino uguali).
  ritardoAltro: "<nome> arriva con <n> minuti di ritardo.",
});
const T = TESTI_VOSTRI_INCONTRI;

const GIORNO = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long" });
const ORARIO = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const data = (x) => { if (typeof x !== "string") return null; const d = new Date(x); return Number.isFinite(d.getTime()) ? d : null; };

function testo(x) {
  if (x.stato === "confermato") {
    const o = data(x.orario);
    return o ? T.confermato.replace("<giorno>", GIORNO.format(o)).replace("<ora>", ORARIO.format(o)) : T.confermatoSenzaOra;
  }
  if (x.stato === "proposto") return T.proposto;
  if (x.stato === "da_fissare") {
    const s = data(x.scadenza);
    return s ? T.daFissare.replace("<giorno>", GIORNO.format(s)) : T.daFissareSenzaData;
  }
  return T.avvenuto; // solo concluso con esito «avvenuto» arriva qui
}

// Elenco dal Worker → righe per la home. In corso per primi (confermato, proposto, da fissare), poi gli avvenuti
// (da lì si apre la valutazione); scaduti e annullati non compaiono. Dati strani → nessuna riga.
export function righeVostriIncontri(incontri) {
  if (!Array.isArray(incontri)) return [];
  const buoni = incontri.filter((x) => x && typeof x === "object" && UUID.test(String(x.porta))
    && (IN_CORSO.includes(x.stato) || (x.stato === "concluso" && x.esito === "avvenuto")));
  const posto = (x) => (IN_CORSO.includes(x.stato) ? IN_CORSO.indexOf(x.stato) : IN_CORSO.length);
  return buoni
    .map((x, i) => ({ x, i }))
    .sort((a, b) => posto(a.x) - posto(b.x) || a.i - b.i)
    .map(({ x }) => {
      const nome = typeof x.nome === "string" && x.nome.trim() ? x.nome.trim() : null;
      return { porta: x.porta, nome, titolo: T.con.replace("<nome>", nome || T.altraPersona), testo: testo(x), apri: T.apri };
    });
}

// D157 A (Giuseppe, 30/11): per la riga del promemoria servono nome, orario e luogo; solo degli incontri confermati
// (il Worker manda il luogo solo per quelli). Restano in memoria, come le righe.
export function datiPromemoria(incontri) {
  if (!Array.isArray(incontri)) return [];
  return incontri.filter((x) => x && typeof x === "object" && x.stato === "confermato" && !x.esito
    && typeof x.nome === "string" && typeof x.orario === "string" && typeof x.luogo === "string")
    .map((x) => ({ nome: x.nome, orario: x.orario, luogo: x.luogo }));
}

// D159 (proposta A del CTO, 1/12): avvisi ad app aperta. Per gli incontri confermati e aperti, cosa ha fatto l'altra
// persona: «è già lì» (avvisato_altro) e il ritardo dichiarato (15 o 30). Solo testi, restano in memoria.
export function avvisiIncontri(incontri) {
  if (!Array.isArray(incontri)) return [];
  const avvisi = [];
  for (const x of incontri) {
    if (!x || typeof x !== "object" || x.stato !== "confermato" || x.esito) continue;
    const nome = typeof x.nome === "string" && x.nome.trim() ? x.nome.trim() : iniziale(T.altraPersona);
    if (x.avvisato_altro === true) avvisi.push(TESTI_AVVISO.arrivato.replace("<nome>", nome));
    if (x.ritardo_altro === 15 || x.ritardo_altro === 30) avvisi.push(T.ritardoAltro.replace("<nome>", nome).replace("<n>", String(x.ritardo_altro)));
  }
  return avvisi;
}
const iniziale = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// D159: con l'app aperta, vicino all'ora di un incontro confermato l'elenco si rilegge ogni minuto (avvisi «è già lì» e
// «in ritardo» senza riaprire l'app). Finestra: da 2 ore prima a 90 minuti dopo (check-in fino a 30 minuti dopo, più
// il ritardo massimo di 30, più margine). dati: quelli di datiPromemoria (solo confermati).
export const RILEGGI_OGNI_MS = 60 * 1000;
const PRIMA_MS = 120 * 60 * 1000;
const DOPO_MS = 90 * 60 * 1000;
export function serveRilettura(dati, adesso = new Date()) {
  if (!Array.isArray(dati)) return false;
  const ora = new Date(adesso).getTime();
  return dati.some((p) => {
    const t = p && typeof p.orario === "string" ? new Date(p.orario).getTime() : NaN;
    return Number.isFinite(t) && ora >= t - PRIMA_MS && ora <= t + DOPO_MS;
  });
}

export function creaVostriIncontri({ token, fetch: f = globalThis.fetch }) {
  return {
    // { ok: true, righe } oppure { ok: false, motivo: "accesso" | "rete" | "lettura" }.
    async leggi() {
      const t = await Promise.resolve().then(token).catch(() => null);
      if (!t) return { ok: false, motivo: "accesso" };
      let r;
      try {
        r = await f(PERCORSO, { method: "GET", headers: { authorization: `Bearer ${t}` } });
      } catch {
        return { ok: false, motivo: "rete" };
      }
      if (r.status === 401) return { ok: false, motivo: "accesso" };
      if (!r.ok) return { ok: false, motivo: "lettura" };
      let corpo;
      try { corpo = await r.json(); } catch { return { ok: false, motivo: "lettura" }; }
      if (!corpo || corpo.ok !== true) return { ok: false, motivo: "lettura" };
      return { ok: true, righe: righeVostriIncontri(corpo.incontri), promemoria: datiPromemoria(corpo.incontri),
        avvisi: avvisiIncontri(corpo.incontri) };
    },
  };
}

// Il riquadro della home; h è la funzione della pagina che crea gli elementi. Nessuna riga → niente riquadro.
// D157 A: se adesso tocca un promemoria (il giorno prima dalle 18 o nelle 2 ore prima), una riga in cima al riquadro.
// D159: prima ancora, gli avvisi dell'altra persona («è già lì», «arriva in ritardo»), uno per riga.
export function vistaVostriIncontri(h, righe, { apri, promemoria = [], avvisi = [], adesso = new Date() }) {
  if (!Array.isArray(righe) || !righe.length) return null;
  const dovuto = (Array.isArray(promemoria) ? promemoria : []).map((p) => promemoriaDovuto(p, adesso)).find(Boolean);
  return h("div", { classe: "riepilogo", role: "region", "aria-label": T.titolo },
    (Array.isArray(avvisi) ? avvisi : []).filter((a) => typeof a === "string" && a).map((a) => h("p", { classe: "nota", role: "status" }, h("strong", {}, a))),
    dovuto ? h("p", { classe: "nota", role: "status" }, h("strong", {}, dovuto.testo)) : null,
    h("h2", {}, T.titolo),
    h("ul", { classe: "compagni" }, righe.map((r) => h("li", {},
      h("strong", {}, r.titolo),
      h("p", { classe: "nota" }, r.testo),
      h("button", { classe: "bottone-secondario", type: "button", "aria-label": `${r.apri}: ${r.titolo}`,
        onclick: () => apri(r.porta, { nome: r.nome }) }, r.apri)))));
}
