create function artisong_private.clean_links(p jsonb) returns jsonb language sql immutable security invoker set search_path='' as $$
select coalesce(jsonb_object_agg(k,v),'{}'::jsonb)
from jsonb_each_text(case when jsonb_typeof(p)='object' then p else '{}'::jsonb end) e(k,v)
where length(v)<=2048 and v !~ '[[:space:]]' and case k
when 'spotify' then v like 'https://open.spotify.com/track/%'
when 'apple_music' then v like 'https://music.apple.com/%'
when 'deezer' then v like 'https://www.deezer.com/%' or v like 'https://deezer.com/%'
when 'youtube_music' then v like 'https://music.youtube.com/watch?%'
else false end
$$;
revoke all on function artisong_private.clean_links(jsonb) from public,anon,authenticated;
create or replace function artisong_private.game(action text, sid uuid, payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); s public.artisong_sessions%rowtype; n integer; t uuid; ranks uuid[];
begin
 if u is null or not exists(select 1 from public.artisong_profiles where id=u) then raise exception 'Profil requis'; end if;
 if action='create' then
 insert into public.artisong_sessions(host_id,title) values(u,payload->>'title') returning * into s;
 insert into public.artisong_members(session_id,user_id) values(s.id,u);
 return jsonb_build_object('id',s.id);
 end if;
 select * into s from public.artisong_sessions where id=sid for update;
 if not found then raise exception 'Session introuvable'; end if;
 if action='join' then
 if s.phase<>'submission' then raise exception 'Inscriptions closes'; end if;
 if (select count(*) from public.artisong_members where session_id=sid)>=100 then raise exception 'Session complète'; end if;
 insert into public.artisong_members(session_id,user_id) values(sid,u) on conflict do nothing;
 return jsonb_build_object('id',sid);
 end if;
 if not exists(select 1 from public.artisong_members where session_id=sid and user_id=u) then raise exception 'Accès interdit'; end if;
 if action='submit' then
 if s.phase<>'submission' then raise exception 'Propositions closes'; end if;
 insert into public.artisong_tracks(session_id,user_id,title,artist,links) values(sid,u,payload->>'title',payload->>'artist',artisong_private.clean_links(payload->'links')) returning id into t;
 return jsonb_build_object('id',t);
 elsif action='open' then
 if s.host_id<>u or s.phase<>'submission' then raise exception 'Action interdite'; end if;
 select count(*) into n from public.artisong_tracks where session_id=sid;
 if n<2 or n<>(select count(*) from public.artisong_members where session_id=sid) then raise exception 'Tous les participants doivent proposer un morceau'; end if;
 update public.artisong_sessions set phase='voting' where id=sid;
 elsif action='vote' then
 if s.phase<>'voting' then raise exception 'Vote fermé'; end if;
 if not exists(select 1 from public.artisong_tracks where session_id=sid and user_id=u) then raise exception 'Proposition requise'; end if;
 if exists(select 1 from public.artisong_votes where session_id=sid and voter_id=u) then raise exception 'Vote déjà enregistré'; end if;
 select array_agg(value::uuid order by ordinality) into ranks from jsonb_array_elements_text(payload->'ranking') with ordinality;
 select count(*) into n from public.artisong_tracks where session_id=sid and user_id<>u;
 if n=0 or coalesce(cardinality(ranks),0)<>n or (select count(distinct x) from unnest(ranks) x)<>n or (select count(*) from public.artisong_tracks where session_id=sid and user_id<>u and id=any(ranks))<>n then raise exception 'Classement invalide'; end if;
 insert into public.artisong_votes(session_id,voter_id,track_id,author_id,rank)
 select sid,u,tr.id,tr.user_id,a.ordinality::integer from unnest(ranks) with ordinality a(id,ordinality) join public.artisong_tracks tr on tr.id=a.id and tr.session_id=sid;
 elsif action='close' then
 if s.host_id<>u or s.phase<>'voting' then raise exception 'Action interdite'; end if;
 if (select count(distinct voter_id) from public.artisong_votes where session_id=sid)<>(select count(*) from public.artisong_members where session_id=sid) then raise exception 'Votes incomplets'; end if;
 update public.artisong_sessions set phase='closed' where id=sid;
 else raise exception 'Action inconnue';
 end if;
 return jsonb_build_object('ok',true);
end $$;
