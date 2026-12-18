-- Linter Supabase : fixer le search_path de la fonction de refus du journal.
alter function public.refuse_audit_change() set search_path = public;
