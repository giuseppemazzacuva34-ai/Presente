// Questionario finale della beta (issue #8 v1.2 del CPO, punto 2; D159 A). Linea «sviluppatore», passo 2: la riga in
// cima all'app «Com'è andata la tua prima settimana?» e le 6 domande della v1.
// Il telefono chiede al database solo «lo vedo?» (questionario_beta_per_me: vero/falso; dice sì solo a chi è stato in
// una stanza della settimana, nella finestra di 7 giorni, se non ha già risposto) e scrive la propria risposta
// direttamente su public.questionario_beta con il proprio token: la regola per riga lascia passare solo la propria,
// una volta. Nessuno rilegge le risposte dal telefono, nemmeno chi le ha date; chi risponde lo dice solo il token.
// Niente salvataggi locali, niente log. Il modulo non tocca la pagina.

const MASSIMO = 500;

export const TESTI_QUESTIONARIO_BETA = Object.freeze({
  riga: "Com'è andata la tua prima settimana? 6 domande, 2 minuti.",
  rispondo: "Rispondo",
  nonOra: "Non ora",
  titolo: "La tua prima settimana",
  nota: "Facoltativo: rispondi solo a quello che vuoi. Le risposte non sono legate al tuo profilo.",
  domande: Object.freeze([
    Object.freeze({ id: "d1", tipo: "scala", da: 1, a: 5, testo: "Quanto ti è piaciuta la settimana?", min: "per niente", max: "moltissimo" }),
    Object.freeze({ id: "d2", tipo: "scala", da: 0, a: 10, testo: "Consiglieresti Presente! a un'amica o un amico?", min: "per niente", max: "sicuramente" }),
    Object.freeze({ id: "d3", tipo: "testo", testo: "In che punto ti sei fermata/o o hai avuto dubbi?" }),
    Object.freeze({ id: "d4", tipo: "scala", da: 1, a: 5, testo: "La chiamata solo voce ti ha fatto sentire a tuo agio?", min: "per niente", max: "moltissimo" }),
    Object.freeze({ id: "d5", tipo: "scala", da: 1, a: 5, testo: "Ti sei sentita/o al sicuro?", min: "per niente", max: "moltissimo" }),
    Object.freeze({ id: "d6", tipo: "testo", testo: "Una cosa da cambiare subito" }),
  ]),
  invia: "Invia",
  invio: "Invio…",
  chiudi: "Chiudi",
  grazie: "Grazie: ci aiuta a migliorare Presente!",
  errori: Object.freeze({
    vuoto: "Rispondi almeno a una domanda.",
    lungo: `Al massimo ${MASSIMO} caratteri.`,
    gia_risposto: "Hai già risposto: grazie!",
    chiuso: "Il questionario è chiuso.",
    accesso: "La sessione è scaduta: rientra con la tua email.",
    rete: "Non riusciamo a collegarci. Controlla la connessione e riprova.",
    rifiutato: "Non siamo riusciti a salvare. Riprova tra poco.",
  }),
});

const DOMANDE = TESTI_QUESTIONARIO_BETA.domande;

// Stessi limiti della tabella: scale intere nell'intervallo, testi da 1 a 500 caratteri, almeno una risposta.
// Escono solo d1…d6: mai chi risponde né date.
export function controllaRisposte(risposte) {
  const r = risposte && typeof risposte === "object" ? risposte : {};
  const corpo = {};
  for (const d of DOMANDE) {
    const v = r[d.id];
    if (v === undefined || v === null) continue;
    if (d.tipo === "scala") {
      if (!Number.isInteger(v) || v < d.da || v > d.a) return { ok: false, motivo: "non_valida" };
      corpo[d.id] = v;
    } else {
      if (typeof v !== "string") return { ok: false, motivo: "non_valida" };
      const t = v.trim();
      if (!t) continue;
      if (t.length > MASSIMO) return { ok: false, motivo: "lungo" };
      corpo[d.id] = t;
    }
  }
  if (!Object.keys(corpo).length) return { ok: false, motivo: "vuoto" };
  return { ok: true, corpo };
}

export function creaQuestionarioBeta({ supabaseUrl, supabaseAnonKey, token, fetch: f = globalThis.fetch }) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl || "") && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(supabaseUrl || "")) {
    throw new Error("Indirizzo Supabase non valido");
  }
  const base = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1`;

  async function richiesta(url, corpo, prefer) {
    const t = await Promise.resolve().then(token).catch(() => null);
    if (!t) return { motivo: "accesso" };
    const headers = { apikey: supabaseAnonKey, authorization: `Bearer ${t}`, "content-type": "application/json" };
    if (prefer) headers.prefer = prefer;
    try {
      return { r: await f(url, { method: "POST", headers, body: JSON.stringify(corpo) }) };
    } catch {
      return { motivo: "rete" };
    }
  }

  return {
    // { ok: true, visibile } oppure { ok: false, motivo }: nel dubbio la riga non si mostra.
    async perMe() {
      const { r, motivo } = await richiesta(`${base}/rpc/questionario_beta_per_me`, {});
      if (motivo) return { ok: false, motivo };
      if (r.status === 401) return { ok: false, motivo: "accesso" };
      if (!r.ok) return { ok: false, motivo: "lettura" };
      let v;
      try { v = await r.json(); } catch { return { ok: false, motivo: "lettura" }; }
      return typeof v === "boolean" ? { ok: true, visibile: v } : { ok: false, motivo: "lettura" };
    },
    // Una volta sola: { ok: true } oppure { ok: false, motivo: vuoto | lungo | non_valida | gia_risposto | chiuso | … }.
    async invia(risposte) {
      const c = controllaRisposte(risposte);
      if (!c.ok) return c;
      const { r, motivo } = await richiesta(`${base}/questionario_beta`, c.corpo, "return=minimal");
      if (motivo) return { ok: false, motivo };
      if (r.ok) return { ok: true };
      if (r.status === 401) return { ok: false, motivo: "accesso" };
      if (r.status === 409) return { ok: false, motivo: "gia_risposto" };
      if (r.status === 403) return { ok: false, motivo: "chiuso" };
      return { ok: false, motivo: "rifiutato" };
    },
  };
}

// La riga in cima all'app (D159 A): testo e due pulsanti.
export function vistaRigaQuestionario(h, { apri, nonOra } = {}) {
  const T = TESTI_QUESTIONARIO_BETA;
  return h("div", { classe: "riepilogo questionario-beta-riga", role: "region", "aria-label": T.titolo },
    h("p", {}, T.riga),
    h("div", { classe: "azioni-chiamata" },
      h("button", { classe: "bottone", type: "button", onclick: apri }, T.rispondo),
      h("button", { classe: "link", type: "button", onclick: nonOra }, T.nonOra)));
}

// Le 6 domande. stato: { risposte, invio, errore, inviato }. Le scale sono gruppi di pallini con la legenda (si
// cambiano con le frecce); ogni numero è dentro la sua etichetta. I testi hanno l'etichetta visibile sopra.
export function vistaQuestionario(h, stato = {}, { scegli, scrivi, invia, chiudi } = {}) {
  const T = TESTI_QUESTIONARIO_BETA;
  const r = stato.risposte || {};
  if (stato.inviato) {
    return h("section", { classe: "riepilogo questionario-beta", "aria-labelledby": "questionario-beta-titolo" },
      h("h2", { id: "questionario-beta-titolo" }, T.titolo),
      h("p", { role: "status" }, T.grazie),
      chiudi ? h("button", { classe: "link", type: "button", onclick: chiudi }, T.chiudi) : null);
  }
  const blocchi = DOMANDE.map((d, i) => {
    const numero = `${i + 1}. ${d.testo}`;
    if (d.tipo === "testo") {
      const id = `questionario-beta-${d.id}`;
      return h("div", { classe: "domanda-testo" },
        h("label", { for: id }, numero),
        h("textarea", { id, classe: "racconto-segnala", maxlength: String(MASSIMO), rows: "3", disabled: stato.invio,
          oninput: (e) => scrivi && scrivi(d.id, e.target.value) }, typeof r[d.id] === "string" ? r[d.id] : ""));
    }
    const valori = Array.from({ length: d.a - d.da + 1 }, (_, k) => d.da + k);
    return h("fieldset", { classe: "scala-questionario" },
      h("legend", {}, numero),
      h("p", { classe: "nota" }, `${d.da} = ${d.min} · ${d.a} = ${d.max}`),
      h("div", { classe: "scala-valori" }, valori.map((v) => h("label", { classe: "casella" },
        h("input", { type: "radio", name: `questionario-beta-${d.id}`, value: String(v), checked: r[d.id] === v, disabled: stato.invio,
          onchange: () => scegli && scegli(d.id, v) }), String(v)))));
  });
  return h("section", { classe: "riepilogo questionario-beta", "aria-labelledby": "questionario-beta-titolo" },
    h("h2", { id: "questionario-beta-titolo" }, T.titolo),
    h("p", { classe: "nota" }, T.nota),
    blocchi,
    stato.errore ? h("p", { classe: "errore", role: "alert" }, stato.errore) : null,
    h("div", { classe: "azioni-chiamata" },
      h("button", { classe: "bottone", type: "button", disabled: stato.invio, onclick: invia }, stato.invio ? T.invio : T.invia),
      h("button", { classe: "link", type: "button", disabled: stato.invio, onclick: chiudi }, T.chiudi)));
}
