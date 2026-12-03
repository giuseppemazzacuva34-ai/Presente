-- CISO, controllo di sicurezza del 3/12: il linter di Supabase segnala «search_path» non fissato su due
-- funzioni (minuti_fascia, controlla_pausa). Sono SECURITY INVOKER (girano con i permessi di chi chiama, non
-- del proprietario), quindi il rischio è basso; si fissa comunque il percorso per lo stesso motivo delle altre
-- funzioni del database, senza cambiare cosa fanno.
alter function public.minuti_fascia(text) set search_path = '';
alter function public.controlla_pausa() set search_path = '';
