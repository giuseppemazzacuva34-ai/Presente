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
  // Collegamento al «Contesta» della v1.3 dal foglio «Perché?» (punto 3). Etichetta provvisoria: la spec non la dà.
  contesta: "Vai a «Contesta»",
});

// Esito del controllo (punto 5 della v1.5): per ora solo «Verificata». «Non corrisponde» arriva con la foto (D160).
export const TESTI_ESITO_FOTO = Object.freeze({
  verificata: "Tutto a posto: puoi di nuovo entrare nelle stanze.",
  ok: "Ho capito",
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
    // { ok: true, esito: "verificata" | null } oppure { ok: false, motivo }. Una forma sconosciuta non si mostra.
    async leggiEsito() {
      const t = await leggiToken();
      if (!t) return { ok: false, motivo: "accesso" };
      let r;
      try {
        r = await f(`${PERCORSO}?esito_foto=1`, { method: "GET", headers: { authorization: `Bearer ${t}` } });
      } catch {
        return { ok: false, motivo: "rete" };
      }
      if (r.status === 401) return { ok: false, motivo: "accesso" };
      if (!r.ok) return { ok: false, motivo: "lettura" };
      let corpo;
      try { corpo = await r.json(); } catch { return { ok: false, motivo: "lettura" }; }
      if (corpo && corpo.ok === true && (corpo.esito === null || corpo.esito === "verificata")) return { ok: true, esito: corpo.esito };
      return { ok: false, motivo: "lettura" };
    },
    // «Ho capito»: l'esito non torna più. Il server sa chi è dal token.
    async esitoVisto() {
      const t = await leggiToken();
      if (!t) return { ok: false, motivo: "accesso" };
      let r;
      try {
        r = await f(PERCORSO, { method: "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
          body: JSON.stringify({ azione: "esito_foto_visto" }) });
      } catch {
        return { ok: false, motivo: "rete" };
      }
      if (r.status === 401) return { ok: false, motivo: "accesso" };
      return r.ok ? { ok: true } : { ok: false, motivo: "salvataggio" };
    },
  };
}

// Passo 6: la riga dell'esito «Verificata», una volta sola, al posto dell'avviso. ok() = «Ho capito».
export function vistaEsitoFoto(h, esito, { ok } = {}) {
  if (esito !== "verificata") return null;
  const E = TESTI_ESITO_FOTO;
  return h("div", { classe: "riepilogo controllo-foto-esito", role: "status" },
    h("p", {}, E.verificata),
    h("button", { classe: "bottone-secondario", type: "button", onclick: ok }, E.ok));
}

// Passo 3: l'avviso in home, sopra «Ci sarò lunedì». «Perché?» apre un foglio sotto l'avviso, chiudibile con «Chiudi»
// o con Esc. «Fai la foto» arriva con la foto di controllo (D160). h è la funzione della pagina che crea gli elementi.
// contesta: funzione che porta al riquadro «Dopo i tuoi incontri»; senza un «No» contestabile non si passa e il
// pulsante non c'è.
export function vistaAvvisoControllo(h, avviso, { perche = false, apri, chiudi, contesta = null } = {}) {
  if (!avviso) return null;
  const T = TESTI_CONTROLLO_FOTO;
  const id = "controllo-foto-perche";
  return h("div", { classe: "riepilogo controllo-foto", role: "region", "aria-label": avviso.titolo },
    h("p", {}, h("strong", {}, avviso.titolo)),
    h("p", {}, avviso.testo),
    avviso.scaduto ? h("p", { classe: "nota" }, avviso.scaduto) : null,
    h("button", { classe: "link", type: "button", "aria-expanded": perche ? "true" : "false", "aria-controls": id,
      onclick: perche ? chiudi : apri }, T.perche),
    perche
      ? h("div", { id, classe: "foglio-perche", tabindex: "-1", onkeydown: (e) => { if (e && e.key === "Escape") chiudi(); } },
        h("p", {}, T.foglioPerche),
        typeof contesta === "function" ? h("button", { classe: "link", type: "button", onclick: contesta }, T.contesta) : null,
        h("button", { classe: "bottone-secondario", type: "button", onclick: chiudi }, T.chiudi))
      : null);
}
