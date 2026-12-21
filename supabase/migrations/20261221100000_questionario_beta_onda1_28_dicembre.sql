-- Questionario finale della beta (issue #8 v1.4 del CPO, caso «se anche il 21/12 non si forma nessuna stanza»).
-- Perché: lunedì 21/12 il lavoro del lunedì ha scritto 0 stanze (nessun codice d'invito usato); l'onda 1 diventa la
-- stanza di lunedì 28/12. La spec dice che le date slittano di altri 7 giorni senza una nuova versione.
-- Va applicata prima di domenica 27/12 alle 21:30, altrimenti il questionario si aprirebbe a chi non ha fatto la settimana.
-- Stesse 6 domande, stesse regole; cambiano solo le date (ora di Roma, inverno = UTC+1):
--   stanze aperte da lunedì 28/12 00:00 a lunedì 4/1 00:00;
--   questionario da domenica 3/1 21:30 a domenica 10/1 21:30.
-- Nessun dato delle persone toccato: si aggiorna solo l'unica riga di questionario_beta_finestra.
update public.questionario_beta_finestra
   set stanze_dal = '2026-12-27 23:00:00+00',
       stanze_al  = '2027-01-03 23:00:00+00',
       apre       = '2027-01-03 20:30:00+00',
       chiude     = '2027-01-10 20:30:00+00'
 where unica;
