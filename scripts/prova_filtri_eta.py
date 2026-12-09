# Prova nel browser dei filtri età (#3 spec v1.5 punto 2) con Chromium e un Supabase FINTO in memoria (nessuna rete,
# nessun dato reale). Uso: node scripts/server_locale.mjs "$PWD" &  poi  python3 scripts/prova_filtri_eta.py <cartella schermate>
# Controlla: proposta iniziale età ± 7 (nata il 9/5/1994 → 32 anni → 25–39); 70 come massimo → avviso in role="alert"
# e «Continua» spento; 45 → acceso; al database arrivano 25 e 45.
import asyncio, sys, json, re, base64
from urllib.parse import urlparse
from playwright.async_api import async_playwright

S = sys.argv[1]
SUPA = "https://abcdefghijklmnopqrst.supabase.co"
CONFIG = {"pronta": True, "accesso": True, "supabaseUrl": SUPA, "supabaseAnonKey": "sb_publishable_finta"}
ID = "11111111-2222-4333-8444-555555555555"
ACC = "eyJhbGciOiJIUzI1NiJ9." + base64.urlsafe_b64encode(json.dumps({"sub": ID, "role": "authenticated"}).encode()).decode().rstrip("=") + ".firma"
TOKEN = {"access_token": ACC, "refresh_token": "ref", "expires_in": 3600, "user": {"id": ID}}
SEGRETO = "parolasegretadiprova"
VIETATE = re.compile(r"orientament|eterosessual|\bgay\b|lesbic|bisessual|pansessual|queer|non_dirlo|" + SEGRETO, re.I)

db = {"profili": {}, "filtri": {}}
inviati = []

async def supabase(route):
    r = route.request
    p = urlparse(r.url).path
    inviati.append(f"{r.method} {r.url} {r.post_data or ''}")
    ok = lambda corpo, stato=200: route.fulfill(status=stato, body=json.dumps(corpo), content_type="application/json")
    if p == "/auth/v1/otp": return await ok({})
    if p == "/auth/v1/verify": return await ok(TOKEN)
    m = re.match(r"^/rest/v1/(profili|filtri)$", p)
    if m:
        if r.method == "GET": return await ok([db[m.group(1)]] if db[m.group(1)] else [])
        db[m.group(1)].update(json.loads(r.post_data)); return await route.fulfill(status=201, body="")
    if p.startswith("/storage/v1/object/list/"): return await ok([])
    return await ok([])

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 390, "height": 844})
        await ctx.route(SUPA + "/**", supabase)
        await ctx.route("**/app/config.json", lambda route: route.fulfill(status=200, body=json.dumps(CONFIG), content_type="application/json"))
        await ctx.route("**/app/api/provincia-lista", lambda route: route.fulfill(status=200, body='{"sigla":null}', content_type="application/json"))
        await ctx.route("**/app/api/zona", lambda route: route.fulfill(status=200, body='{"zona":null,"accesa":false,"testo":null}', content_type="application/json"))
        console = []
        pg = await ctx.new_page()
        pg.on("console", lambda m: console.append(f"{m.type}: {m.text}"))
        pg.on("pageerror", lambda e: console.append(f"pageerror: {e}"))
        n = [0]
        async def foto(nome):
            n[0] += 1; await pg.screenshot(path=f"{S}/filtri-eta-{n[0]:02d}-{nome}.png", full_page=True)
        def bottone(testo, nome=None):
            sel = f'button[data-nome="{nome}"]' if nome else "button"
            return pg.locator(sel).filter(has_text=re.compile("^" + re.escape(testo) + "$")).first
        async def clic(testo, nome=None): await bottone(testo, nome).click()
        o = lambda testo: clic(testo, "orientamento")
        c = lambda testo: clic(testo, "cerco")
        async def titolo(atteso):
            await pg.wait_for_function("t => document.querySelector('h1') && document.querySelector('h1').textContent === t", arg=atteso)
        async def scelto(testo, nome="orientamento"): return await bottone(testo, nome).get_attribute("aria-checked")
        continua = bottone("Continua")

        await pg.goto("http://localhost:8787/app/"); await clic("Entra")
        await pg.fill("#email", "prova@example.com"); await clic("Mandami il link"); await pg.fill("#codice", "123456"); await clic("Entra")
        await pg.wait_for_selector("#giorno")
        await pg.select_option("#giorno", "9"); await pg.select_option("#mese", "5"); await pg.select_option("#anno", "1994"); await clic("Continua")
        await pg.check("#accetto"); await clic("Continua")
        await titolo("Chi sei")
        await pg.fill("#nome", "Marco"); await pg.locator("#nome").blur(); await pg.fill("#provincia", "Lecce"); await clic("Uomo")
        await clic("Continua"); await titolo("Chi cerchi")
        da, a = await pg.input_value("#eta-min"), await pg.input_value("#eta-max")
        assert (da, a) == ("25", "39"), ("proposta ± 7", da, a)
        await foto("proposta")
        await pg.check("#consenso-cerco")
        if await scelto("Donne", "cerco") != "true": await c("Donne")
        for t in ("Una storia seria", "Forse", "Indifferente"): await clic(t)
        assert await continua.is_enabled()
        await pg.fill("#eta-max", "70")
        avviso = pg.get_by_role("alert").filter(has_text="Età da 18 a 60")
        assert await avviso.is_visible(), "avviso età non visibile"
        assert not await continua.is_enabled(), "con 70 «Continua» dovrebbe essere spento"
        await foto("oltre-60")
        await pg.fill("#eta-max", "45")
        assert not await avviso.is_visible() and await continua.is_enabled()
        await clic("Continua"); await titolo("La tua voce")
        assert (db["filtri"].get("eta_min"), db["filtri"].get("eta_max")) == (25, 45), db["filtri"]
        errori = [c for c in console if c.startswith(("error", "warning", "pageerror"))]
        await b.close()
        print("filtri età: proposta 25–39, avviso oltre 60, salvataggio 25–45 passati")
        print("console:", "pulita" if not errori else errori)
        if errori: sys.exit(1)

asyncio.run(main())
