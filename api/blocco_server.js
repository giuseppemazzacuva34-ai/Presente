// Blocco scritto dal server (issue #4 spec v1, «Chiudi e segnala»; D32 A: immediato, definitivo, l'altra persona non
// lo sa). Una riga in public.blocchi con la chiave service_role (secret del Worker, mai nel telefono): solo chi e
// bloccato. Ripetibile: se il blocco c'è già non si crea un doppione. Se l'altra persona ha eliminato l'account la
// chiave esterna rifiuta la riga (nessun blocco: non c'è più). Nei log solo il codice di risposta, mai id o chiavi.

const URL_SUPABASE = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function bloccaDalServer(env, { chi, bloccato } = {}, f = fetch) {
  const base = String(env?.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const servizio = String(env?.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!URL_SUPABASE.test(base) || !servizio) return false;
  if (!UUID.test(chi || "") || !UUID.test(bloccato || "") || chi === bloccato) return false;
  try {
    const r = await f(`${base}/rest/v1/blocchi?on_conflict=chi,bloccato`, {
      method: "POST",
      headers: {
        apikey: servizio,
        authorization: `Bearer ${servizio}`,
        "content-type": "application/json",
        prefer: "return=minimal, resolution=ignore-duplicates",
      },
      body: JSON.stringify({ chi, bloccato }),
    });
    if (!r.ok) console.error("blocco dal server: risposta", r.status);
    return r.ok;
  } catch (e) {
    console.error("blocco dal server: errore", e && e.name);
    return false;
  }
}
