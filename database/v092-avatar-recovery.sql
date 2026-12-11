-- Additive, backwards-compatible profile photos and owner-requested historical link recovery.
alter table public.artisong_profiles add column avatar text;
alter table public.artisong_profiles add constraint artisong_avatar_format check (avatar is null or (length(avatar)<=12000 and avatar ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]*={0,2}$'));
create table artisong_private.music_recovery_attempts(
 track_id uuid not null references public.artisong_tracks(id) on delete cascade,
 revision integer not null,
 user_id uuid not null references public.artisong_profiles(id) on delete cascade,
 attempted_at timestamptz not null default now(),
 primary key(track_id,revision)
);
alter table artisong_private.music_recovery_attempts enable row level security;
revoke all on artisong_private.music_recovery_attempts from public,anon,authenticated;
create function artisong_private.music_budget_available(u uuid) returns boolean language sql set search_path='' as $$
with attempts as (
 select a.user_id,t.at from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at)
 union all select user_id,attempted_at from artisong_private.music_recovery_attempts
)
select count(*) filter(where user_id=u and at>=now()-interval '24 hours')<20
 and count(*) filter(where at>=now()-interval '31 days')<280
 and count(*) filter(where at>=now()-interval '1 minute')<9
 and count(*) filter(where at>=now()-interval '2 seconds')=0 from attempts
$$;
revoke all on function artisong_private.music_budget_available(uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION artisong_private.reserve_music(sid uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid();
begin
 if u is null then return false; end if;
 perform pg_advisory_xact_lock(48302716);
 if not exists(select 1 from public.artisong_members m join public.artisong_sessions s on s.id=m.session_id join public.artisong_sessions r on r.id=coalesce(s.room_id,s.id) where m.user_id=u and m.session_id=sid and m.left_at is null and s.phase='submission' and r.ended_at is null) then return false; end if;
 if exists(select 1 from public.artisong_tracks where session_id=sid and user_id=u) and not exists(select 1 from public.artisong_sessions where id=sid and live_voting) then return false; end if;
 if exists(select 1 from artisong_private.music_attempts where user_id=u and session_id=sid and (not exists(select 1 from public.artisong_tracks where session_id=sid and user_id=u) or edit_attempted_at is not null)) then return false; end if;
 if not artisong_private.music_budget_available(u) then return false; end if;
 insert into artisong_private.music_attempts(user_id,session_id) values(u,sid) on conflict(user_id,session_id) do update set edit_attempted_at=now();
 return true;
end $function$
;
create function artisong_private.reserve_recovery(tid uuid,rev integer,proof text) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or proof is null or length(proof)<>64 or not exists(select 1 from artisong_private.server_proof where id and digest=sha256(convert_to(proof,'UTF8'))) then return false; end if;
 perform pg_advisory_xact_lock(48302716);
 if not exists(select 1 from public.artisong_tracks t where t.id=tid and t.revision=rev and t.user_id=u and artisong_private.is_member(t.session_id) and (not (coalesce(t.links,'{}'::jsonb) ?& array['spotify','apple_music','deezer','youtube_music']))) then return false; end if;
 if exists(select 1 from artisong_private.music_recovery_attempts where track_id=tid and revision=rev) or not artisong_private.music_budget_available(u) then return false; end if;
 insert into artisong_private.music_recovery_attempts(track_id,revision,user_id) values(tid,rev,u);
 return true;
end $$;
create function artisong_private.finish_recovery(tid uuid,rev integer,proof text,p_links jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb;
begin
 if u is null or proof is null or length(proof)<>64 or not exists(select 1 from artisong_private.server_proof where id and digest=sha256(convert_to(proof,'UTF8'))) then return null; end if;
 if not exists(select 1 from artisong_private.music_recovery_attempts where track_id=tid and revision=rev and user_id=u and attempted_at>=now()-interval '2 minutes') then return null; end if;
 update public.artisong_tracks t set links=artisong_private.clean_links(p_links)||coalesce(t.links,'{}'::jsonb)
 where t.id=tid and t.revision=rev and t.user_id=u and artisong_private.is_member(t.session_id)
 returning t.links into result;
 return result;
end $$;
revoke all on function artisong_private.reserve_recovery(uuid,integer,text),artisong_private.finish_recovery(uuid,integer,text,jsonb) from public,anon;
grant execute on function artisong_private.reserve_recovery(uuid,integer,text),artisong_private.finish_recovery(uuid,integer,text,jsonb) to authenticated;
create function public.artisong_reserve_recovery(tid uuid,rev integer,proof text) returns boolean language sql set search_path='' as $$select artisong_private.reserve_recovery(tid,rev,proof)$$;
create function public.artisong_finish_recovery(tid uuid,rev integer,proof text,p_links jsonb) returns jsonb language sql set search_path='' as $$select artisong_private.finish_recovery(tid,rev,proof,p_links)$$;
revoke all on function public.artisong_reserve_recovery(uuid,integer,text),public.artisong_finish_recovery(uuid,integer,text,jsonb) from public,anon;
grant execute on function public.artisong_reserve_recovery(uuid,integer,text),public.artisong_finish_recovery(uuid,integer,text,jsonb) to authenticated;
