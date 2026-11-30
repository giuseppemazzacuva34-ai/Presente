// Promemoria dell'incontro (issue #6, spec v1 del CPO del 3/11, passo 5: «Il giorno prima alle 18:00 e 2 ore prima»,
// testo «Domani alle <ora> incontri <nome> · <locale>»). Linea «sviluppatore-b».
// Solo il calcolo: quale promemoria tocca adesso e con quale testo. Non manda niente, non salva, non scrive log.
// D157 A (Giuseppe, 30/11): nella beta niente email; lo usa la riga in cima a «I vostri incontri» (vostri_incontri.js),
// mentre il calendario ha i suoi due promemoria nel file .ics (calendario_incontro.js).
// Scelte tecniche: tutto in ora di Roma (anche col cambio d'ora); il promemoria del giorno prima vale dalle 18:00
// a mezzanotte di quel giorno (dopo mezzanotte «Domani» sarebbe falso), quello delle 2 ore fino all'ora dell'incontro.
// Si leggono solo orario, nome e luogo: qualunque altro campo viene ignorato.

const FUSO = "Europe/Rome";
const MINUTO = 60 * 1000;
const DUE_ORE = 120 * MINUTO;
const ORA_GIORNO_PRIMA = 18;

export const TESTI_PROMEMORIA = Object.freeze({
  // Dalla spec (passo 5).
  giornoPrima: (ora, nome, luogo) => `Domani alle ${ora} incontri ${nome} · ${luogo}`,
  // Provvisorio (la spec dà un solo testo, che 2 ore prima direbbe «Domani»): da rivedere con «contenuti».
  dueOre: (ora, nome, luogo) => `Oggi alle ${ora} incontri ${nome} · ${luogo}`,
});

const ORA = new Intl.DateTimeFormat("it-IT", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const PARTI = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

// Giorno di Roma («AAAA-MM-GG») e ora di Roma (0-23) di un istante.
function aRoma(d) {
  const p = Object.fromEntries(PARTI.formatToParts(d).map((x) => [x.type, x.value]));
  return { giorno: `${p.year}-${p.month}-${p.day}`, ora: Number(p.hour) };
}

// Il giorno di Roma prima di quello dato («AAAA-MM-GG»), senza dipendere dal fuso del dispositivo.
function giornoPrima(giorno) {
  const d = new Date(`${giorno}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const testo = (v) => (typeof v === "string" ? v.trim() : "");

// { tipo: "giorno_prima" | "due_ore", testo } oppure null se adesso non tocca nessun promemoria o mancano dati.
export function promemoriaDovuto(dati, adesso = new Date()) {
  if (!dati || typeof dati !== "object") return null;
  const nome = testo(dati.nome);
  const luogo = testo(dati.luogo);
  const inizio = typeof dati.orario === "string" && dati.orario ? new Date(dati.orario) : null;
  if (!nome || !luogo || !inizio || !Number.isFinite(inizio.getTime())) return null;
  const ora = new Date(adesso);
  if (!Number.isFinite(ora.getTime()) || ora >= inizio) return null;
  const ore = ORA.format(inizio);

  if (inizio.getTime() - ora.getTime() <= DUE_ORE) {
    return { tipo: "due_ore", testo: TESTI_PROMEMORIA.dueOre(ore, nome, luogo) };
  }
  const qui = aRoma(ora);
  if (qui.giorno === giornoPrima(aRoma(inizio).giorno) && qui.ora >= ORA_GIORNO_PRIMA) {
    return { tipo: "giorno_prima", testo: TESTI_PROMEMORIA.giornoPrima(ore, nome, luogo) };
  }
  return null;
}
