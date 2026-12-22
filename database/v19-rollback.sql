-- Restore the V1.8 client first, then run database/v15.sql followed by this file in one transaction.
-- The pending_until column is harmless and stays, so no track data is touched.
drop function if exists public.artisong_act_v1(text,uuid,jsonb);
drop function if exists public.artisong_enrich_v1(uuid,jsonb);
