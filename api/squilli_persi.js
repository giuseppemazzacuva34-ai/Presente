// «Chiamata persa» nella beta (issue #4, spec v1.5 del CPO dell'11/12, punto 1; D159 A: niente push, niente email).
// Letture e scritture dei segni «squillo perso» (tabella public.squilli_persi, migrazione 20261211130000). Solo il
// server, con la chiave service_role (secret del Worker, mai nel telefono). In entrata e in uscita solo id e orari:
// il nome lo mostra l'app con i dati della stanza che già ha. Nei log solo codici di risposta, mai id.

const URL_SUPABASE = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ATTESA_MS = 1500;
const ATTESA_LAVORO_MS = 10000;

function server(env) {
  const base = String(env?.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const chiave = String(env?.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return URL_SUPABASE.test(base) && chiave ? { base, chiave } : null;
}

// Una RPC: il valore restituito dal database, oppure undefined per qualunque problema.
async function rpc(env, nome, corpo, f, ms = ATTESA_MS) {
  const s = server(env);
  if (!s) return undefined;
  let timer;
  try {
    const r = await Promise.race([
      f(`${s.base}/rest/v1/rpc/${nome}`, {
        method: "POST",
        headers: { apikey: s.chiave, authorization: `Bearer ${s.chiave}`, "content-type": "application/json" },
        body: JSON.stringify(corpo),
      }),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error("tempo scaduto")), ms); }),
    ]);
    if (!r.ok) {
      console.error("squilli persi: risposta", r.status);
      return undefined;
    }
    return await r.json();
  } catch (e) {
    console.error("squilli persi: errore", e && e.name);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

const istante = (x) => {
  const d = new Date(x);
  return typeof x === "string" && Number.isFinite(d.getTime()) ? d.toISOString() : null;
};

// Dal Durable Object della chiamata, allo scadere dello squillo. true = fatto (anche «fuori»: non più nella stessa
// stanza, nulla da segnare), false = da riprovare.
export async function segnaSquilloPerso(env, perso, f = fetch) {
  const quando = istante(perso?.quando);
  if (!perso || !UUID.test(perso.chi || "") || !UUID.test(perso.con || "") || !quando) return false;
  const r = await rpc(env, "segna_squillo_perso", { p_chi: perso.chi, p_con: perso.con, p_quando: quando }, f);
  return r === "ok" || r === "fuori";
}

// Le chiamate perse da mostrare a «per», dalla più recente: [{ chi, quando }] oppure null se il database non risponde.
export async function chiamatePerse(env, per, f = fetch) {
  if (!UUID.test(per || "")) return null;
  const righe = await rpc(env, "chiamate_perse", { p_utente: per }, f);
  if (!Array.isArray(righe)) return null;
  return righe
    .map((x) => ({ chi: String(x?.chi || ""), quando: istante(x?.quando) }))
    .filter((x) => UUID.test(x.chi) && x.quando);
}

// «Ho capito»: toglie la riga di «chi» (o tutte, con chi null). true se il database ha risposto.
export async function chiamataPersaVista(env, per, chi, f = fetch) {
  if (!UUID.test(per || "") || (chi !== null && !UUID.test(chi || ""))) return false;
  const r = await rpc(env, "chiamata_persa_vista", { p_utente: per, p_chi: chi }, f);
  return Number.isInteger(r);
}

// Lavoro orario del Worker: cancella i segni delle stanze chiuse (entro un'ora dalle 21:00 della domenica).
// Spento finché ACCESSO_APP non vale «si» o «tester». Restituisce solo numeri, mai eccezioni.
export async function pulisciSquilliPersi(env, f = fetch) {
  const accesso = String(env?.ACCESSO_APP || "").trim();
  if (accesso !== "si" && accesso !== "tester") return { esito: "spento" };
  const n = await rpc(env, "pulisci_squilli_persi", {}, f, ATTESA_LAVORO_MS);
  return Number.isInteger(n) ? { esito: "fatto", squilli_persi: n } : { esito: "errore" };
}
