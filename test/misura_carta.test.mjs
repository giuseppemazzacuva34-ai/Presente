// Misura «carta sui due telefoni entro 1 secondo» (issue #4, criterio della spec: «Un tocco su "Carte" mostra la stessa
// carta sui due telefoni entro 1 secondo»). In locale, con la sentinella vera (sentinella.js) e un orologio finto: nessuna
// rete, nessun dato. Chi pesca la vede subito (la risposta del server la porta, vista.carta); l'altro telefono la vede
// alla prossima rilettura della sentinella, che durante la chiamata riparte 1 s DOPO la risposta precedente.
// Per ogni tempo di rete (andata e ritorno) si prova il tocco in 100 punti del giro di rilettura dell'altro telefono e si
// misura dopo quanto la carta compare lì. Il risultato (mediana e massimo) è scritto nella issue #4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { creaSentinella, IN_CHIAMATA_MS } from "../landing/app/moduli/sentinella.js";

// Orologio finto: i timer scattano in ordine di tempo; una lettura dura «rete» ms e il server risponde a metà strada.
async function misuraUnTocco({ rete, tocco }) {
  let adesso = 0;
  let id = 0;
  const timer = [];
  const setTimeout = (f, ms) => { timer.push({ id: ++id, f, quando: adesso + ms }); return id; };
  const clearTimeout = (x) => { const i = timer.findIndex((t) => t.id === x); if (i >= 0) timer.splice(i, 1); };
  const pausa = () => new Promise((r) => setImmediate(r));
  // Sul server la carta c'è da quando arriva la richiesta di chi pesca (tocco + metà del viaggio).
  const cartaSulServer = tocco + rete / 2;
  let vistaIl = null;
  const leggi = () => new Promise((risolvi) => {
    const letturaSulServer = adesso + rete / 2;
    setTimeout(() => risolvi({ ok: true, vista: { fase: "in_corso", carta: letturaSulServer >= cartaSulServer ? { testo: "x" } : null } }), rete);
  });
  const quando = (r) => { if (vistaIl === null && r?.vista?.carta) vistaIl = adesso; };
  const s = creaSentinella({ leggi, quando, pagina: null, setTimeout, clearTimeout });
  s.avvia();
  await pausa();
  while (vistaIl === null && adesso < 60000) {
    timer.sort((a, b) => a.quando - b.quando);
    const t = timer.shift();
    adesso = t.quando;
    t.f();
    await pausa(); await pausa();
  }
  s.ferma();
  return vistaIl - tocco;
}

async function misura(rete) {
  const giro = IN_CHIAMATA_MS + rete; // una lettura ogni (1 s + tempo di rete)
  const ritardi = [];
  // Si parte dal secondo giro (la sentinella è già in chiamata da un po').
  for (let i = 0; i < 100; i++) ritardi.push(await misuraUnTocco({ rete, tocco: 5 * giro + (i * giro) / 100 }));
  ritardi.sort((a, b) => a - b);
  return { mediana: ritardi[50], massimo: ritardi.at(-1), entro1s: ritardi.filter((x) => x <= 1000).length };
}

test("misura della carta: con la rete veloce (100 ms) di solito entro 1 s, ma non sempre", async () => {
  const m = await misura(100);
  assert.ok(m.mediana <= 1000, `mediana ${m.mediana} ms`);
  // Il caso peggiore è 1 s di attesa + due viaggi di rete: oltre il secondo.
  assert.ok(m.massimo > 1000 && m.massimo <= IN_CHIAMATA_MS + 2 * 100, `massimo ${m.massimo} ms`);
});

test("misura della carta: tabella per la issue #4 (mediana sotto 1 s fino a 300 ms di rete; massimo = 1 s + 2 viaggi)", async (t) => {
  for (const rete of [100, 200, 300, 500]) {
    const m = await misura(rete);
    t.diagnostic(`rete ${rete} ms: mediana ${Math.round(m.mediana)} ms, massimo ${Math.round(m.massimo)} ms, entro 1 s ${m.entro1s}/100`);
    assert.ok(m.massimo <= IN_CHIAMATA_MS + 2 * rete + 1, `rete ${rete}: massimo ${m.massimo}`);
    if (rete <= 300) assert.ok(m.mediana <= 1000, `rete ${rete}: mediana ${m.mediana}`);
  }
});
