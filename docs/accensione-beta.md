# Accensione della beta: da «tester» a «si»

Issue #8 (priorità 3 del 30/11). Lista per il CISO e per Giuseppe di **cosa cambia** quando `ACCESSO_APP` in
`wrangler.jsonc` passa da `"tester"` (oggi) a `"si"` (beta aperta). Il cambio è una sola riga, passa da ramo, pull
request e «Verifica» come ogni modifica, e **si fa solo con la decisione di Giuseppe** (apre l'app a persone vere).

skill_usate: presente-contesto-marketing, presente-regole-sviluppo, workers-best-practices, verification-before-completion
tecnica: verification-before-completion › ogni riga viene dal codice (file citato), non dalla memoria

## Cosa è GIÀ acceso oggi con «tester»

Con `"tester"` l'app funziona tutta, ma solo per chi è nel segreto `EMAIL_TESTER` o è entrato con un link d'invito.
Dopo il controllo `cancelloTester` (`worker/app.js`) ogni API vede l'accesso come con `"si"`: profilo, questionario,
voce, foto, stanze, chiamate, chiavi, porte, svelamento, incontro, crediti e regali, Filo, supporto, segnalazioni,
pannello di chi decide.

Girano già anche i lavori programmati (valgono con «si» e con «tester»):

| Lavoro | Dove | Quando |
|---|---|---|
| Stanze del lunedì | `.github/workflows/stanze.yml` → `scripts/lavoro_lunedi.mjs` | lunedì 00:35 di Roma (+ riserva 7:05) |
| Sera delle porte | `worker/sera_porte.js` | domenica alle 21:00 di Roma |
| Incontri finiti e buca | `worker/incontri_finiti.js` | ogni ora |
| Pulizia bozze del supporto, testi di «Lascia la stanza», vocali del Filo | `worker/bozze_supporto.js`, `worker/uscite_pulizia.js`, `worker/filo_pulizia.js` | ogni ora |
| Avvisi di sicurezza | `worker/avvisi_sicurezza.js` | ogni minuto, solo con i segreti `BREVO_API_KEY` ed `EMAIL_SICUREZZA` |

## Cosa cambia con «si»

1. **Chiunque può creare un account.** L'app chiede link e codice direttamente a Supabase
   (`landing/app/moduli/accesso.js`, `create_user: true`) invece di passare dal Worker.
2. **Sparisce il controllo dei tester** prima delle API (`cancelloTester`): basta un token valido di Supabase
   (`personaAmmessa` in `worker/accesso_tester.js`).
3. **`/app/api/accesso` si spegne** (risponde 404 «spento»): i link d'invito e `EMAIL_TESTER` non servono più.
   Chi è già entrato con un invito rientra normalmente con la sua email.
4. `/app/config.json` dice `modo: "si"`.
5. Le anteprime dei rami restano spente (`previews.vars.ACCESSO_APP = "no"`): non toccano mai i dati veri.

## Da fare FUORI dal codice, lo stesso giorno

| Cosa | Chi | Perché |
|---|---|---|
| Supabase → Authentication → Sign In / Providers → riaccendere «Allow new users to sign up» | Giuseppe | con «tester» è spento apposta; con «si» se resta spento nessuno nuovo entra. «Verifica segreti» oggi lo segnala come ✅ spente: dopo il cambio va riletto |
| Limiti di invio email del servizio SMTP collegato a Supabase | Giuseppe (eventuale costo → decisione) | con la beta aperta le email di accesso non sono più solo 20 |
| Segreti `BREVO_API_KEY` ed `EMAIL_SICUREZZA` presenti | Giuseppe | senza, gli avvisi di sicurezza della #7 restano muti |
| Revisione del CISO su questa lista | vulnerabilita | requisito già scritto nel README (T15) |
| Informativa dell'app approvata per il pubblico | cfo → Giuseppe | requisito già scritto nel README (T08) |

## Lista finale per l'apertura (CTO, 26/12)

Controllata il 26/12 alle 9:20 su `main` (3dd053f) e con «Prova percorso» lanciata alle 9:20 (esito: success).
Completa il «minimo per aprire» del CPO (#8 v1.5). **Come si apre lo decide Giuseppe**: qui c'è solo cosa
serve, tecnicamente, per ciascuna strada.

skill_usate: presente-contesto-marketing, cro, signup, presente-regole-sviluppo, verification-before-completion
tecnica: verification-before-completion › ogni riga viene da un controllo eseguito oggi o dal codice citato

### Stato al 26/12 (controllato)

| Cosa | Esito | Da dove |
|---|---|---|
| App pubblicata in produzione | ✅ 200, `modo=tester` | «Prova percorso», passi `app` e `config` |
| Accesso chiuso a chi non è invitato | ✅ fuori elenco «non_aperto», invito inesistente «invito_assente», API senza token 401 | «Prova percorso» |
| Modulo del questionario finale | ✅ 200 | «Prova percorso», passo `questionario_beta` |
| Codici d'invito | ⚠️ creati 0, usati 0 | «Prova percorso» |
| Stanze che si formerebbero lunedì 28/12 | ⚠️ 0 stanze, 0 persone | «Stanze» in modo prova dentro «Prova percorso» |
| Controlli su `main` | ✅ Verifica, Workers Builds, Migrazioni, Database | check di 3dd053f |
| Token di gestione Supabase | ❌ rifiutato (401) | «Verifica segreti» del 21/12 |
| Pagamenti veri | spenti (D150 A) | `worker/coin_api.js`, `test/pagamenti_beta_d150.test.mjs` |

Il token rifiutato non ferma le migrazioni (il flusso «Database» usa la password del database), ma impedisce di
leggere le impostazioni di Supabase Auth: oggi **non si può controllare** se le iscrizioni libere sono spente e se le
email partono da un servizio SMTP vero.

### Strada A · «solo con invito» alla lista (proposta del CPO): nessuna modifica al codice

`ACCESSO_APP` resta `"tester"`. Si entra solo con un link d'invito creato dal pannello.

1. **Giuseppe** rinnova il token di gestione Supabase (segreto GitHub `SUPABASE_ACCESS_TOKEN`) e rilancia
   «Verifica segreti»: deve tornare tutto ✅, con «Iscrizioni libere ✅ spente» e «Servizio email ✅ personalizzato
   (SMTP)». Con il servizio di prova di Supabase le email arrivano solo al team del progetto, poche all'ora: con 140
   inviti nessuno riuscirebbe a entrare.
2. **Giuseppe** controlla in Cloudflare (Worker «presente» → Variables and Secrets) che ci siano `BREVO_API_KEY` ed
   `EMAIL_SICUREZZA`: senza, gli avvisi di «Sono in difficoltà» (#7) non partono.
3. **Giuseppe** crea i codici dal pannello (`/app/pannello.html` → «Codici d'invito»): **al massimo 20 per volta**,
   quindi 7 giri per 140 persone. Ogni link scade alle 23:59 del settimo giorno dopo la creazione
   (`scadenza_invito_tester`): crearli **il giorno stesso dell'invio**, non prima.
4. **Giuseppe** manda i link (uno a persona, si vedono una volta sola). Nessun invio automatico dal codice.
5. **CTO**: la mattina dopo, «Prova percorso» per contare codici usati e stanze del lunedì (solo numeri).
6. La landing non cambia: resta la lista d'attesa con un solo pulsante.

La prima stanza si forma il lunedì dopo l'invio, con chi ha completato il profilo: nessuna area ha 36 iscritti, quindi
si parte dalla Stanza Italia (D27).

### Strada B · aperta a tutti: una PR piccola + azioni di Giuseppe lo stesso giorno

Tutto quello della strada A (punti 1-2), più:

1. **CTO**: PR con `ACCESSO_APP: "si"` in `wrangler.jsonc` e, nella stessa PR, `scripts/prova_percorso.mjs`
   aggiornato (con «si» i passi `config` e d'accesso diventano rossi apposta). Pronta in un turno, si unisce solo con la
   decisione di Giuseppe.
2. **Giuseppe**, subito dopo l'unione: Supabase → Authentication → Sign In / Providers → riaccendere «Allow new users
   to sign up».
3. **Giuseppe**: controllare i limiti di invio del servizio SMTP (se costano di più → decisione).
4. Revisione del CISO sulla sezione «Cosa cambia con «si»» qui sopra (T15) e informativa dell'app approvata (T08).

### Cosa resta spento in entrambe le strade (già così nel codice)

- Incasso vero: nessun pagamento finché D164 (termini) non è decisa e il legale non risponde; si usano i crediti di
  prova.
- «Fai la foto» di #6: spento finché D160 non è decisa.
- Agente della pagina Aiuto (#10), email di servizio e ambasciatrici (#624), serata del Filo (#382): dopo il lancio.

### Date della beta che vengono prima

- La stanza del 28/12 non si è formata (0 codici). Fatto il 28/12 (#8 v1.5, PR #625): onda 1 nella stanza di
  **lunedì 4/1**, questionario 10/1 21:30 → 17/1 21:30, misura l'11/1 alle 12:00. È l'ultimo slittamento automatico.
- Codici d'invito e «Ci sarò» per la stanza del 4/1 entro **domenica 3/1 alle 23:59** (li crea solo Giuseppe, dal
  pannello). Se anche il 4/1 non si forma, la beta diventa la prima settimana dopo il lancio e decide Giuseppe.
- Rischio che resta: nessuna settimana intera provata da persone vere su telefoni veri (#4, #11). La rete sono i tempi
  della #9 (12/48 ore).

## Pagamenti nella beta (D150: si torna ad A)

D150 B diceva: pagamento vero con Gomry nella beta **solo se entro l'1/12** c'erano commissioni Gomry, contratto per
i dati e ok del legale, con una decisione di Giuseppe. L'1/12 è passato senza quella decisione, quindi vale **A**:

- `PAGAMENTI_GOMRY` non è in `wrangler.jsonc` → `pagamentiAccesi()` (`worker/coin_api.js`) risponde «no».
- Nell'app «Paga» resta spento con la frase «Nella beta i crediti sono di prova: li trovi già nel tuo saldo. Non paghi
  niente.» (`landing/app/moduli/coin.js`, `saldo_coin.js`, `tuoi_coin.js`). Nessuna richiesta parte verso Gomry.
- `test/pagamenti_beta_d150.test.mjs` diventa rosso se qualcuno accende l'interruttore nella configurazione: per
  accenderlo dopo la beta serve una nuova decisione di Giuseppe e la stessa PR deve aggiornare quel test.

## Come controllare prima e dopo

- **Actions → «Prova percorso»** (`.github/workflows/prova-percorso.yml`): rifà in produzione il percorso di un tester
  senza dati personali (app, config, accesso fuori elenco, invito inesistente, API senza token, modulo del questionario finale della beta pubblicato), poi conta i codici
  d'invito e le stanze che si formerebbero lunedì (solo numeri). Con «si» il passo `config` e i due passi d'accesso
  diventano rossi **apposta**: lo script va aggiornato nella stessa PR del cambio.
- **Actions → «Verifica segreti»**: chiavi, impostazioni di Supabase Auth, ultimi errori di accesso.
- **Actions → «Stanze» in modo prova**: quante stanze si formerebbero e perché le persone restano in attesa.

## Cosa la prova automatica non può fare

Entrare come una persona vera (email vera, voce, foto, questionario fino al passo 10) e vedere la stanza. Quel pezzo lo
fa un tester con il suo link d'invito, sul telefono: link → email → codice → profilo completo → «Sei dentro»
→ il lunedì successivo la stanza (D158 B: la prima si forma lunedì 7/12). La prova automatica controlla tutto il resto
ogni volta che serve.

## Stanza straordinaria del test interno (D158: Giuseppe ha scelto B il 30/11, non si usa)

Con **D158 B** la settimana del test serve per iscrizioni, profilo e home; la prima stanza si forma con il lavoro
normale di **lunedì 7/12**. Per questo il workflow «Stanze» non offre più il modo `straordinaria` (quello che scrive);
resta `straordinaria_prova`, che legge e conta soltanto. Il codice e la migrazione restano pronti: per riaprirli
servono una nuova decisione di Giuseppe e una PR che rimette il modo nel workflow (il test
`test/stanze_workflow_d158.test.mjs` va aggiornato nella stessa PR).

Come funzionerebbe (solo per riferimento):

1. Actions → «Stanze» → Run workflow → `straordinaria_prova`: solo numeri (quante stanze, quante persone, perché le
   altre restano in attesa). Nessuna scrittura.
2. `straordinaria` (oggi tolto): scriverebbe **una volta sola** (una seconda volta risponde «gia_fatta»).

Regole (codice: `scripts/lavoro_lunedi.mjs`, database: `supabase/migrations/20261130220000_stanza_straordinaria.sql`):

- Solo a settimana aperta e con almeno 3 giorni prima della chiusura (fino a giovedì alle 21 di Roma); la stanza chiude
  domenica alle 21 con la sera delle porte, come sempre.
- Entrano solo le persone che hanno confermato per il lunedì dopo («Ci sarò lunedì»), calcolate con le stesse regole
  del lunedì (12 persone compatibili, famiglie, età). Le loro conferme restano: il lunedì dopo entrano normalmente.
- Nessuno paga e la stanza **non conta**: non consuma la prima stanza in regalo e non entra nello storico delle coppie,
  così la stanza del lunedì dopo si può formare anche con le stesse persone.
