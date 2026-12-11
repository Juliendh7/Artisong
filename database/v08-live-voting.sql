-- Additive feature flag: existing rounds keep their original rules.
alter table public.artisong_sessions add column live_voting boolean not null default false;
alter table public.artisong_tracks add column revision integer not null default 1 check(revision>=1);
alter table public.artisong_votes add column track_revision integer not null default 1 check(track_revision>=1);
alter table artisong_private.music_attempts add column edit_attempted_at timestamptz;
CREATE OR REPLACE FUNCTION artisong_private.game(action text, sid uuid, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=auth.uid(); s public.artisong_sessions%rowtype; root public.artisong_sessions%rowtype; latest public.artisong_sessions%rowtype; newround public.artisong_sessions%rowtype; n integer; t uuid; ranks uuid[];
begin
 if u is null or not exists(select 1 from public.artisong_profiles where id=u) then raise exception 'Profil requis'; end if;
 if pg_column_size(payload)>16384 or jsonb_typeof(payload)<>'object' then raise exception 'Requête invalide'; end if;
 if action='create' then
 perform pg_advisory_xact_lock(hashtextextended(u::text,701));
 if (select count(*) from public.artisong_sessions where host_id=u and room_id is null and created_at>=now()-interval '1 hour')>=10 then raise exception 'Limite de création de sessions atteinte'; end if;
 insert into public.artisong_sessions(host_id,title,live_voting) values(u,payload->>'title',coalesce(payload->'live_voting'='true'::jsonb,false)) returning * into s;
 insert into public.artisong_members(session_id,user_id) values(s.id,u);
 return jsonb_build_object('id',s.id);
 end if;
 select * into s from public.artisong_sessions where id=sid;
 if not found then raise exception 'Session inaccessible'; end if;
 if action<>'join' and not exists(select 1 from public.artisong_members m join public.artisong_sessions r on r.id=m.session_id where coalesce(r.room_id,r.id)=coalesce(s.room_id,s.id) and m.user_id=u) and s.host_id<>u then raise exception 'Session inaccessible'; end if;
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
 update public.artisong_sessions set ended_at=now() where id in (root.id,latest.id);
 if latest.phase<>'closed' then update public.artisong_sessions set phase='closed',interrupted=true where id=latest.id; end if;
 return jsonb_build_object('id',latest.id,'room_id',root.id,'ok',true);
 end if;
 if latest.phase<>'closed' then raise exception 'Termine la partie en cours'; end if;
 if (select count(*) from public.artisong_sessions where host_id=u and room_id is not null and created_at>=now()-interval '1 hour')>=20 then raise exception 'Limite de parties atteinte'; end if;
 insert into public.artisong_sessions(host_id,title,room_id,round_number,live_voting) values(root.host_id,root.title,root.id,latest.round_number+1,latest.live_voting or coalesce(payload->'live_voting'='true'::jsonb,false)) returning * into newround;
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
 perform pg_advisory_xact_lock(hashtextextended(u::text,702));
 if not exists(select 1 from public.artisong_members where session_id=sid and user_id=u) and (select count(*) from public.artisong_members where user_id=u and joined_at>=now()-interval '1 hour')>=20 then raise exception 'Limite de participation atteinte'; end if;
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
 elsif action='edit_track' then
 if not s.live_voting or s.phase<>'submission' then raise exception 'Modification interdite'; end if;
 update public.artisong_tracks set title=btrim(payload->>'title'),artist=btrim(payload->>'artist'),links=artisong_private.clean_links(payload->'links'),revision=revision+1 where session_id=sid and user_id=u and revision::text=payload->>'revision' and (title,artist) is distinct from (btrim(payload->>'title'),btrim(payload->>'artist')) returning id into t;
 if not found then raise exception 'Morceau inchangé ou modifié entre-temps'; end if;
 return jsonb_build_object('id',t);
 elsif action='open' then
 if s.live_voting then raise exception 'Les votes sont déjà ouverts'; end if;
 if s.host_id<>u or s.phase<>'submission' then raise exception 'Action interdite'; end if;
 select count(*) into n from public.artisong_tracks where session_id=sid;
 if n<2 or exists(select 1 from public.artisong_members m where m.session_id=sid and m.left_at is null and not exists(select 1 from public.artisong_tracks tr where tr.session_id=sid and tr.user_id=m.user_id)) then raise exception 'Tous les participants doivent proposer un morceau'; end if;
 update public.artisong_sessions set phase='voting' where id=sid;
 elsif action='vote' then
 if not (s.phase='voting' or (s.live_voting and s.phase='submission')) then raise exception 'Vote fermé'; end if;
 if not s.live_voting and not exists(select 1 from public.artisong_tracks where session_id=sid and user_id=u) then raise exception 'Proposition requise'; end if;
 if not s.live_voting and exists(select 1 from public.artisong_votes where session_id=sid and voter_id=u) then raise exception 'Vote déjà enregistré'; end if;
 select array_agg(value::uuid order by ordinality) into ranks from jsonb_array_elements_text(payload->'ranking') with ordinality;
 select count(*) into n from public.artisong_tracks where session_id=sid and user_id<>u;
 if n=0 or coalesce(cardinality(ranks),0)<>n or (select count(distinct x) from unnest(ranks) x)<>n or (select count(*) from public.artisong_tracks where session_id=sid and user_id<>u and id=any(ranks))<>n then raise exception 'Classement invalide'; end if;
 if s.live_voting then
 if jsonb_typeof(payload->'versions') is distinct from 'object' or exists(select 1 from public.artisong_tracks tr where tr.session_id=sid and tr.user_id<>u and (payload->'versions'->>tr.id::text) is distinct from tr.revision::text) then raise exception 'Des morceaux ont changé, actualise ton classement'; end if;
 delete from public.artisong_votes where session_id=sid and voter_id=u;
 end if;
 insert into public.artisong_votes(session_id,voter_id,track_id,author_id,rank,track_revision)
 select sid,u,tr.id,tr.user_id,a.ordinality::integer,tr.revision from unnest(ranks) with ordinality a(id,ordinality) join public.artisong_tracks tr on tr.id=a.id and tr.session_id=sid;
 elsif action='close' then
 if s.host_id<>u or not (s.phase='voting' or (s.live_voting and s.phase='submission')) then raise exception 'Action interdite'; end if;
 if s.live_voting then
 if (select count(*) from public.artisong_tracks where session_id=sid)<2 or exists(select 1 from public.artisong_members m where m.session_id=sid and m.left_at is null and not exists(select 1 from public.artisong_tracks tr where tr.session_id=sid and tr.user_id=m.user_id)) then raise exception 'Tous les participants doivent proposer un morceau'; end if;
 if exists(select 1 from public.artisong_members m cross join public.artisong_tracks tr where m.session_id=sid and m.left_at is null and tr.session_id=sid and tr.user_id<>m.user_id and not exists(select 1 from public.artisong_votes v where v.session_id=sid and v.voter_id=m.user_id and v.track_id=tr.id and v.track_revision=tr.revision)) then raise exception 'Votes incomplets ou à reconfirmer'; end if;
 end if;
 if exists(select 1 from public.artisong_members m where m.session_id=sid and m.left_at is null and not exists(select 1 from public.artisong_votes v where v.session_id=sid and v.voter_id=m.user_id)) then raise exception 'Votes incomplets'; end if;
 update public.artisong_sessions set phase='closed' where id=sid;
 else raise exception 'Action inconnue';
 end if;
 return jsonb_build_object('ok',true);
end $function$
;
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
 if (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where a.user_id=u and t.at>=now()-interval '24 hours')>=20 then return false; end if;
 if (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where t.at>=now()-interval '31 days')>=280 or (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where t.at>=now()-interval '1 minute')>=9 or exists(select 1 from artisong_private.music_attempts where greatest(created_at,edit_attempted_at)>=now()-interval '2 seconds') then return false; end if;
 insert into artisong_private.music_attempts(user_id,session_id) values(u,sid) on conflict(user_id,session_id) do update set edit_attempted_at=now();
 return true;
end $function$
;
