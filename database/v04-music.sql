create table artisong_private.music_attempts (
 user_id uuid not null, session_id uuid not null, created_at timestamptz not null default now(), primary key(user_id,session_id)
);
alter table artisong_private.music_attempts enable row level security;
revoke all on artisong_private.music_attempts from public,anon,authenticated;
create function artisong_private.reserve_music(sid uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then return false; end if;
 perform pg_advisory_xact_lock(48302716);
 if not exists(select 1 from public.artisong_members m join public.artisong_sessions s on s.id=m.session_id where m.user_id=u and m.session_id=sid and s.phase='submission') then return false; end if;
 if exists(select 1 from public.artisong_tracks where session_id=sid and user_id=u) then return false; end if;
 if exists(select 1 from artisong_private.music_attempts where user_id=u and session_id=sid) then return false; end if;
 if (select count(*) from artisong_private.music_attempts where created_at>=now()-interval '31 days')>=280 or (select count(*) from artisong_private.music_attempts where created_at>=now()-interval '1 minute')>=9 or exists(select 1 from artisong_private.music_attempts where created_at>=now()-interval '2 seconds') then return false; end if;
 insert into artisong_private.music_attempts(user_id,session_id) values(u,sid);
 return true;
end $$;
revoke all on function artisong_private.reserve_music(uuid) from public,anon,authenticated;
grant execute on function artisong_private.reserve_music(uuid) to authenticated;
create function public.artisong_reserve_music(sid uuid) returns boolean language sql security invoker set search_path='' as $$select artisong_private.reserve_music(sid)$$;
revoke all on function public.artisong_reserve_music(uuid) from public,anon,authenticated;
grant execute on function public.artisong_reserve_music(uuid) to authenticated;
