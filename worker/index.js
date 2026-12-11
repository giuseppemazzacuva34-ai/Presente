// Worker di Presente: serve la landing (cartella /landing) e gestisce le due rotte dinamiche.
// Le pagine statiche sono servite direttamente da Cloudflare (gratis e senza limite); il Worker parte solo per
// /iscrizione, /conteggio, /meta/webhook, i link per canale /da/<canale>, la web app /app/ e la home "/" (vedi "run_worker_first" in wrangler.jsonc).
import { pulisciSquilliPersi } from "../api/squilli_persi.js";
import { iscrizione, completa } from "./iscrizione.js";
import { conteggio } from "./conteggio.js";
import { pagina } from "./pagina.js";
import { conSicurezza } from "./intestazioni.js";
import { homeConInvito } from "./invito.js";
import { pulisciGettoniScaduti } from "./gettoni.js";
import { assegnaCodiciMancanti } from "./codici_mancanti.js";
import { grazieConCitta } from "./grazie.js";
import { daCanale, contaVisita } from "./canale.js";
import { paginaDaMeta, PERCORSO_DA_META } from "./dameta.js";
import { richiestaAutomatica } from "./automatiche.js";
import { contaVisitaPagina, pixel, PERCORSO_PIXEL, segui, PERCORSO_SEGUI } from "./visite.js";
import { app, eApp } from "./app.js";
import { metaWebhook, PERCORSO_META } from "./meta.js";
import { apriPorteDellaSera } from "./sera_porte.js";
import { spedisciAvvisiSicurezza, CRON_AVVISI } from "./avvisi_sicurezza.js";
import { chiudiIncontriFiniti } from "./incontri_finiti.js";
import { pulisciBozzeSupporto } from "./bozze_supporto.js";
import { pulisciTestiUscita } from "./uscite_pulizia.js"; // #381, linea B: testi di «Lascia la stanza» dopo 30 giorni
import { pulisciVocaliFilo } from "./filo_pulizia.js"; // #360, linea C: vocali del Filo dopo 7 giorni
import { avvisoDiProva } from "./avviso_prova.js"; // #7, linea B: una email di prova nel minuto di AVVISO_PROVA

export default {
  // Ogni ora (cron in wrangler.jsonc, gratuito): codice invito personale a chi non ce l'ha ancora (D98 A).
  async scheduled(evento, env, ctx) {
    // Avvisi di sicurezza (#7, D139 A): il cron di ogni minuto fa solo questo; gli altri lavori restano sui loro orari.
    if (evento && evento.cron === CRON_AVVISI) {
      const avvisi = spedisciAvvisiSicurezza(env);
      if (ctx && ctx.waitUntil) ctx.waitUntil(avvisi);
      else await avvisi;
      const prova = avvisoDiProva(env, evento.scheduledTime); // #7, linea B: solo nel minuto di AVVISO_PROVA
      if (ctx && ctx.waitUntil) ctx.waitUntil(prova);
      else await prova;
      return;
    }
    // Sera delle porte (#5): anche domenica alle 21:00 di Roma (cron a parte in wrangler.jsonc); spenta senza ACCESSO_APP.
    // Incontri finiti (#6, buca): anche ogni ora, per chi non riapre l'app; spento senza ACCESSO_APP.
    const lavoro = Promise.all([assegnaCodiciMancanti(env), pulisciGettoniScaduti(env), apriPorteDellaSera(env), chiudiIncontriFiniti(env), pulisciBozzeSupporto(env), pulisciTestiUscita(env)]);
    if (ctx && ctx.waitUntil) ctx.waitUntil(lavoro);
    else await lavoro;
    // Segni «squillo perso» (#4 v1.5): via entro un'ora dalla chiusura della stanza (domenica 21:00); spento senza ACCESSO_APP.
    const squilliPersi = pulisciSquilliPersi(env);
    if (ctx && ctx.waitUntil) ctx.waitUntil(squilliPersi);
    else await squilliPersi;
    const vocaliFilo = pulisciVocaliFilo(env); // #360, linea C: vocali del Filo 7 giorni dopo la chiusura
    if (ctx && ctx.waitUntil) ctx.waitUntil(vocaliFilo);
    else await vocaliFilo;
  },
  async fetch(request, env, ctx) {
    const { pathname, hostname } = new URL(request.url);
    // Un solo indirizzo (controllo del 3/11): www porta a presenteincontri.app con 301. Solo GET e HEAD, così un modulo
    // inviato da una pagina www vecchia non perde i dati. I file statici su www li copre la regola di reindirizzamento
    // di Cloudflare (README, «Un solo indirizzo»); qui passano le pagine servite dal Worker.
    if (hostname === "www.presenteincontri.app" && (request.method === "GET" || request.method === "HEAD")) {
      const u = new URL(request.url);
      u.hostname = "presenteincontri.app";
      return new Response(null, { status: 301, headers: { location: u.toString() } });
    }
    // Contatore delle visite a "/" e "/grazie" (D43): solo totali, in sottofondo per non rallentare la pagina.
    const conteggioVisita = contaVisitaPagina(request, env);
    if (conteggioVisita) {
      if (ctx && ctx.waitUntil) ctx.waitUntil(conteggioVisita);
      else await conteggioVisita;
    }
    // Webhook di Meta per i commenti «BUIO» (docs/meta-webhook.md): nessuna intestazione HTML, risponde solo a Meta.
    if (pathname === PERCORSO_META) return await metaWebhook(request, env, ctx);
    // Misura vera (D79 A): l'immagine 1×1 che solo un browser vero scarica insieme alla pagina.
    if (pathname === PERCORSO_PIXEL) return await pixel(request, env, ctx);
    // Pulsante «Segui @presente_app» della pagina grazie (D82 A): conta il clic e rimanda a Instagram.
    if (pathname === PERCORSO_SEGUI) return conSicurezza(await segui(request, env, ctx));
    if (pathname === "/iscrizione") {
      if (request.method === "POST") return conSicurezza(await iscrizione(request, env));
      return conSicurezza(Response.redirect(new URL("/#iscriviti", request.url).toString(), 303));
    }
    // Passo 2 del modulo (D79 A): città e domande facoltative dopo l'iscrizione con sola email.
    if (pathname === "/completa") {
      if (request.method === "POST") return conSicurezza(await completa(request, env));
      return conSicurezza(Response.redirect(new URL("/grazie", request.url).toString(), 303));
    }
    // Link per canale (D26): /da/instagram, /da/tiktok, ... contano la visita e rimandano alla home.
    // /da/meta (D92 A): pagina «Sei in lista!» per chi arriva dal pulsante «Vai al sito» del modulo Meta v1.
    if ((pathname === PERCORSO_DA_META || pathname === PERCORSO_DA_META + "/") && (request.method === "GET" || request.method === "HEAD")) {
      if (request.method === "GET" && !richiestaAutomatica(request)) await contaVisita(env, "meta");
      return conSicurezza(paginaDaMeta(request));
    }
    if (pathname === "/da" || pathname.startsWith("/da/")) {
      const rimando = request.method === "GET" || request.method === "HEAD" ? await daCanale(request, env) : null;
      return conSicurezza(rimando || pagina("Pagina non trovata.", "Questo indirizzo non esiste. Dai un'occhiata alla nostra home.", 404));
    }
    // Web app installabile (Fase 2, #1): stessi file statici, ma con le intestazioni di sicurezza dell'app.
    if (eApp(pathname)) return await app(request, env);
    if (pathname === "/conteggio") return conSicurezza(await conteggio(env));
    // Home: il Worker parte qui solo per precompilare il codice dei link d'invito (?invito=CODICE).
    if (pathname === "/") return conSicurezza(await homeConInvito(request, env));
    // Pagina dopo l'iscrizione (D64): «<Città>: mancano N persone per aprire la tua stanza».
    if (pathname === "/grazie" || pathname === "/grazie.html") return conSicurezza(await grazieConCitta(request, env));
    return env.ASSETS.fetch(request);
  },
};
