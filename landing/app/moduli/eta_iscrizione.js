// #3 spec v1.5 DEFINITIVA (D146 A, 22/11) punto 1: al passo «Data di nascita» si entra solo con 18–60 anni compiuti.
// Il database rifiuta comunque la data oltre i 60 anni (migrazione 20261208231500_eta_18_60.sql).

export const ETA_MIN = 18;
export const ETA_MAX = 60;

export const TESTI_OLTRE = Object.freeze({
  titolo: "Per ora Presente è per chi ha tra 18 e 60 anni. Ci dispiace.",
  testo: "Non abbiamo salvato la tua data di nascita.",
  testoElimina: "Se vuoi, puoi anche eliminare il tuo account.",
  esci: "Esci",
  elimina: "Elimina il mio account",
});

// "AAAA-MM-GG" → "ok" | "minorenne" | "oltre" | "non_valida" (data inesistente o prima del 1920).
export function esitoNascita(data, oggi = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(data || ""));
  if (!m) return "non_valida";
  const [a, me, g] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(a, me - 1, g);
  if (d.getFullYear() !== a || d.getMonth() !== me - 1 || d.getDate() !== g || a < 1920) return "non_valida";
  let eta = oggi.getFullYear() - a;
  const mesi = oggi.getMonth() - (me - 1);
  if (mesi < 0 || (mesi === 0 && oggi.getDate() < g)) eta--;
  if (eta < ETA_MIN) return "minorenne";
  if (eta > ETA_MAX) return "oltre";
  return "ok";
}
