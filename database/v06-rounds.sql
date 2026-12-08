alter table public.artisong_sessions add column room_id uuid references public.artisong_sessions(id), add column round_number integer not null default 1 check(round_number>=1), add column ended_at timestamptz, add column interrupted boolean not null default false;
create unique index artisong_round_number_idx on public.artisong_sessions((coalesce(room_id,id)),round_number);
create index artisong_room_idx on public.artisong_sessions(room_id);
alter table public.artisong_members add column left_at timestamptz;
create or replace function artisong_private.game(action text, sid uuid, payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); s public.artisong_sessions%rowtype; root public.artisong_sessions%rowtype; latest public.artisong_sessions%rowtype; newround public.artisong_sessions%rowtype; n integer; t uuid; ranks uuid[];
begin
 if u is null or not exists(select 1 from public.artisong_profiles where id=u) then raise exception 'Profil requis'; end if;
 if action='create' then
 insert into public.artisong_sessions(host_id,title) values(u,payload->>'title') returning * into s;
 insert into public.artisong_members(session_id,user_id) values(s.id,u);
 return jsonb_build_object('id',s.id);
 end if;
 select * into s from public.artisong_sessions where id=sid;
 if not found then raise exception 'Session introuvable'; end if;
 select * into root from public.artisong_sessions where id=coalesce(s.room_id,s.id) for update;
 select * into latest from public.artisong_sessions where id=root.id or room_id=root.id order by round_number desc limit 1 for update;
 select * into s from public.artisong_sessions where id=sid for update;
 if action='join' then
 if root.ended_at is not null then raise exception 'Session terminée'; end if;
 sid:=latest.id; s:=latest;
 end if;
 if action='next_round' or action='end_session' then
 if root.host_id<>u or root.ended_at is not null then raise exception 'Action interdite'; end if;
 if action='end_session' then
 update public.artisong_sessions set ended_at=now() where id=root.id;
 if latest.phase<>'closed' then update public.artisong_sessions set phase='closed',interrupted=true where id=latest.id; end if;
 return jsonb_build_object('id',latest.id,'room_id',root.id,'ok',true);
 end if;
 if latest.phase<>'closed' then raise exception 'Termine la partie en cours'; end if;
 insert into public.artisong_sessions(host_id,title,room_id,round_number) values(root.host_id,root.title,root.id,latest.round_number+1) returning * into newround;
 insert into public.artisong_members(session_id,user_id) select newround.id,user_id from public.artisong_members where session_id=latest.id and left_at is null;
 return jsonb_build_object('id',newround.id,'room_id',root.id);
 end if; 
 if action='leave' then
 if root.host_id=u then raise exception 'L’hôte doit terminer la session'; end if;
 if root.ended_at is not null then raise exception 'Session terminée'; end if;
 if not exists(select 1 from public.artisong_members where session_id=latest.id and user_id=u and left_at is null) then raise exception 'Accès interdit'; end if;
 update public.artisong_members set left_at=now() where session_id=latest.id and user_id=u;
 return jsonb_build_object('ok',true);
 end if;
 if root.ended_at is not null then raise exception 'Session terminée'; end if;
 if s.id<>latest.id then raise exception 'Cette partie est terminée'; end if;
 if action='join' then
 if s.phase<>'submission' then raise exception 'Inscriptions closes'; end if;
 if not exists(select 1 from public.artisong_members where session_id=sid and user_id=u) and (select count(*) from public.artisong_members where session_id=sid)>=100 then raise exception 'Session complète'; end if;
 insert into public.artisong_members(session_id,user_id) values(sid,u) on conflict(session_id,user_id) do update set left_at=null;
 return jsonb_build_object('id',sid,'room_id',root.id);
 end if;
 if not exists(select 1 from public.artisong_members where session_id=sid and user_id=u and left_at is null) then raise exception 'Accès interdit'; end if;
 if action='submit' then
 if s.phase<>'submission' then raise exception 'Propositions closes'; end if;
 insert into public.artisong_tracks(session_id,user_id,title,artist,links) values(sid,u,payload->>'title',payload->>'artist',artisong_private.clean_links(payload->'links')) returning id into t;
 return jsonb_build_object('id',t);
 elsif action='open' then
 if s.host_id<>u or s.phase<>'submission' then raise exception 'Action interdite'; end if;
 select count(*) into n from public.artisong_tracks where session_id=sid;
 if n<2 or exists(select 1 from public.artisong_members m where m.session_id=sid and m.left_at is null and not exists(select 1 from public.artisong_tracks tr where tr.session_id=sid and tr.user_id=m.user_id)) then raise exception 'Tous les participants doivent proposer un morceau'; end if;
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
 if exists(select 1 from public.artisong_members m where m.session_id=sid and m.left_at is null and not exists(select 1 from public.artisong_votes v where v.session_id=sid and v.voter_id=m.user_id)) then raise exception 'Votes incomplets'; end if;
 update public.artisong_sessions set phase='closed' where id=sid;
 else raise exception 'Action inconnue';
 end if;
 return jsonb_build_object('ok',true);
end $$;
