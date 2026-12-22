-- Restore database/v13-secret-proposals.sql in the same transaction before this script.
-- Preserve room IDs and request IDs for safe reactivation.
revoke execute on function public.artisong_limit(text,text,text) from anon;
drop index if exists artisong_v1.v15_active_host, artisong_v1.v15_genres, artisong_v1.v15_faces;
