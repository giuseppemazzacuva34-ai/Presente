// «Foto non sue»: l'avviso in home quando le proprie foto sono in controllo (issue #6, spec v1.5 del CPO del 4/12;
// D20 A, D51 A). Passo 2 della linea «sviluppatore-b». Legge GET /app/api/incontro?controllo_foto=1
// (worker/incontro_api.js → controllo_foto): arrivano solo { attivo, scaduto }, mai chi ha risposto «No», quando o in
// quale incontro. La foto di controllo (fotocamera, revisione, esiti) è un passo successivo e aspetta D160.
// Niente salvataggi locali, niente log. Non tocca la pagina.

const PERCORSO = "/app/api/incontro";

export const TESTI_CONTROLLO_FOTO = Object.freeze({
  titolo: "Le tue foto sono in controllo",
  testo: "Due persone che hai incontrato non hanno riconosciuto le tue foto. Succede: foto vecchie, luce diversa. Per tornare nelle stanze ti basta una foto scattata adesso.",
  faiFoto: "Fai la foto",
  perche: "Perché?",
  foglioPerche: "Dopo un incontro chiediamo a tutti: «Le foto erano davvero sue?». Quando due persone diverse rispondono no, controlliamo. Non sappiamo e non ti diremo chi ha risposto. Se pensi che un no sia sbagliato, puoi contestarlo dal tuo profilo.",
  ciSaro: "Per ora non puoi entrare in una nuova stanza: prima serve la foto.",
  scaduto: "Il tempo consigliato è passato: puoi mandare la foto quando vuoi.",
  chiudi: "Chiudi",
});

// Cosa mostrare in home: null senza controllo, altrimenti titolo, testo e (dopo i 7 giorni) la riga sul tempo passato.
export function avvisoControllo(controllo) {
  if (!controllo || controllo.attivo !== true) return null;
  const T = TESTI_CONTROLLO_FOTO;
  return { titolo: T.titolo, testo: T.testo, scaduto: controllo.scaduto === true ? T.scaduto : null };
}

export function creaControlloFoto({ token, fetch: f = globalThis.fetch }) {
  const leggiToken = () => Promise.resolve().then(token).catch(() => null);
  return {
    // { ok: true, controllo: { attivo, scaduto } } oppure { ok: false, motivo: "accesso" | "rete" | "lettura" }.
    async leggi() {
      const t = await leggiToken();
      if (!t) return { ok: false, motivo: "accesso" };
      let r;
      try {
        r = await f(`${PERCORSO}?controllo_foto=1`, { method: "GET", headers: { authorization: `Bearer ${t}` } });
      } catch {
        return { ok: false, motivo: "rete" };
      }
      if (r.status === 401) return { ok: false, motivo: "accesso" };
      if (!r.ok) return { ok: false, motivo: "lettura" };
      let corpo;
      try { corpo = await r.json(); } catch { return { ok: false, motivo: "lettura" }; }
      const c = corpo && corpo.ok === true ? corpo.controllo : null;
      if (!c || typeof c !== "object") return { ok: false, motivo: "lettura" };
      if (c.attivo === false) return { ok: true, controllo: { attivo: false, scaduto: false } };
      if (c.attivo === true && typeof c.scaduto === "boolean") return { ok: true, controllo: { attivo: true, scaduto: c.scaduto } };
      return { ok: false, motivo: "lettura" };
    },
  };
}
