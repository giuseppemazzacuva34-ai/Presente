// Stanze della settimana (Fase 2, issue #3, specifica v1 + v1.1 del CPO; D16 B, D19, D18, D31 B, D35 A).
// Questo file gira SOLO sul server (lavoro del lunedì nel Worker «presente-api»): nessuna chiamata a database o servizi,
// solo calcoli su dati già letti, così si prova tutto con profili inventati.
//
// Persona (come la passa il lavoro del lunedì, dopo aver letto profili e filtri):
//   { id, eta, presento: "donna" | "uomo" | "non_binario" | "mi_descrivo", zona: "milano", citta: "milano", paese: "IT",
//     cerco: ["donne", "uomini", "non_binari"] (uno o più; #471) oppure il testo di prima "donne" | "uomini" | "tutti", eta_min, eta_max, raggio: "citta" | "italia" | "estero", stanzePrecedenti: 0 }
// zona = codice dell'area vasta (api/aree.js, D121 A), ricavato dal server dalla provincia. Senza zona (dati di prima
// della provincia) vale la città. Raggio «citta» = «Solo la mia zona».
// Il diario NON entra mai qui: nessuna funzione di questo file lo riceve (D51 A, «il diario non entra mai nei calcoli»).

import { affinita as affinitaQuestionario } from "./questionario.js";
import { accesa, mancano } from "./aree.js";

export const STANZA = Object.freeze({ massimo: 12, minimo: 6, compatibiliMinimi: 4, cittaApreA: 36, settimaneSenzaRipetere: 4, costoCrediti: 80 });
export const FUSO = "Europe/Rome";

// ── Filtri reciproci rigidi: A con B solo se B rientra nei filtri di A E A in quelli di B. Mai eccezioni. ──
// «cerco» («Voglio incontrare», #471 parte B) confronta «mi presento come»: donne → donna, uomini → uomo,
// non_binari → non binario o «mi descrivo» (chi si descrive conta come non binario per gli altri). Vale sia l'elenco
// nuovo sia il testo di prima: «tutti» = tutte e tre le scelte (confermato dal CPO il 3/11 e nella spec #471).
const CERCO = { donne: ["donna"], uomini: ["uomo"], non_binari: ["non_binario", "mi_descrivo"] };
const sceltePerCerco = (cerco) => {
  if (cerco === "tutti") return Object.keys(CERCO);
  const elenco = Array.isArray(cerco) ? cerco : cerco ? [cerco] : [];
  return [...new Set(elenco.flatMap((v) => (v === "tutti" ? Object.keys(CERCO) : CERCO[v] ? [v] : [])))];
};
export const generiCercati = (cerco) => new Set(sceltePerCerco(cerco).flatMap((v) => CERCO[v]));
function rientra(chi, altro) {
  if (!altro.presento || !generiCercati(chi.cerco).has(altro.presento)) return false;
  if (!(altro.eta >= (chi.eta_min ?? 18) && altro.eta <= (chi.eta_max ?? 99))) return false;
  if (chi.raggio === "citta") return altro.paese === chi.paese && Boolean(zonaDi(chi)) && zonaDi(altro) === zonaDi(chi);
  if (chi.raggio === "italia") return altro.paese === "IT";
  return chi.raggio === "estero";
}

export const zonaDi = (p) => p.zona ?? p.citta ?? null;

const coppia = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// esclusi: Set di coppie (coppia(a, b)) già in stanza insieme nelle ultime 4 settimane o bloccate (in un verso o nell'altro).
export function compatibili(a, b, esclusi = new Set()) {
  return a.id !== b.id && !esclusi.has(coppia(a.id, b.id)) && rientra(a, b) && rientra(b, a);
}
export { coppia };

// Chi può stare nella stessa stanza (criterio «nessuna coppia fuori dai filtri reciproci», «mai nessuno fuori dai filtri
// di ciascuno»). Due persone stanno insieme solo se:
// - sono compatibili (filtri reciproci rispettati: possono chiamarsi), oppure
// - nessuna delle due cerca il genere dell'altra (es. due donne che cercano uomini: non sono una «coppia» possibile).
// Mai nella stessa stanza chi è escluso (bloccati, già insieme nelle ultime 4 settimane), né chi interessa a uno dei due
// per genere ma è fuori dai suoi filtri di età o raggio. Confermato dal CPO il 3/11.
const generePossibile = (chi, altro) => generiCercati(chi.cerco).has(altro.presento);
export function ammessiInsieme(a, b, esclusi = new Set()) {
  if (a.id === b.id || esclusi.has(coppia(a.id, b.id))) return false;
  return compatibili(a, b, esclusi) || (!generePossibile(a, b) && !generePossibile(b, a));
}

// Chi vedi nella tua stanza (risposta del CPO del 3/11): solo le persone reciprocamente compatibili. Solo loro compaiono
// nella schermata, si possono chiamare, ricevere la chiave ed entrare nei suggerimenti; il contatore «Nella tua stanza:
// N persone per te» è perTe(...).length. Lo stesso controllo lo fa il database in compagni_di_stanza() (anche via API).
export function perTe(io, stanza, esclusi = new Set()) {
  return stanza.filter((altro) => compatibili(io, altro, esclusi)).map((altro) => altro.id);
}

// ── Stanza Italia o stanza dell'area (D19, spec v1.1 e v1.2). ──
// Un'area con almeno 36 profili completi e almeno il 40% di donne (api/aree.js) apre stanze sue: ci vanno i suoi abitanti.
// Tutti gli altri con raggio «italia» o «estero» vanno nella Stanza Italia. Chi ha «solo la mia zona» e l'area non è
// accesa resta in attesa (riceve la domanda «Vuoi entrare intanto nella Stanza Italia?»): il raggio lo cambia solo
// l'utente toccando «Sì». Il nome «citta» resta nelle funzioni per non cambiare le righe già scritte nel database.
export function contaPerZona(persone) {
  const conto = {};
  for (const p of persone) {
    const z = zonaDi(p);
    if (p.paese !== "IT" || !z) continue;
    const c = (conto[z] ||= { totale: 0, donne: 0 });
    c.totale++;
    if (p.presento === "donna") c.donne++;
  }
  return conto;
}

export function cittaAperte(persone) {
  return zoneAccese(contaPerZona(persone));
}

export function zoneAccese(conto) {
  return new Set(Object.keys(conto).filter((z) => accesa(conto[z])));
}

export function mancanoPerCitta(completiInCitta) {
  return Math.max(0, STANZA.cittaApreA - (completiInCitta || 0));
}

export function gruppi(persone, aperte = cittaAperte(persone)) {
  const risultato = { italia: [], attesa_citta: [] };
  for (const p of persone) {
    const z = zonaDi(p);
    if (p.paese === "IT" && z && aperte.has(z)) (risultato[`citta:${z}`] ||= []).push(p);
    else if (p.raggio === "citta") risultato.attesa_citta.push(p);
    else risultato.italia.push(p);
  }
  return risultato;
}

// ── Famiglie di stanze (#471 parte C, spec v1 del CPO del 25/11, richiesta di Giuseppe). ──
// Prima di comporre, il lavoro del lunedì divide le persone in famiglie: mista (uomini→donne e donne→uomini), dedicata
// uomini (uomini→uomini), dedicata donne (donne→donne), aperta (persone non binarie che cercano solo persone non binarie).
// Chi ha più scelte (o una combinazione diversa) è «ponte»: entra dove ha più persone compatibili; a parità, nella
// famiglia con meno persone. La famiglia NON si scrive mai nel database e non compare mai nell'app: le stanze si chiamano
// come sempre (tipo «italia» o «citta»). Nessun log, nessun conteggio fuori da qui.
export const FAMIGLIE = Object.freeze(["mista", "uomini", "donne", "aperta"]);
const NON_BINARI = new Set(["non_binario", "mi_descrivo"]);
export function famigliaPropria(p) {
  const scelte = sceltePerCerco(p.cerco);
  if (scelte.length !== 1) return null;
  const [s] = scelte;
  if (p.presento === "uomo") return s === "uomini" ? "uomini" : s === "donne" ? "mista" : null;
  if (p.presento === "donna") return s === "donne" ? "donne" : s === "uomini" ? "mista" : null;
  if (NON_BINARI.has(p.presento) && s === "non_binari") return "aperta";
  return null;
}

// Map id → famiglia. I ponti si sistemano uno alla volta (ordine stabile per id) contando i compatibili già sistemati;
// se non ne hanno in nessuna famiglia vanno nella mista.
export function assegnaFamiglie(persone, esclusi = new Set()) {
  const famiglia = new Map();
  const membri = Object.fromEntries(FAMIGLIE.map((f) => [f, []]));
  const ponti = [];
  for (const p of persone) {
    const f = famigliaPropria(p);
    if (f) { famiglia.set(p.id, f); membri[f].push(p); } else ponti.push(p);
  }
  ponti.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const p of ponti) {
    let scelta = "mista", punti = 0;
    for (const f of FAMIGLIE) {
      const c = membri[f].filter((q) => compatibili(p, q, esclusi)).length;
      if (c > punti || (c === punti && c > 0 && membri[f].length < membri[scelta].length)) { scelta = f; punti = c; }
    }
    famiglia.set(p.id, scelta);
    membri[scelta].push(p);
  }
  return famiglia;
}

// Conteggi per area e famiglia: { zona: { mista: { totale, donne }, uomini: {…}, … } }.
export function contaPerZonaEFamiglia(persone, famiglia) {
  const conto = {};
  for (const p of persone) {
    const f = famiglia.get(p.id);
    if (!f) continue;
    for (const [z, c] of Object.entries(contaPerZona([p]))) {
      const t = ((conto[z] ||= {})[f] ||= { totale: 0, donne: 0 });
      t.totale += c.totale; t.donne += c.donne;
    }
  }
  return conto;
}

// Quando una famiglia accende la sua stanza d'area: la mista con 36 profili e il 40% di donne (come sempre), le dedicate
// e l'aperta con 36 profili della famiglia (senza la regola delle donne).
export const famigliaAccesa = (f, c) => (f === "mista" ? accesa(c) : (c?.totale || 0) >= STANZA.cittaApreA);
export const mancanoFamiglia = (f, c) =>
  (f === "mista" ? mancano(c) : { persone: Math.max(0, STANZA.cittaApreA - (c?.totale || 0)), donne: 0 });

// Come gruppi(), ma per famiglia. Chiavi: "italia" e "citta:<zona>" per la mista (come prima), "italia:<famiglia>" e
// "citta:<zona>:<famiglia>" per le altre, "attesa_citta" per chi ha «Solo la mia zona» e la sua famiglia non è accesa.
// conto: { zona: { famiglia: { totale, donne } } }; senza, si contano le persone passate.
export function gruppiPerFamiglia(persone, famiglia, { conto = contaPerZonaEFamiglia(persone, famiglia) } = {}) {
  const risultato = { attesa_citta: [] };
  for (const p of persone) {
    const f = famiglia.get(p.id) || "mista";
    const z = zonaDi(p);
    const coda = f === "mista" ? "" : `:${f}`;
    if (p.paese === "IT" && z && famigliaAccesa(f, conto[z]?.[f])) (risultato[`citta:${z}${coda}`] ||= []).push(p);
    else if (p.raggio === "citta") risultato.attesa_citta.push(p);
    else (risultato[`italia${coda}`] ||= []).push(p);
  }
  return risultato;
}

// ── Composizione delle stanze di un gruppo (lavoro del lunedì). ──
// Greedy deterministico: parte da chi ha meno compatibili (il più difficile da sistemare), aggiunge chi ha più legami
// con chi è già dentro (a parità: età più vicina, poi affinità media più alta), fino a 12.
// #3 spec v1.5 (D146 A): ogni nuovo ingresso si cerca prima con lo stesso «cosa cerco» e al massimo 12 anni tra il più
// giovane e il più grande della stanza; se nessuno va bene si allarga l'età di 4 anni alla volta (16, 20…), poi si
// accetta «cosa cerco» diverso (di nuovo dall'età più stretta). I filtri reciproci restano sempre rigidi: questi livelli
// scelgono solo tra chi è già ammesso. «cosa cerco» mancante (profili di prima) non separa nessuno. Poi toglie chi ha meno di 4 compatibili nella stanza;
// sotto 6 la stanza non si forma e le persone restano per un altro tentativo o in attesa per lunedì prossimo.
// affinitaDi(a, b): numero 0–100 (di solito la funzione del questionario, la stessa testata nella #2).
export const ETA_VICINA = Object.freeze({ anni: 12, allarga: 4, fino: 44 });
const LIVELLI = (() => {
  const anni = [];
  for (let a = ETA_VICINA.anni; a <= ETA_VICINA.fino; a += ETA_VICINA.allarga) anni.push(a);
  anni.push(Infinity);
  return Object.freeze([...anni.map((a) => ({ anni: a, stessoCosa: true })), ...anni.map((a) => ({ anni: a, stessoCosa: false }))]);
})();

export function componi(persone, { esclusi = new Set(), affinitaDi = () => 50 } = {}) {
  const perId = new Map(persone.map((p) => [p.id, p]));
  const vicini = new Map(persone.map((p) => [p.id, new Set()]));
  const ammessi = new Map(persone.map((p) => [p.id, new Set()]));
  for (let i = 0; i < persone.length; i++) {
    for (let j = i + 1; j < persone.length; j++) {
      const a = persone[i], b = persone[j];
      if (compatibili(a, b, esclusi)) { vicini.get(a.id).add(b.id); vicini.get(b.id).add(a.id); }
      if (ammessiInsieme(a, b, esclusi)) { ammessi.get(a.id).add(b.id); ammessi.get(b.id).add(a.id); }
    }
  }
  const memo = new Map();
  const aff = (x, y) => {
    const k = coppia(x, y);
    if (!memo.has(k)) memo.set(k, affinitaDi(perId.get(x), perId.get(y)) ?? 0);
    return memo.get(k);
  };

  const liberi = new Set(persone.map((p) => p.id));
  const scartatiComeSeme = new Set();
  const stanze = [];
  const legamiLiberi = (id) => [...vicini.get(id)].filter((v) => liberi.has(v)).length;

  for (;;) {
    const semi = [...liberi].filter((id) => !scartatiComeSeme.has(id) && legamiLiberi(id) >= STANZA.compatibiliMinimi);
    if (!semi.length) break;
    // A parità di legami si parte dal più giovane (#3 v1.5): le stanze si formano per età vicine, senza fasce fisse.
    semi.sort((x, y) => legamiLiberi(x) - legamiLiberi(y) || (perId.get(x).eta ?? 0) - (perId.get(y).eta ?? 0) || String(x).localeCompare(String(y)));
    const seme = semi[0];
    const dentro = [seme];
    while (dentro.length < STANZA.massimo) {
      const etaDentro = dentro.map((d) => perId.get(d).eta);
      const piuGiovane = Math.min(...etaDentro), piuGrande = Math.max(...etaDentro);
      const cosaDentro = new Set(dentro.map((d) => perId.get(d).cosa_cerco).filter(Boolean));
      let migliore = null;
      for (const livello of LIVELLI) {
        let punti = -1, ampiezza = Infinity, media = -1;
        for (const c of liberi) {
          if (dentro.includes(c) || !dentro.every((d) => ammessi.get(c).has(d))) continue;
          const legami = dentro.filter((d) => vicini.get(c).has(d)).length;
          if (!legami) continue;
          const eta = perId.get(c).eta;
          const amp = Math.max(piuGrande, eta) - Math.min(piuGiovane, eta);
          if (!(amp <= livello.anni)) continue;
          const cosa = perId.get(c).cosa_cerco;
          if (livello.stessoCosa && cosa && cosaDentro.size && !cosaDentro.has(cosa)) continue;
          const m = dentro.reduce((s, d) => s + (vicini.get(c).has(d) ? aff(c, d) : 0), 0) / legami;
          if (legami > punti || (legami === punti && (amp < ampiezza || (amp === ampiezza &&
              (m > media || (m === media && String(c) < String(migliore))))))) {
            migliore = c; punti = legami; ampiezza = amp; media = m;
          }
        }
        if (migliore !== null) break;
      }
      if (migliore === null) break;
      dentro.push(migliore);
    }
    // Ognuno deve avere almeno 4 compatibili nella stanza: si toglie chi ne ha meno, finché serve.
    let stanza = dentro;
    for (;;) {
      const debole = stanza.find((id) => stanza.filter((d) => vicini.get(id).has(d)).length < STANZA.compatibiliMinimi);
      if (debole === undefined) break;
      stanza = stanza.filter((id) => id !== debole);
    }
    if (stanza.length >= STANZA.minimo) {
      stanze.push(stanza);
      for (const id of stanza) liberi.delete(id);
    } else {
      scartatiComeSeme.add(seme);
    }
  }
  return { stanze, inAttesa: [...liberi] };
}

// ── Orari: apertura lunedì 9:00 e chiusura domenica 21:00, ora di Roma, anche con il cambio d'ora. ──
function offsetRoma(istante) {
  const parti = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(istante).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
  const comeUtc = Date.UTC(parti.year, parti.month - 1, parti.day, parti.hour, parti.minute, parti.second);
  return comeUtc - Math.floor(istante.getTime() / 1000) * 1000;
}

// Istante (Date) di un'ora di Roma in un certo giorno (anno, mese 1–12, giorno).
export function oraDiRoma(anno, mese, giorno, ora, minuti = 0) {
  const ingenuo = Date.UTC(anno, mese - 1, giorno, ora, minuti);
  let t = ingenuo - offsetRoma(new Date(ingenuo));
  t = ingenuo - offsetRoma(new Date(t)); // seconda passata: giusto anche a cavallo del cambio d'ora
  return new Date(t);
}

// La settimana di stanza che contiene «adesso» o, se siamo tra domenica 21:00 e lunedì 9:00, la prossima.
export function settimanaStanza(adesso = new Date()) {
  const romaOra = new Date(adesso.getTime() + offsetRoma(adesso)); // campi UTC = ora di Roma
  const giornoSett = (romaOra.getUTCDay() + 6) % 7; // lunedì = 0
  const lunedi = new Date(Date.UTC(romaOra.getUTCFullYear(), romaOra.getUTCMonth(), romaOra.getUTCDate() - giornoSett));
  const apre = (l) => oraDiRoma(l.getUTCFullYear(), l.getUTCMonth() + 1, l.getUTCDate(), 9);
  const chiude = (l) => { const d = new Date(l.getTime() + 6 * 86400000); return oraDiRoma(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), 21); };
  let l = lunedi;
  if (adesso >= chiude(l)) l = new Date(l.getTime() + 7 * 86400000);
  return { apre: apre(l), chiude: chiude(l), aperta: adesso >= apre(l) && adesso < chiude(l) };
}

// ── Crediti (D18, spec v1): la prima stanza è gratis; dalla seconda 80 Coin (#331), scalati solo se la stanza si forma. ──
export function costoStanza(stanzePrecedenti, formata) {
  if (!formata) return 0;
  return stanzePrecedenti > 0 ? STANZA.costoCrediti : 0;
}

// ── Suggerimenti del giorno: 2 nomi. ──
// Punteggio: affinità del questionario + 30 se entrambi hanno detto «sì, la richiamerei» dopo una chiamata;
// esclusi chi è già stato chiamato 3 volte (limite #4) e chi ho segnato io con «no». Il «no» dell'altro non toglie
// nessuno (toglie solo il bonus): così dai suggerimenti non si può indovinare la risposta segreta dell'altro.
// Mai mostrato a nessuno. A parità, ordine stabile per il giorno (cambia da un giorno all'altro, sempre uguale nello stesso giorno).
// altri: [{ id, affinita, chiamate, richiamerei: { mio: true|false|null, suo: true|false|null } }]
export const BONUS_SI_RECIPROCO = 30;
// Ordine stabile per il giorno: uguale tutto il giorno, diverso da un giorno all'altro.
function mescolaDelGiorno(giorno, id) {
  let h = 2166136261;
  for (const c of `${giorno}|${id}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function suggerimenti(altri, giorno, quanti = 2) {
  const mescola = (id) => mescolaDelGiorno(giorno, id);
  return altri
    .filter((a) => (a.chiamate || 0) < 3 && a.richiamerei?.mio !== false)
    .map((a) => ({ id: a.id, punti: (a.affinita ?? 0) + (a.richiamerei?.mio === true && a.richiamerei?.suo === true ? BONUS_SI_RECIPROCO : 0), ordine: mescola(a.id) }))
    .sort((x, y) => y.punti - x.punti || x.ordine - y.ordine)
    .slice(0, quanti)
    .map((a) => a.id);
}

// Ordine di oggi di TUTTE le altre persone (#380 punto 2: dentro ogni gruppo della stanza viva): prima chi
// suggerimenti() propone, nel suo ordine; poi chi ne è escluso (3 chiamate, il mio «no») in ordine stabile del giorno.
// Nessuno sparisce: l'ordine non dice mai perché. Il diario non entra (nessun campo letto oltre a quelli di suggerimenti()).
export function ordineDelGiorno(altri, giorno) {
  const lista = Array.isArray(altri) ? altri : [];
  const primi = suggerimenti(lista, giorno, lista.length);
  const dentro = new Set(primi);
  const resto = lista.filter((a) => !dentro.has(a.id))
    .map((a) => ({ id: a.id, ordine: mescolaDelGiorno(giorno, a.id) }))
    .sort((x, y) => x.ordine - y.ordine)
    .map((a) => a.id);
  return [...primi, ...resto];
}

// «La richiameresti?» di una stanza → Map altra persona → { mio, suo }: l'ultima risposta sì/no di ciascun verso
// sulle chiamate tra «per» e l'altra persona («salta» e risposte vuote non contano). Solo per il server.
// chiamate: [{ chi, con, inizio }] · risposte: [{ utente_id, chiamata_chi, chiamata_inizio, risposta, aggiornata_il }]
export function richiamereiDa({ per, chiamate = [], risposte = [] }) {
  const conChi = new Map();
  for (const c of chiamate) {
    if (c.chi !== per && c.con !== per) continue;
    conChi.set(`${c.chi}|${new Date(c.inizio).getTime()}`, c.chi === per ? c.con : c.chi);
  }
  const ultime = new Map();
  for (const r of risposte) {
    if (r.risposta !== "si" && r.risposta !== "no") continue;
    const altra = conChi.get(`${r.chiamata_chi}|${new Date(r.chiamata_inizio).getTime()}`);
    if (!altra || (r.utente_id !== per && r.utente_id !== altra)) continue;
    const verso = r.utente_id === per ? "mio" : "suo";
    const chiave = `${altra}|${verso}`;
    const t = new Date(r.aggiornata_il).getTime() || 0;
    const prima = ultime.get(chiave);
    if (!prima || t >= prima.t) ultime.set(chiave, { altra, verso, si: r.risposta === "si", t });
  }
  const esito = new Map();
  for (const { altra, verso, si } of ultime.values()) {
    const x = esito.get(altra) || { mio: null, suo: null };
    x[verso] = si;
    esito.set(altra, x);
  }
  return esito;
}

// Affinità del questionario per il lavoro del lunedì: la stessa funzione testata nella #2 (spec v1.1).
export const affinitaDaQuestionari = (questionari) => (a, b) => affinitaQuestionario(questionari.get(a.id), questionari.get(b.id)) ?? 0;
