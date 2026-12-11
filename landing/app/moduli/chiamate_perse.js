// «Chiamata persa» nella web app (issue #4, spec v1.5 del CPO dell'11/12, punto 1). Senza push (D159 A): chi aveva
// l'app chiusa lo scopre alla riapertura, con una riga in cima alla stanza (come gli avvisi delle porte).
// - Una persona: «<nome> ha provato a chiamarti alle 18:42.» con «Richiama» e «Ho capito».
// - Più persone: «Hai N chiamate perse.» con «Vedi» (elenco nome e ora, dal più recente, ognuno con «Richiama») e «Ho capito».
// «Richiama» porta alla scheda della persona con il suo «Chiama» normale (limiti e testi della v1.3).
// Il server dà solo id e ora (GET /app/api/chiamata/perse); il nome è quello che la stanza già mostra: chi non c'è più
// tra le persone visibili (bloccato, uscito) non compare. Una lettura all'avvio e una ogni volta che l'app torna
// visibile; niente timer, niente salvataggi locali. Pagina e chiamata si passano da fuori, così si prova con node --test.

export const TESTI_PERSE = Object.freeze({
  una: "<nome> ha provato a chiamarti alle <ora>.",
  piu: "Hai <n> chiamate perse.",
  riga: "<nome> · <ora>",
  richiama: "Richiama",
  etichettaRichiama: "Richiama <nome>",
  hoCapito: "Ho capito",
  vedi: "Vedi",
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ORA = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export function oraDiRoma(iso) {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? ORA.format(new Date(t)) : "";
}

// Le righe da mostrare: solo persone che la stanza mostra (nomi: Map id → nome), una per persona, nell'ordine del server.
export function righePerse(perse, nomi) {
  if (!Array.isArray(perse) || !nomi) return [];
  const viste = new Set();
  const righe = [];
  for (const x of perse) {
    const chi = String(x?.chi || "");
    const ora = oraDiRoma(x?.quando);
    if (!UUID.test(chi) || !ora || viste.has(chi) || !nomi.has(chi)) continue;
    viste.add(chi);
    righe.push({ chi, nome: nomi.get(chi), ora });
  }
  return righe;
}

export function creaChiamatePerse({ chiamata, aggiorna = () => {}, pagina = null }) {
  let attiva = false;
  let inLettura = null;
  let perse = [];
  let aperto = false;
  const visibile = () => !pagina || pagina.visibilityState === "visible";
  const ridisegna = () => { try { aggiorna(); } catch { /* la vista non deve fermare la lettura */ } };

  function leggi() {
    if (!attiva || !visibile()) return Promise.resolve();
    if (inLettura) return inLettura;
    inLettura = (async () => {
      let r = null;
      try { r = await chiamata.perse(); } catch { r = null; }
      if (r && r.ok === true && Array.isArray(r.perse)) perse = r.perse;
      else if (r && (r.motivo === "spento" || r.motivo === "accesso")) perse = [];
      inLettura = null;
      ridisegna();
    })();
    return inLettura;
  }

  const cambioVisibilita = () => leggi();

  return {
    avvia() {
      if (attiva) return inLettura || Promise.resolve();
      attiva = true;
      pagina?.addEventListener("visibilitychange", cambioVisibilita);
      return leggi();
    },
    ferma() {
      attiva = false;
      pagina?.removeEventListener("visibilitychange", cambioVisibilita);
    },
    subito: () => leggi(),
    vedi() { aperto = !aperto; ridisegna(); },
    // «Ho capito»: la riga sparisce subito; se il server non risponde torna alla prossima apertura.
    async hoCapito(chi = null) {
      perse = chi ? perse.filter((x) => x && x.chi !== chi) : [];
      aperto = false;
      ridisegna();
      try { await chiamata.persaVista(chi); } catch { /* niente da fare */ }
    },
    modello: () => ({ perse, aperto }),
  };
}

// La riga in cima alla stanza. nomi: Map id → nome delle persone visibili; richiama(id): apre la scheda della persona.
export function vistaChiamatePerse(h, cp, { nomi, richiama } = {}) {
  if (!cp || typeof richiama !== "function") return null;
  const { perse, aperto } = cp.modello();
  const righe = righePerse(perse, nomi);
  if (!righe.length) return null;
  const bottone = (testo, onclick, extra = {}) => h("button", { classe: "bottone-secondario", type: "button", onclick, ...extra }, testo);
  const tastoRichiama = (r) => bottone(TESTI_PERSE.richiama, () => richiama(r.chi),
    { "aria-label": TESTI_PERSE.etichettaRichiama.replace("<nome>", r.nome) });
  if (righe.length === 1) {
    const [r] = righe;
    return h("div", { classe: "chiavi-sera avvisi-porte chiamate-perse" },
      h("div", { classe: "porta-aperta" },
        h("p", { role: "status" }, h("strong", {}, TESTI_PERSE.una.replace("<nome>", r.nome).replace("<ora>", r.ora))),
        tastoRichiama(r),
        bottone(TESTI_PERSE.hoCapito, () => cp.hoCapito(r.chi))));
  }
  return h("div", { classe: "chiavi-sera avvisi-porte chiamate-perse" },
    h("div", { classe: "porta-aperta" },
      h("p", { role: "status" }, h("strong", {}, TESTI_PERSE.piu.replace("<n>", String(righe.length)))),
      bottone(TESTI_PERSE.vedi, () => cp.vedi(), { "aria-expanded": aperto ? "true" : "false", "aria-controls": "chiamate-perse-elenco" }),
      bottone(TESTI_PERSE.hoCapito, () => cp.hoCapito(null)),
      aperto ? h("ul", { classe: "compagni", id: "chiamate-perse-elenco" }, righe.map((r) =>
        h("li", { classe: "compagno" },
          h("div", {}, h("span", {}, TESTI_PERSE.riga.replace("<nome>", r.nome).replace("<ora>", r.ora))),
          tastoRichiama(r)))) : null));
}
