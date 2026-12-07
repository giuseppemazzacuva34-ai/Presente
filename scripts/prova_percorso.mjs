// Prova del percorso del tester IN PRODUZIONE (#8, priorità 3 del 30/11: «rifai il percorso vero, non solo test e prova.html»).
// Gira dalla GitHub Action «Prova percorso» (.github/workflows/prova-percorso.yml), solo a mano; costo zero.
//   node scripts/prova_percorso.mjs [https://presenteincontri.app]
// Cosa prova, senza dati personali e senza lasciare tracce:
//   1. app       → /app/ risponde 200 con la pagina dell'app
//   2. config    → /app/config.json dice accesso acceso in modo «tester» (le chiavi Supabase sono a posto)
//   3. accesso_senza_origine → /app/api/accesso rifiuta chi non arriva dal nostro sito (403)
//   4. fuori_elenco  → un indirizzo .invalid senza invito riceve «non_aperto»: nessuna email, nessun account
//      (la risposta passa dal database: email_invitata)
//   5. invito_inesistente → lo stesso indirizzo con un codice che non esiste riceve «invito_assente»
//      (la risposta passa dal database: stato_invito_tester)
//   6. api_senza_token → un'API dell'app senza token risponde 401
//   7. questionario_beta → il modulo del questionario finale della beta (#596) è pubblicato (200, contiene
//      creaQuestionarioBeta). Le domande si vedono solo nella finestra in questionario_beta_finestra.
// Non tocca «/» (conterebbe una visita), né /iscrizione o /completa (lista d'attesa). 3 richieste ad /app/api/accesso
// (il limite è 5 al minuto). La parte «profilo completo → stanza» la dice la Action «Stanze» in modo prova (solo numeri).

export const EMAIL_PROVA = "prova-percorso@presente.invalid";
export const INVITO_INESISTENTE = "ZZZZZ22222";
const ORIGINE = "https://presenteincontri.app";

async function chiedi(f, url, opzioni) {
  try {
    const r = await f(url, { ...opzioni, signal: AbortSignal.timeout(20000) });
    let corpo = null;
    const testo = await r.text();
    try { corpo = JSON.parse(testo); } catch { corpo = testo; }
    return { stato: r.status, corpo };
  } catch {
    return null;
  }
}

function accesso(base, corpo, conOrigine = true) {
  const headers = { "content-type": "application/json" };
  if (conOrigine) headers.origin = new URL(base).origin;
  return [`${base}/app/api/accesso`, { method: "POST", headers, body: JSON.stringify(corpo) }];
}

const motivo = (r) => (r && r.corpo && typeof r.corpo === "object" ? String(r.corpo.motivo ?? (r.corpo.ok ? "ok" : "")) : "");

export async function provaPercorso({ base = ORIGINE, f = fetch } = {}) {
  base = base.replace(/\/+$/, "");
  const esiti = [];
  const passo = (nome, r, giusto, visto) => esiti.push(r ? { passo: nome, ok: Boolean(giusto(r)), visto: visto(r) } : { passo: nome, ok: false, visto: "rete" });

  const app = await chiedi(f, `${base}/app/`, { method: "GET" });
  passo("app", app, (r) => r.stato === 200 && typeof r.corpo === "string" && /presente/i.test(r.corpo), (r) => String(r.stato));

  const cfg = await chiedi(f, `${base}/app/config.json?prova=${Date.now()}`, { method: "GET" });
  passo("config", cfg, (r) => r.stato === 200 && r.corpo?.accesso === true && r.corpo?.modo === "tester",
    (r) => `${r.stato} accesso=${r.corpo?.accesso} modo=${r.corpo?.modo ?? "-"}`);

  const senza = await chiedi(f, ...accesso(base, { email: EMAIL_PROVA }, false));
  passo("accesso_senza_origine", senza, (r) => r.stato === 403, (r) => `${r.stato} ${motivo(r)}`);

  const fuori = await chiedi(f, ...accesso(base, { email: EMAIL_PROVA }));
  passo("fuori_elenco", fuori, (r) => r.stato === 200 && motivo(r) === "non_aperto", (r) => `${r.stato} ${motivo(r)}`);

  const invito = await chiedi(f, ...accesso(base, { email: EMAIL_PROVA, invito: INVITO_INESISTENTE }));
  passo("invito_inesistente", invito, (r) => r.stato === 200 && motivo(r) === "invito_assente", (r) => `${r.stato} ${motivo(r)}`);

  const api = await chiedi(f, `${base}/app/api/chiavi`, { method: "GET" });
  passo("api_senza_token", api, (r) => r.stato === 401, (r) => `${r.stato} ${motivo(r)}`);

  const qb = await chiedi(f, `${base}/app/moduli/questionario_beta.js?prova=${Date.now()}`, { method: "GET" });
  passo("questionario_beta", qb, (r) => r.stato === 200 && typeof r.corpo === "string" && r.corpo.includes("creaQuestionarioBeta"),
    (r) => String(r.stato));

  return esiti;
}

export function riassunto(esiti) {
  const righe = ["| Passo | Esito | Visto |", "|---|---|---|", ...esiti.map((e) => `| ${e.passo} | ${e.ok ? "✅" : "❌"} | ${e.visto} |`)];
  return { ok: esiti.every((e) => e.ok), tabella: righe.join("\n") };
}

async function principale() {
  const base = process.argv[2] || ORIGINE;
  const r = riassunto(await provaPercorso({ base }));
  console.log(r.tabella);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import("node:fs");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Percorso del tester in produzione\n\n${r.tabella}\n`);
  }
  if (!r.ok) process.exit(1);
}

const { fileURLToPath } = await import("node:url");
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) principale();
