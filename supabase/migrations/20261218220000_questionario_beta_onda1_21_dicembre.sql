-- Questionario finale della beta (issue #8 v1.4 del CPO, 18/12): la finestra si sposta di un'altra settimana.
-- Perché: la stanza del 14/12 non si è formata (nessun codice d'invito creato); l'onda 1 è la stanza di lunedì 21/12.
-- Va applicata prima di domenica 20/12 alle 21:30, altrimenti il questionario si aprirebbe a chi non ha fatto la settimana.
-- Stesse 6 domande, stesse regole; cambiano solo le date (ora di Roma, inverno = UTC+1):
--   stanze aperte da lunedì 21/12 00:00 a lunedì 28/12 00:00;
--   questionario da domenica 27/12 21:30 a domenica 3/1 21:30.
-- Nessun dato delle persone toccato: si aggiorna solo l'unica riga di questionario_beta_finestra.
update public.questionario_beta_finestra
   set stanze_dal = '2026-12-20 23:00:00+00',
       stanze_al  = '2026-12-27 23:00:00+00',
       apre       = '2026-12-27 20:30:00+00',
       chiude     = '2027-01-03 20:30:00+00'
 where unica;
