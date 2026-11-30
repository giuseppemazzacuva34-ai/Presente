// Pannello di chi decide (issue #7, spec v1.1 definitiva, «Cosa vede chi decide»; D51 A: in beta decide Giuseppe).
// Passo 13c della linea «sviluppatore-b». Parla SOLO con /app/api/pannello/* (worker/pannello_api.js) col token di chi
// decide: il Worker controlla che sia nella tabella moderatori. Qui solo testi e forma dei dati, niente pagina
// (così si prova con node --test). Niente salvataggi locali, niente log: nomi e racconti restano sullo schermo.

import { MOTIVI_MODULO } from "./segnala.js";
import { REGOLE_COMMUNITY, ID_REGOLE, testoRegola, regolaProposta } from "./regole_community.js";
import { TESTI_SANZIONE } from "./sanzioni.js";
import { MOTIVI_APP } from "./lascia_stanza.js";
import { TESTI_RIEPILOGO } from "./riepilogo_valutazioni.js";

const PERCORSO = "/app/api/pannello";
const ATTESA_MS = 10000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const ETICHETTE_MOTIVI = Object.freeze({
  ...Object.fromEntries(MOTIVI_MODULO),
  sono_in_difficolta: "Sono in difficoltà",
  non_al_sicuro: "Non mi sono sentita/o al sicuro (valutazione)",
});

// Stesso ordine delle azioni del Worker (spec: «Azioni»).
export const AZIONI_PANNELLO = Object.freeze([
  ["archivia", "Archivia (nessuna violazione)"],
  ["avviso", "Avviso"],
  ["sospensione_7", "Sospensione 7 giorni"],
  ["sospensione_30", "Sospensione 30 giorni"],
  ["esclusione", "Esclusione definitiva"],
  ["togli_cautelare", "Togli sospensione cautelare"],
].map(Object.freeze));
const SENZA_REGOLA = new Set(["archivia", "togli_cautelare"]);

// Regola violata: la vede anche chi riceve la sanzione («Regola violata: …»). Spec #7 v1.2: le 10 Regole della
// community ufficiali ([id, titolo]), niente «Altre regole»; al Worker si manda l'id. Motivo libero: 100 caratteri.
export const REGOLE_PANNELLO = REGOLE_COMMUNITY;
export const MASSIMO_MOTIVO_DECISIONE = 100;

const LIVELLI = Object.freeze({ avviso: "Avviso", sospensione_7: "Sospensione 7 giorni", sospensione_30: "Sospensione 30 giorni", esclusione: "Esclusione definitiva" });
const ESITI_CHIAMATA = Object.freeze({ tempo_scaduto: "finita allo scadere dei 15 minuti", chiusa: "chiusa", chiudi_e_segnala: "chiusa con «Chiudi e segnala»", caduta: "caduta" });
const ESITI_PORTA = Object.freeze({ doppio_si: "doppio sì", chiusa: "chiusa", scaduta: "scaduta", chiudi_e_segnala: "chiusa con «Chiudi e segnala»", blocco: "chiusa per un blocco", sospensione: "chiusa per una sospensione" });

const QUANDO = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
function quando(iso) {
  const d = new Date(iso || "");
  return Number.isNaN(d.getTime()) ? "" : QUANDO.format(d);
}
const nome = (n) => (typeof n === "string" && n.trim() ? n.trim() : "");

export function tempoCheResta(scadeIl, adesso = new Date()) {
  const t = new Date(scadeIl || "").getTime();
  if (Number.isNaN(t)) return "";
  const minuti = Math.round(Math.abs(t - adesso.getTime()) / 60000);
  const g = Math.floor(minuti / 1440), h = Math.floor((minuti % 1440) / 60), m = minuti % 60;
  const durata = g ? `${g} g${h ? ` ${h} h` : ""}` : h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`;
  return t >= adesso.getTime() ? `Restano ${durata}` : `Scaduta da ${durata}`;
}

function chiSegnala(da, contro) {
  const a = nome(da), b = nome(contro);
  if (!b) return `${a || "Senza nome"} · nessuna persona collegata`;
  return `${a || "Senza nome"} segnala ${b}`;
}

// Elenco della coda: { id, motivo, priorita, chi, resta, rossa, note[] }. Righe non valide si scartano.
export function vociCoda(righe, adesso = new Date()) {
  if (!Array.isArray(righe)) return [];
  return righe.filter((r) => r && UUID.test(r.id || "")).map((r) => {
    const scaduta = new Date(r.scade_il || "").getTime() < adesso.getTime();
    const note = [r.aperta ? "Aperta" : "Nuova"];
    if (r.in_sospensione) note.push("Sospensione in corso");
    if (Number(r.archiviate_di_chi_segnala) > 0) note.push(`Chi segnala ha ${Number(r.archiviate_di_chi_segnala)} segnalazioni archiviate`);
    return {
      id: r.id,
      motivo: ETICHETTE_MOTIVI[r.motivo] || "Motivo sconosciuto",
      priorita: `Priorità ${r.ore === 1 ? "1 ora" : `${Number(r.ore) || "?"} ore`}`,
      chi: chiSegnala(r.nome_da, r.nome_contro),
      resta: tempoCheResta(r.scade_il, adesso),
      // Spec «Responsabile non raggiungibile»: dopo la scadenza resta in cima e rossa; da 1 ora e non aperta, subito rossa.
      rossa: scaduta || (r.ore === 1 && !r.aperta),
      note,
    };
  });
}

function durata(secondi) {
  const s = Number(secondi);
  if (!Number.isFinite(s)) return "durata sconosciuta";
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

// La scheda aperta in frasi. Si leggono solo i campi previsti: qualunque altro campo viene ignorato.
export function schedaLeggibile(scheda) {
  const s = scheda && scheda.segnalazione;
  if (!s || typeof s !== "object") return null;
  const da = nome(s.nome_da) || "chi segnala", contro = nome(s.nome_contro) || "la persona segnalata";
  const chiamate = (Array.isArray(scheda.chiamate) ? scheda.chiamate : []).map((c) =>
    `${quando(c.inizio)} · chiamava ${c.chiamava === "da" ? da : contro} · ${durata(c.durata)} · ${ESITI_CHIAMATA[c.esito] || "in corso"}`);
  const porte = (Array.isArray(scheda.porte) ? scheda.porte : []).map((p) => {
    const parti = [`Porta aperta il ${quando(p.aperta_il)}`];
    if (p.svelamento_iniziato_il) parti.push(`svelamento il ${quando(p.svelamento_iniziato_il)}`);
    parti.push(ESITI_PORTA[p.esito] || "in corso");
    return parti.join(" · ");
  });
  const st = scheda.storico || {};
  const storico = [
    ...(Array.isArray(st.segnalazioni) ? st.segnalazioni : []).map((x) =>
      `Segnalazione «${ETICHETTE_MOTIVI[x.motivo] || "?"}» del ${quando(x.creata_il)} · ${x.esito === "archiviata" ? "archiviata" : x.esito === "provvedimenti" ? "con provvedimenti" : "aperta"}`),
    ...(Array.isArray(st.sanzioni) ? st.sanzioni : []).map((z) =>
      `Sanzione «${LIVELLI[z.livello] || "?"}» (${testoRegola(z.regola) || "regola non indicata"}) del ${quando(z.decisa_il)}`),
  ];
  return {
    id: s.id,
    titolo: ETICHETTE_MOTIVI[s.motivo] || "Motivo sconosciuto",
    chi: chiSegnala(s.nome_da, s.contro ? (nome(s.nome_contro) || "persona senza nome") : null),
    quando: quando(s.creata_il),
    testo: typeof s.testo === "string" ? s.testo : "",
    chiamate,
    porte,
    storico,
    sanzionabile: typeof s.contro === "string" && s.contro.length > 0,
    regolaProposta: regolaProposta(s.motivo),
    // Spec #7 v1.2, punto 2: il database la manda solo con una porta tra i due e un motivo che riguarda la frase.
    fraseChiave: nome(s.frase_chiave),
  };
}

// Ricorsi (spec «Ricorso», passo 13f): stessi esiti del Worker (worker/pannello_api.js, ESITI_RICORSO).
export const ESITI_RICORSO_PANNELLO = Object.freeze([
  ["accolto", "Accolto: la sanzione si annulla subito"],
  ["respinto", "Respinto: la sanzione resta"],
].map(Object.freeze));

// Elenco dei ricorsi in attesa: { id, titolo, motivoSanzione, perche, inviato, resta, rossa, puoiDecidere }.
// «puoiDecidere» è falso per chi ha dato la sanzione: lo rifiuta comunque il database.
export function vociRicorsi(righe, adesso = new Date()) {
  if (!Array.isArray(righe)) return [];
  return righe.filter((r) => r && UUID.test(r.id || "")).map((r) => ({
    id: r.id,
    titolo: `${nome(r.nome) || "Senza nome"} contesta «${LIVELLI[r.livello] || "?"}» (${testoRegola(r.regola) || "regola non indicata"})`,
    motivoSanzione: typeof r.motivo_sanzione === "string" ? r.motivo_sanzione : "",
    perche: typeof r.testo === "string" && r.testo.trim() ? r.testo : "Nessun motivo scritto.",
    inviato: quando(r.inviato_il),
    resta: tempoCheResta(r.risposta_entro, adesso),
    rossa: new Date(r.risposta_entro || "").getTime() < adesso.getTime(),
    puoiDecidere: r.decisa_da_te !== true,
  }));
}

// D144 A (passo 15c): testo pronto per l'email a chi riceve una sanzione, con gli stessi testi del messaggio in app
// (sanzioni.js). Lo manda Giuseppe a mano dalla casella di Presente: da qui non parte nessuna email.
export const LINK_CONTESTA = "https://presenteincontri.app/app/";
const GIORNO_ANNO = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });
export function testoEmailSanzione(e) {
  if (!e || typeof e !== "object" || !Object.hasOwn(TESTI_SANZIONE.livelli, e.livello)) return null;
  const livello = TESTI_SANZIONE.livelli[e.livello];
  const fine = new Date(e.fine_il || "");
  const righe = [livello];
  if (testoRegola(e.regola)) righe.push(`Regola violata: ${testoRegola(e.regola)}`);
  if (e.fine_il && !Number.isNaN(fine.getTime())) righe.push(`Fino al ${GIORNO_ANNO.format(fine)}`);
  righe.push(`${TESTI_SANZIONE.contesta}: ${LINK_CONTESTA}`);
  return { oggetto: `Presente! · ${livello}`, corpo: righe.join("\n") };
}

// Spec #7 v1.3 (passo 15f): «Email mandata» solo dopo il tocco di «Ho mandato l'email»; data e ora le salva il database.
const GIORNO_MESE = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", timeZone: "Europe/Rome" });
const ORA = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" });
export function testoMandata(iso) {
  const d = new Date(typeof iso === "string" ? iso : "");
  return Number.isNaN(d.getTime()) ? "" : `Email mandata il ${GIORNO_MESE.format(d)} alle ${ORA.format(d)}.`;
}

// #381 passo 6c: perché si lascia la stanza. Una voce per settimana (la più recente prima): titolo con il totale,
// motivi con i testi della schermata 22 (stessa fonte, MOTIVI_APP) e testi liberi ancora presenti. Mai nomi: il
// Worker e il database non li danno. Righe non valide si scartano.
const GIORNO_USCITE = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", timeZone: "UTC" });
export function vociUscite(righe) {
  if (!Array.isArray(righe)) return [];
  const settimane = new Map();
  for (const r of righe) {
    if (!r || typeof r.settimana !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.settimana)) continue;
    const data = new Date(r.settimana + "T00:00:00Z");
    const ordine = MOTIVI_APP.findIndex((m) => m.id === r.motivo);
    if (Number.isNaN(data.getTime()) || ordine < 0 || !Number.isInteger(r.quante) || r.quante < 0) continue;
    if (!settimane.has(r.settimana)) settimane.set(r.settimana, { data, righe: [] });
    settimane.get(r.settimana).righe.push({ ordine, quante: r.quante, testi: Array.isArray(r.testi) ? r.testi.filter((t) => typeof t === "string" && t.trim()) : [] });
  }
  return [...settimane.entries()].sort(([a], [b]) => (a < b ? 1 : -1)).map(([, { data, righe: rr }]) => {
    rr.sort((a, b) => a.ordine - b.ordine);
    const totale = rr.reduce((t, r) => t + r.quante, 0);
    return {
      titolo: `Settimana del ${GIORNO_USCITE.format(data)} · ${totale} ${totale === 1 ? "uscita" : "uscite"}`,
      motivi: rr.map((r) => `${MOTIVI_APP[r.ordine].testo}: ${r.quante}`),
      testi: rr.flatMap((r) => r.testi),
    };
  });
}

// #6 v1.3 punto 2 (passo 4c): contestazioni dei «No». Stessi esiti del Worker (worker/pannello_api.js); la domanda
// è quella della valutazione (TESTI_RIEPILOGO.domande). Mai chi ha risposto: il Worker e il database non lo danno.
export const ESITI_CONTESTAZIONE_PANNELLO = Object.freeze([
  ["accolta", "Accogli: quel no non conta più"],
  ["respinta", "Respingi: il no resta"],
].map(Object.freeze));
export function vociContestazioni(righe) {
  if (!Array.isArray(righe)) return [];
  return righe.filter((r) => r && UUID.test(r.id || "") && Object.hasOwn(TESTI_RIEPILOGO.domande, r.domanda)).map((r) => {
    const n = Number.isInteger(r.quanti_no) && r.quanti_no > 0 ? r.quanti_no : 1;
    const d = new Date(typeof r.inviata_il === "string" ? r.inviata_il : "");
    return {
      id: r.id,
      titolo: `${nome(r.nome) || "Senza nome"} contesta ${n} «No» a: «${TESTI_RIEPILOGO.domande[r.domanda]}»`,
      perche: typeof r.testo === "string" && r.testo.trim() ? r.testo : "Nessun motivo scritto.",
      inviata: Number.isNaN(d.getTime()) ? "" : `${GIORNO_MESE.format(d)} alle ${ORA.format(d)}`,
      puoiDecidere: r.tua !== true,
    };
  });
}

// #6 v1.4: «Ero lì» / «Non riesco». Stessi esiti del Worker; l'effetto sui crediti dipende dalla fase (spec v1.4,
// D156 A). Mai l'altra persona né la porta: il Worker e il database non le danno.
const ESITI_BUCA = Object.freeze({
  prima_della_buca: Object.freeze([
    ["accolta", "Accogli: caparre restituite a entrambi (100 + 100)"],
    ["respinta", "Respingi: buca normale (70 a chi ha aspettato, 30 a Presente)"],
  ].map(Object.freeze)),
  dopo_buca: Object.freeze([
    ["accolta", "Accogli: tornano 100 a chi contesta, chi ha aspettato tiene i 70"],
    ["respinta", "Respingi: nulla cambia"],
  ].map(Object.freeze)),
});
const DICE_BUCA = Object.freeze({ prima_della_buca: "«Non riesco a fare il check-in»", dopo_buca: "«Ero lì»" });
export function esitiBuca(fase) {
  return Object.hasOwn(ESITI_BUCA, fase) ? ESITI_BUCA[fase] : [];
}
function quandoBuca(t) {
  const d = new Date(typeof t === "string" ? t : "");
  return Number.isNaN(d.getTime()) ? "" : `${GIORNO_MESE.format(d)} alle ${ORA.format(d)}`;
}
export function vociBuche(righe) {
  if (!Array.isArray(righe)) return [];
  return righe.filter((r) => r && UUID.test(r.id || "") && Object.hasOwn(ESITI_BUCA, r.fase)).map((r) => {
    const tua = r.tua === true;
    const presto = !tua && r.decidibile !== true;
    const incontro = quandoBuca(r.orario);
    return {
      id: r.id,
      fase: r.fase,
      titolo: `${nome(r.nome) || "Senza nome"} dice ${DICE_BUCA[r.fase]}`,
      incontro: incontro ? `Incontro del ${incontro}` : "",
      inviata: quandoBuca(r.inviata_il),
      perche: typeof r.testo === "string" && r.testo.trim() ? r.testo : "Nessun motivo scritto.",
      puoiDecidere: !tua && !presto,
      nota: tua ? "La contestazione è tua: la decide un'altra persona."
        : presto ? "Si decide quando è finita la finestra del check-in." : "",
    };
  });
}

// #6 «Foto non sue»: chi ha due «No» a «Le foto erano davvero sue?» da persone diverse e non entra in nuove stanze
// finché chi decide non segna la verifica. 7 giorni per la foto (solo da mostrare). Mai chi ha risposto «No».
export function vociControlliFoto(righe, adesso = new Date()) {
  if (!Array.isArray(righe)) return [];
  return righe.filter((r) => r && UUID.test(r.persona || "")).map((r) => {
    const tua = r.tua === true;
    return {
      persona: r.persona,
      titolo: `${nome(r.nome) || "Senza nome"}: due «No» a «Le foto erano davvero sue?»`,
      scade: tempoCheResta(r.scade_il, adesso),
      puoiVerificare: !tua,
      nota: tua ? "Il controllo è tuo: lo chiude un'altra persona." : "",
    };
  });
}

export function creaPannello({ token, fetch: f = globalThis.fetch }) {
  async function chiama(percorso, corpo) {
    const t = await Promise.resolve().then(token).catch(() => null);
    if (!t) return { ok: false, motivo: "accesso" };
    const controllo = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controllo ? setTimeout(() => controllo.abort(), ATTESA_MS) : null;
    let r;
    try {
      r = await f(PERCORSO + percorso, {
        method: corpo === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${t}`, ...(corpo === undefined ? {} : { "content-type": "application/json" }) },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: controllo ? controllo.signal : undefined,
      });
    } catch {
      return { ok: false, motivo: "rete" };
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (r.status === 401) return { ok: false, motivo: "accesso" };
    if (r.status === 403) return { ok: false, motivo: "non_moderatore" };
    let dati = null;
    try { dati = await r.json(); } catch { dati = null; }
    if (!r.ok || !dati) return { ok: false, motivo: "riprova" };
    return dati;
  }
  return {
    async coda() {
      const d = await chiama("/coda");
      return d.ok ? { ok: true, coda: Array.isArray(d.coda) ? d.coda : [] } : d;
    },
    async scheda(id) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      const d = await chiama("/scheda", { id });
      return d.ok ? { ok: true, scheda: d.scheda } : d;
    },
    async decidi({ id, azione, regola, testo }) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      if (!AZIONI_PANNELLO.some(([a]) => a === azione)) return { ok: false, motivo: "azione" };
      const t = typeof testo === "string" ? testo.trim() : "";
      const r = typeof regola === "string" ? regola.trim() : "";
      if (r ? !ID_REGOLE.includes(r) : !SENZA_REGOLA.has(azione)) return { ok: false, motivo: "regola" };
      if (!t || t.length > MASSIMO_MOTIVO_DECISIONE) return { ok: false, motivo: "testo" };
      const d = await chiama("/decidi", { id, azione, regola: r, testo: t });
      if (!d.ok) return { ok: false, motivo: d.motivo || "riprova" };
      return UUID.test(d.sanzione || "") ? { ok: true, sanzione: d.sanzione } : { ok: true };
    },
    // D144 A: indirizzo e testo pronto dell'email per una sanzione appena decisa. Nessun salvataggio, nessun log.
    async emailSanzione(id) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      const d = await chiama("/email", { id });
      if (!d.ok) return { ok: false, motivo: d.motivo || "riprova" };
      const a = d.email && typeof d.email.a === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.a) ? d.email.a : null;
      const t = testoEmailSanzione(d.email);
      return a && t ? { ok: true, a, ...t, mandata: testoMandata(d.mandata_il) } : { ok: false, motivo: "riprova" };
    },
    // «Ho mandato l'email»: data e ora salvate una volta sola dal database (solo per chi ha deciso la sanzione).
    async segnaMandata(id) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      const d = await chiama("/mandata", { id });
      if (!d.ok) return { ok: false, motivo: d.motivo || "riprova" };
      const mandata = testoMandata(d.mandata_il);
      return mandata ? { ok: true, mandata } : { ok: false, motivo: "riprova" };
    },
    async ricorsi() {
      const d = await chiama("/ricorsi");
      return d.ok ? { ok: true, ricorsi: Array.isArray(d.ricorsi) ? d.ricorsi : [] } : d;
    },
    async uscite() {
      const d = await chiama("/uscite");
      return d.ok ? { ok: true, uscite: Array.isArray(d.uscite) ? d.uscite : [] } : d;
    },
    async decidiRicorso({ id, esito, testo }) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      if (!ESITI_RICORSO_PANNELLO.some(([e]) => e === esito)) return { ok: false, motivo: "esito" };
      const t = typeof testo === "string" ? testo.trim() : "";
      if (!t || t.length > 2000) return { ok: false, motivo: "testo" };
      const d = await chiama("/ricorso", { id, esito, testo: t });
      return d.ok ? { ok: true } : { ok: false, motivo: d.motivo || "riprova" };
    },
    async contestazioni() {
      const d = await chiama("/contestazioni");
      return d.ok ? { ok: true, contestazioni: Array.isArray(d.contestazioni) ? d.contestazioni : [] } : d;
    },
    async decidiContestazione({ id, esito }) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      if (!ESITI_CONTESTAZIONE_PANNELLO.some(([e]) => e === esito)) return { ok: false, motivo: "esito" };
      const d = await chiama("/contestazione", { id, esito });
      return d.ok ? { ok: true } : { ok: false, motivo: d.motivo || "riprova" };
    },
    async buche() {
      const d = await chiama("/buche");
      return d.ok ? { ok: true, buche: Array.isArray(d.buche) ? d.buche : [] } : d;
    },
    async decidiBuca({ id, esito }) {
      if (!UUID.test(id || "")) return { ok: false, motivo: "id" };
      if (!["accolta", "respinta"].includes(esito)) return { ok: false, motivo: "esito" };
      const d = await chiama("/buca", { id, esito });
      return d.ok ? { ok: true } : { ok: false, motivo: d.motivo || "riprova" };
    },
    async controlliFoto() {
      const d = await chiama("/controlli_foto");
      return d.ok ? { ok: true, controlli: Array.isArray(d.controlli) ? d.controlli : [] } : d;
    },
    async verificaFoto({ persona }) {
      if (!UUID.test(persona || "")) return { ok: false, motivo: "id" };
      const d = await chiama("/verifica_foto", { id: persona });
      return d.ok ? { ok: true } : { ok: false, motivo: d.motivo || "riprova" };
    },
    // #8 passo 2: codici d'invito nuovi (1-20). I codici arrivano solo qui, una volta; la pagina non li salva.
    async creaInviti(quanti) {
      if (!Number.isInteger(quanti) || quanti < 1 || quanti > 20) return { ok: false, motivo: "dati" };
      const d = await chiama("/inviti", { quanti });
      if (!d.ok) return { ok: false, motivo: d.motivo || "riprova" };
      const codici = Array.isArray(d.codici) ? d.codici.filter((c) => typeof c === "string" && /^[A-HJ-NP-Z2-9]{10}$/.test(c)) : [];
      return { ok: true, codici, scade: typeof d.scade === "string" ? d.scade : null };
    },
  };
}

// #8 passo 2: link personali da mandare a mano (WhatsApp, email) e la frase con la scadenza in ora di Roma.
export function linkInviti(codici, scade, sito) {
  const link = (Array.isArray(codici) ? codici : []).map((c) => `${sito}/app/?invito=${encodeURIComponent(c)}`);
  const d = new Date(scade);
  if (Number.isNaN(d.getTime())) return { link, scade: "Ogni link si usa una volta sola." };
  const giorno = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long" }).format(d);
  const ora = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" }).format(d);
  return { link, scade: `Valgono fino a ${giorno} alle ${ora}. Ogni link si usa una volta sola.` };
}
