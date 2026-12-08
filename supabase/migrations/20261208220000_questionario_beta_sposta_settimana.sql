-- Questionario finale della beta (issue #8 v1.2 del CPO, punto 2): la finestra si sposta di una settimana.
-- Perché: D161 A (decisa) fa partire la prima stanza lunedì 14/12 invece del 7/12; il questionario segue la
-- settimana reale della prima stanza (richiesta del coordinatore dell'8/12, che risponde per il CPO).
-- Stesse 6 domande, stesse regole; cambiano solo le date (ora di Roma, inverno = UTC+1):
--   stanze aperte da lunedì 14/12 00:00 a lunedì 21/12 00:00;
--   questionario da domenica 20/12 21:30 a domenica 27/12 21:30.
-- Nessun dato delle persone toccato: si aggiorna solo l'unica riga di questionario_beta_finestra.
update public.questionario_beta_finestra
   set stanze_dal = '2026-12-13 23:00:00+00',
       stanze_al  = '2026-12-20 23:00:00+00',
       apre       = '2026-12-20 20:30:00+00',
       chiude     = '2026-12-27 20:30:00+00'
 where unica;
