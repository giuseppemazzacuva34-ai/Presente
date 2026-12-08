// Email di prova degli avvisi di sicurezza (Fase 2, #7 spec v1.1; D139 A). Linea «sviluppatore-b».
// Richiesta del Coordinatore del 25/11, dopo che Giuseppe ha inserito BREVO_API_KEY ed EMAIL_SICUREZZA (az-brevo-chiave):
// controllare che gli avvisi arrivino davvero alla casella della sicurezza prima della beta.
// Il cron di ogni minuto (CRON_AVVISI) manda UNA email solo nel minuto scritto in AVVISO_PROVA (wrangler.jsonc,
// formato AAAA-MM-GGThh:mmZ, ora UTC): passato quel minuto non parte più nulla. Con "ogni giorno hh:mmZ" ne manda una
// al giorno in quel minuto finché un esito non è «spedito». Funziona anche con l'app spenta perché
// non tocca il database né gli utenti: solo la casella della sicurezza. Nel testo nessun dato; nei log solo codici.

const ATTESA_MS = 10000;
const MITTENTE = { name: "Presente · sicurezza", email: "ciao@presenteincontri.app" }; // come avvisi_sicurezza.js
const MINUTO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;
// Modo «ogni giorno» (richiesta del Coordinatore dell'8/12): AVVISO_PROVA = "ogni giorno hh:mmZ" (ora UTC).
// Una email al giorno in quel minuto finché in D1 non c'è un esito «spedito»; poi si ferma da sola.
const OGNI_GIORNO = /^ogni giorno ([01]\d|2[0-3]):([0-5]\d)Z$/;
const GIA_SPEDITO = "SELECT 1 AS si FROM esiti_prova_avvisi WHERE esito = 'spedito' LIMIT 1";

export const TESTO_PROVA = Object.freeze({
  oggetto: "Presente · avviso di sicurezza (prova)",
  testo: [
    "Questa è un'email di prova degli avvisi di sicurezza di Presente.",
    "Non c'è niente da guardare: serve solo a controllare che gli avvisi arrivino a questa casella.",
    "",
    "Se qualcuno è in pericolo, il riferimento resta il 112.",
  ].join("\n"),
});

// Esito della prova in D1 (richiesta del Coordinatore del 1/12: i log del Worker non restano salvati).
// Solo minuto della prova, esito, codice HTTP e codice d'errore di Brevo (es. «unauthorized»): mai indirizzi, testi o messaggi.
const SCHEMA_ESITI = "CREATE TABLE IF NOT EXISTS esiti_prova_avvisi (minuto TEXT NOT NULL, esito TEXT NOT NULL, http INTEGER NOT NULL, codice TEXT NOT NULL, il TEXT NOT NULL DEFAULT (datetime('now')))";
const SALVA_ESITO = "INSERT INTO esiti_prova_avvisi (minuto, esito, http, codice) VALUES (?, ?, ?, ?)";
const soloCodice = (v) => String(v || "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 40);

async function salvaEsito(env, minuto, esito, http = 0, codice = "") {
  if (!env.DB) return;
  try {
    await env.DB.prepare(SCHEMA_ESITI).run();
    await env.DB.prepare(SALVA_ESITO).bind(minuto, esito, http, soloCodice(codice)).run();
  } catch (e) {
    console.error("avviso di prova: esito non salvato", e && e.name);
  }
}

// true se una prova è già stata spedita. Senza database, o se la lettura non riesce, si riprova (false).
async function giaSpedito(env) {
  if (!env.DB) return false;
  try {
    await env.DB.prepare(SCHEMA_ESITI).run();
    return Boolean(await env.DB.prepare(GIA_SPEDITO).first());
  } catch (e) {
    console.error("avviso di prova: esiti non letti", e && e.name);
    return false;
  }
}

// Il minuto della prova che vale per «quando», nel formato AAAA-MM-GGThh:mmZ; "" se in quel minuto non c'è prova.
function minutoDellaProva(prova, quando) {
  const minutoEvento = Math.floor(quando / 60000);
  if (MINUTO.test(prova)) return minutoEvento === Math.floor(Date.parse(prova.replace("Z", ":00Z")) / 60000) ? prova : "";
  const g = OGNI_GIORNO.exec(prova);
  if (!g) return "";
  const d = new Date(minutoEvento * 60000);
  if (d.getUTCHours() !== Number(g[1]) || d.getUTCMinutes() !== Number(g[2])) return "";
  return `${d.toISOString().slice(0, 10)}T${g[1]}:${g[2]}Z`;
}

async function codiceBrevo(r) {
  try {
    const j = await r.json();
    return j && typeof j.code === "string" ? j.code : "";
  } catch {
    return "";
  }
}

// quando: ms dell'evento del cron.
// Restituisce { esito: "spento" | "gia_spedito" | "segreti_mancanti" | "spedito" | "errore" }.
export async function avvisoDiProva(env, quando, f = fetch) {
  const valore = env && typeof env.AVVISO_PROVA === "string" ? env.AVVISO_PROVA.trim() : "";
  if (!Number.isFinite(quando)) return { esito: "spento" };
  const prova = minutoDellaProva(valore, quando);
  if (!prova) return { esito: "spento" };
  if (OGNI_GIORNO.test(valore) && (await giaSpedito(env))) return { esito: "gia_spedito" };
  if (!env.BREVO_API_KEY || !env.EMAIL_SICUREZZA) {
    console.error("avviso di prova: segreti mancanti");
    await salvaEsito(env, prova, "segreti_mancanti");
    return { esito: "segreti_mancanti" };
  }
  try {
    const r = await f("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env.BREVO_API_KEY, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ sender: MITTENTE, to: [{ email: String(env.EMAIL_SICUREZZA).trim() }], subject: TESTO_PROVA.oggetto, textContent: TESTO_PROVA.testo }),
      signal: AbortSignal.timeout(ATTESA_MS),
    });
    if (!r.ok) {
      console.error(`avviso di prova: brevo risposta ${r.status}`);
      await salvaEsito(env, prova, "errore", r.status, await codiceBrevo(r));
      return { esito: "errore" };
    }
    console.log("avviso di prova: spedito");
    await salvaEsito(env, prova, "spedito", r.status);
    return { esito: "spedito" };
  } catch (e) {
    console.error("avviso di prova: errore", e && e.name);
    await salvaEsito(env, prova, "errore", 0, e && e.name);
    return { esito: "errore" };
  }
}
