# Controllo automatico di accessibilità delle schermate della chiamata (issue #4, criterio «contrasto ≥ 4.5:1 e tastiera»,
# spec v1.3 e v1.4). Usa la prova dell'app (/app/prova.html: persone e dati finti, niente microfono, niente rete esterna).
# Uso: node scripts/server_locale.mjs "$PWD" &  poi
#      python3 scripts/prova_accessibilita_chiamata.py <cartella per le schermate> <percorso di axe.min.js>
# axe-core (https://github.com/dequelabs/axe-core, MPL-2.0) non entra nel repository: si scarica a parte con
#      npm i axe-core@4.10.2 in una cartella di lavoro, e si passa il file axe.min.js.
# Per ogni schermata: regole WCAG 2.0/2.1/2.2 A e AA di axe (contrasto compreso) e prova della tastiera (con Tab si
# raggiunge ogni pulsante visibile, e chi ha il fuoco ha un contorno visibile). Esce con 1 se trova problemi.
import asyncio, sys, re, json, io
from PIL import Image
from playwright.async_api import async_playwright

S, AXE = sys.argv[1], sys.argv[2]
REGOLE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

# Tab fino a 80 volte: per ogni elemento che prende il fuoco si annota se è un pulsante dentro #app e se il contorno
# (outline o box-shadow) è visibile. Poi si confronta con i pulsanti visibili e attivi della schermata.
TASTIERA = """async () => {
  const visibile = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  // Prima l'id: il testo di alcuni pulsanti cambia mentre si gira (es. «Carte · 5 s» → «Carte»).
  const nome = (e) => (e.id || e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
  const pulsanti = [...document.querySelectorAll('#app button, #app a[href], #app [tabindex="0"]')]
    .filter((e) => visibile(e) && !e.disabled && !e.closest('[inert]'));
  return { pulsanti: pulsanti.map(nome) };
}"""
# Contorno del fuoco: lo stile con il fuoco deve essere diverso da quello senza (contorno, ombra, bordo o sfondo).
FUOCO = """() => { const e = document.activeElement; if (!e || e === document.body) return null;
  const foto = () => { const s = getComputedStyle(e);
    return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.backgroundImage].join('|'); };
  const con = foto(); e.blur(); const senza = foto(); e.focus({ preventScroll: true });
  return { nome: (e.id || e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40),
           inApp: !!e.closest('#app'), contorno: con !== senza }; }"""

# Testo trasparente (sfondo senza testo) o rimesso com'era, per misurare il contrasto dai pixel quando axe non può
# (sfondi con immagini, sfumature, vetro). Restituisce colore del testo, dimensione e riquadro.
NASCONDI_TESTO = """(sel) => { const e = document.querySelector(sel); if (!e || e.closest('[aria-hidden="true"]')) return null;
  const s = getComputedStyle(e);
  // Solo la parte dove c'è il testo (le righe del testo), non tutto il pulsante: lo sfondo che conta è sotto le lettere.
  const g = document.createRange(); g.selectNodeContents(e);
  const righe = [...g.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
  const t = e.matches('input, textarea, select') || !righe.length ? e.getBoundingClientRect() : {
    x: Math.min(...righe.map((q) => q.left)), y: Math.min(...righe.map((q) => q.top)),
    width: Math.max(...righe.map((q) => q.right)) - Math.min(...righe.map((q) => q.left)),
    height: Math.max(...righe.map((q) => q.bottom)) - Math.min(...righe.map((q) => q.top)) };
  const dati = { colore: s.color, px: parseFloat(s.fontSize), peso: parseInt(s.fontWeight, 10),
                 x: t.x, y: t.y + window.scrollY, w: t.width, h: t.height };
  for (const x of [e, ...e.querySelectorAll('*')]) { x.dataset.coloreA11y = x.style.color || '-';
    x.style.setProperty('color', 'transparent', 'important'); x.style.setProperty('-webkit-text-fill-color', 'transparent', 'important'); }
  return dati; }"""
RIMETTI_TESTO = """(sel) => { const e = document.querySelector(sel); if (!e) return;
  for (const x of [e, ...e.querySelectorAll('*')]) { const c = x.dataset.coloreA11y; delete x.dataset.coloreA11y;
    x.style.removeProperty('-webkit-text-fill-color'); if (c === '-') x.style.removeProperty('color'); else x.style.color = c; } }"""

def lum(r, g, b):
    f = lambda v: v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(r / 255) + 0.7152 * f(g / 255) + 0.0722 * f(b / 255)

def rapporto(a, b):
    x, y = sorted([a, b], reverse=True)
    return (x + 0.05) / (y + 0.05)

async def main():
    axe = open(AXE, encoding="utf-8").read()
    problemi, risultati = [], []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # La CSP dell'app vieta script in linea (giusto): solo in questa prova Chromium la ignora per caricare axe.
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, bypass_csp=True)
        await ctx.add_init_script(script=axe)
        pg = await ctx.new_page()
        errori = []
        pg.on("pageerror", lambda e: errori.append(f"pageerror: {e}"))
        clic = lambda testo: pg.locator("button").filter(has_text=re.compile("^" + re.escape(testo) + "$")).first.click()

        async def controlla(nome):
            await pg.wait_for_timeout(400)
            await pg.screenshot(path=f"{S}/a11y-{nome}.png", full_page=True)
            r = await pg.evaluate("(regole) => axe.run({ include: [['.pagina']] }, { runOnly: { type: 'tag', values: regole } })", REGOLE)
            violazioni = [{"regola": v["id"], "impatto": v["impact"], "dove": [n["target"][0] for n in v["nodes"]][:4],
                           "perche": v["nodes"][0]["failureSummary"].split("\n")[-1].strip()} for v in r["violations"]]
            # Dove axe non sa dire (sfondo con foto o sfumature) si misura dai pixel: sfondo senza testo, tre istanti
            # a 1,5 s per le luci che si muovono; vale il 5° percentile del contrasto (il punto peggiore, senza i bordi).
            da_guardare = []
            for v in r["incomplete"]:
                if v["id"] != "color-contrast": continue
                for n in v["nodes"]:
                    sel = n["target"][0]
                    peggiore = None
                    for _ in range(3):
                        d = await pg.evaluate(NASCONDI_TESTO, sel)
                        if not d: break  # decorativo (aria-hidden) o sparito
                        if d["w"] < 1 or d["h"] < 1: await pg.evaluate(RIMETTI_TESTO, sel); break
                        png = await pg.screenshot(full_page=True, clip={"x": d["x"], "y": d["y"], "width": d["w"], "height": d["h"]})
                        await pg.evaluate(RIMETTI_TESTO, sel)
                        c = [float(x) for x in re.findall(r"[\d.]+", d["colore"])] + [1.0]
                        tr, tg, tb, ta = c[0], c[1], c[2], (c[3] if len(c) > 4 else 1.0)
                        valori = []
                        im = Image.open(io.BytesIO(png)).convert("RGB").tobytes()
                        for k in range(0, len(im), 3):
                            pr, pg_, pb = im[k], im[k + 1], im[k + 2]
                            # Testo semitrasparente: il colore vero è il testo mescolato allo sfondo di quel punto.
                            t = lum(tr * ta + pr * (1 - ta), tg * ta + pg_ * (1 - ta), tb * ta + pb * (1 - ta))
                            valori.append(rapporto(t, lum(pr, pg_, pb)))
                        valori.sort()
                        misura = valori[len(valori) // 20]
                        peggiore = misura if peggiore is None else min(peggiore, misura)
                        await pg.wait_for_timeout(1500)
                    if peggiore is None: continue
                    grande = d["px"] >= 24 or (d["px"] >= 18.66 and d["peso"] >= 700)
                    soglia = 3.0 if grande else 4.5
                    da_guardare.append({"dove": sel, "contrasto": round(peggiore, 2), "soglia": soglia})
                    if peggiore < soglia:
                        violazioni.append({"regola": "color-contrast (pixel)", "dove": [sel], "perche": f"{peggiore:.2f}:1 < {soglia}:1"})
            # Tastiera: dal fondo della pagina un Tab porta all'inizio; poi si gira tutta la pagina.
            attesi = (await pg.evaluate(TASTIERA))["pulsanti"]
            await pg.evaluate("document.activeElement && document.activeElement.blur()")
            raggiunti, senza_contorno = [], []
            for _ in range(80):
                await pg.keyboard.press("Tab")
                f = await pg.evaluate(FUOCO)
                if not f: continue
                if f["inApp"]:
                    if f["nome"] in raggiunti: break
                    raggiunti.append(f["nome"])
                    if not f["contorno"]: senza_contorno.append(f["nome"])
            mancanti = [x for x in attesi if x not in raggiunti]
            esito = {"schermata": nome, "violazioni": violazioni, "contrasto_da_guardare": da_guardare,
                     "tastiera": {"pulsanti": len(attesi), "raggiunti": len([x for x in attesi if x in raggiunti]),
                                  "mancanti": mancanti, "senza_contorno": senza_contorno}}
            risultati.append(esito)
            if violazioni or mancanti or senza_contorno:
                problemi.append(nome)

        await pg.goto("http://localhost:8787/app/prova.html"); await pg.wait_for_timeout(800)
        await pg.click("summary"); await pg.click("#comando-profilo"); await pg.wait_for_timeout(800)
        await pg.click("summary")  # richiude i comandi: non fanno parte dell'app
        # Fascia «Quando posso ricevere chiamate» (v1.1).
        await clic("Quando posso ricevere chiamate"); await controlla("fascia")
        await pg.goto("http://localhost:8787/app/prova.html"); await pg.wait_for_timeout(800)
        await pg.click("summary"); await pg.click("#comando-profilo"); await pg.wait_for_timeout(800); await pg.click("summary")
        await clic("Entra nella stanza"); await pg.locator("#app button").nth(1).click(); await pg.wait_for_timeout(800)
        # Chiamata in uscita: squillo, in corso, ultimo minuto, fine con «La richiameresti?» e diario.
        await clic("Chiama"); await controlla("squillo-uscita")
        await pg.wait_for_selector(".chiamata.in-corso", timeout=20000); await controlla("in-corso")
        await pg.click("summary"); await pg.click("#comando-minuto"); await pg.click("summary"); await controlla("ultimo-minuto")
        await clic("Chiudi"); await pg.wait_for_selector("#domanda-dopo", timeout=10000); await controlla("richiameresti")
        await clic("Sì"); await pg.wait_for_timeout(600); await controlla("diario")
        # Chiamata in entrata.
        await pg.goto("http://localhost:8787/app/prova.html"); await pg.wait_for_timeout(800)
        await pg.click("summary"); await pg.click("#comando-profilo"); await pg.wait_for_timeout(800)
        await pg.click("#comando-chiamata"); await pg.click("summary"); await pg.wait_for_timeout(1500); await controlla("squillo-entrata")
        await b.close()
    for e in risultati:
        print(f"· {e['schermata']}: tastiera {e['tastiera']['raggiunti']}/{e['tastiera']['pulsanti']}"
              + (f", senza contorno {e['tastiera']['senza_contorno']}" if e['tastiera']['senza_contorno'] else "")
              + (f", mancanti {e['tastiera']['mancanti']}" if e['tastiera']['mancanti'] else "")
              + "; contrasto misurato " + ", ".join(f"{x['dove']} {x['contrasto']}:1" for x in e["contrasto_da_guardare"]))
        for v in e["violazioni"]: print(f"    PROBLEMA {v['regola']} {v['dove']} {v.get('perche', '')}")
    if errori: print("Errori della pagina:", errori); problemi.append("console")
    print("PROBLEMI:", problemi if problemi else "nessuno")
    sys.exit(1 if problemi else 0)

asyncio.run(main())
