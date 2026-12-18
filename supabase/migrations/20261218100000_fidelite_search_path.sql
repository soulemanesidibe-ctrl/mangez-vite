-- Signalé par le conseiller sécurité Supabase : chemin de recherche figé pour les deux fonctions
-- de calcul de la fidélité, comme pour toutes les autres.
alter function public.mv_loyalty(public.restaurants) set search_path = public;
alter function public.mv_card_stamps(public.loyalty_cards) set search_path = public;
