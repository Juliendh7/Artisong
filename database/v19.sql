-- Artisong V1.9: one round trip per action, catalogue lookup after the answer.
-- Apply as one transaction after v17.sql. Additive: V1.8 keeps working with it.
alter table artisong_v1.tracks add column if not exists pending_until timestamptz;

create or replace function public.artisong_game_v1(cmd text, room uuid default null, payload jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); r artisong_v1.rooms%rowtype; rr artisong_v1.rounds%rowtype;
 current_n int; idx int; cnt int; ntracks int; nballots int; target uuid;
 rank_list jsonb; guess_map jsonb; versions jsonb; track_text text; artist_text text; catalogue jsonb;
 view_people jsonb; view_tracks jsonb; is_player boolean; is_away boolean; editing boolean:=false;
 trusted boolean:=false; masked boolean:=false; waiting timestamptz;
begin
 if u is null or not exists(select 1 from public.artisong_profiles p where p.id=u) then raise exception 'Profil requis' using errcode='42501';end if;
 if payload is null or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>18000 then raise exception 'Requête invalide' using errcode='22023';end if;
 if cmd='list' then
  -- Legacy clients retain the full list. Home needs active rooms and the latest result.
  if payload->>'view'='history' and coalesce(payload->>'offset','0') !~ '^[0-9]{1,9}$' then
   raise exception 'Page invalide' using errcode='22023';
  end if;
  return (
   with mine as materialized (
    select s.*,m.away from artisong_v1.members m join artisong_v1.rooms s on m.room_id=s.id where m.player=u
   ), page as materialized (
    select * from mine a where case payload->>'view'
     when 'home' then (a.ended_at is null and not a.away) or a.id=(
      select q.room_id from artisong_v1.rounds q join mine b on b.id=q.room_id
      where q.phase='results' order by q.closed_at desc nulls last,q.room_id desc limit 1)
     when 'history' then exists(select 1 from artisong_v1.rounds q where q.room_id=a.id and q.phase='results')
     else true end
    order by a.created_at desc,a.id desc
    limit case when payload->>'view'='history' then 21 end
    offset case when payload->>'view'='history' then coalesce((payload->>'offset')::int,0) else 0 end
   )
   select jsonb_build_object(
   'more',(select count(*)>20 from page) and payload->>'view'='history',
   'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'mode',s.mode,'ended_at',s.ended_at,'away',s.away,'code',s.code,
    'faces',(select coalesce(jsonb_agg(jsonb_build_object('name',f.name,'avatar',f.avatar) order by f.since),'[]') from (select p.name,p.avatar,mm.since from artisong_v1.members mm join public.artisong_profiles p on p.id=mm.player where mm.room_id=s.id and not mm.away order by mm.since limit 4) f),
    'count',(select count(*) from artisong_v1.members mm where mm.room_id=s.id and not mm.away),
    'rounds',(select coalesce(jsonb_agg(jsonb_build_object('n',q.n,'phase',q.phase,'closed_at',q.closed_at) order by q.n desc),'[]') from artisong_v1.rounds q where q.room_id=s.id and (not s.away or q.phase in ('results','interrupted')))) order by s.created_at desc,s.id desc)
    from (select * from page order by created_at desc,id desc limit case when payload->>'view'='history' then 20 end) s),'[]'),
   'genres',coalesce((select jsonb_agg(to_jsonb(g) order by g.count desc,g.genre) from (
    select t.genre,count(*)::int from artisong_v1.tracks t where t.player=u and t.genre is not null group by t.genre order by count(*) desc,t.genre limit 5)g),'[]')
  ));
 end if;
 if cmd='create' then
  track_text:=btrim(coalesce(payload->>'title',''));
  if length(track_text) not between 1 and 100 or coalesce(payload->>'mode','') not in ('classic','mystery','mixed') then raise exception 'Nom et mode requis' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,10));
  if payload->>'requestId' is not null then
   select * into r from artisong_v1.rooms s where s.host=u and s.request_id=(payload->>'requestId')::uuid;
   if found then
    if r.title<>track_text or r.mode<>payload->>'mode' then raise exception 'Création incohérente' using errcode='22023';end if;
    return jsonb_build_object('id',r.id);
   end if;
  end if;
  if (select count(*) from artisong_v1.rooms s where s.host=u and s.ended_at is null)>=20 then raise exception 'Ferme un de tes salons avant d’en créer un autre' using errcode='22023';end if;
  insert into artisong_v1.rooms(host,title,mode,request_id) values(u,track_text,payload->>'mode',(payload->>'requestId')::uuid) returning id into room;
  insert into artisong_v1.members(room_id,player) values(room,u);
  insert into artisong_v1.rounds(room_id,n) values(room,1);
  return jsonb_build_object('id',room);
 end if;
 if cmd='find' then
  -- Codes are only shortcuts to open rooms; the room itself still has to be joined.
  select s.id into room from artisong_v1.rooms s where s.code=upper(btrim(coalesce(payload->>'code',''))) and s.ended_at is null;
  if not found then raise exception 'Code inconnu ou salon fermé' using errcode='22023';end if;
  return jsonb_build_object('id',room);
 end if;
 if cmd='catalogue' then select * into r from artisong_v1.rooms s where s.id=room;
 elsif cmd='get' then select * into r from artisong_v1.rooms s where s.id=room for share;
 else select * into r from artisong_v1.rooms s where s.id=room for update;end if;
 if not found then raise exception 'Salon introuvable' using errcode='42501';end if;
 select max(q.n) into current_n from artisong_v1.rounds q where q.room_id=room;
 select * into rr from artisong_v1.rounds q where q.room_id=room and q.n=current_n;
 if cmd='join' then
  if r.ended_at is not null then raise exception 'Ce salon est fermé' using errcode='22023';end if;
  if not exists(select 1 from artisong_v1.members m where m.room_id=room and m.player=u) and (select count(*) from artisong_v1.members m where m.room_id=room)>=40 then raise exception 'Salon complet' using errcode='22023';end if;
  if rr.phase='lobby' or not exists(select 1 from artisong_v1.players p where p.room_id=room and p.n=current_n and p.player=u) then
   insert into artisong_v1.members(room_id,player) values(room,u) on conflict(room_id,player) do update set away=false;
  end if;
  return jsonb_build_object('id',room);
 end if;
 select m.away into is_away from artisong_v1.members m where m.room_id=room and m.player=u;
 if not found then raise exception 'Accès au salon refusé' using errcode='42501';end if;
 if cmd='get' then
  if payload?'n' then
   if coalesce(payload->>'n','') !~ '^[1-9][0-9]{0,2}$' then raise exception 'Partie invalide' using errcode='22023';end if;
   idx:=(payload->>'n')::int;
  else idx:=current_n;end if;
  select * into rr from artisong_v1.rounds q where q.room_id=room and q.n=idx;
  if not found then raise exception 'Partie introuvable' using errcode='22023';end if;
  is_player:=exists(select 1 from artisong_v1.players p where p.room_id=room and p.n=idx and p.player=u);
  select count(*) into cnt from artisong_v1.players p where p.room_id=room and p.n=idx;
  select count(*) into ntracks from artisong_v1.tracks t where t.room_id=room and t.n=idx;
  select count(*) into nballots from artisong_v1.ballots b where b.room_id=room and b.n=idx;
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'avatar',p.avatar) order by lower(p.name),p.id),'[]') into view_people
   from public.artisong_profiles p where
   (rr.phase='lobby' and exists(select 1 from artisong_v1.members m where m.room_id=room and m.player=p.id and not m.away))
   or (rr.phase<>'lobby' and exists(select 1 from artisong_v1.players x where x.room_id=room and x.n=idx and x.player=p.id));
  -- In secret modes every cover and link appears together: a late one would point to the last player.
  masked:=r.mode in ('mystery','mixed') and rr.phase='play' and exists(
   select 1 from artisong_v1.tracks t where t.room_id=room and t.n=idx and t.pending_until>now());
  -- Project explicit columns only. Anonymous rounds never return authors,
  -- per-author submission timestamps, or other players' ballots before results.
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',t.id,'title',t.title,'artist',t.artist,'links',case when masked and t.player<>u then '{}'::jsonb else t.links end,'cover',case when masked and t.player<>u then null else t.cover end,
   'mine',t.player=u,'revision',t.revision,'author',case when t.player=u or r.mode='classic' or rr.phase='results' then t.player else null end)) order by t.id),'[]') into view_tracks
   from artisong_v1.tracks t where t.room_id=room and t.n=idx and (is_player or rr.phase='results')
   and (t.player=u or r.mode='classic' or rr.phase='results' or (rr.phase='play' and cnt>=2 and ntracks=cnt));
  return jsonb_build_object('id',room,'title',r.title,'mode',r.mode,'host',r.host,'code',r.code,'n',idx,'current',current_n,
   'phase',rr.phase,'ended',r.ended_at is not null,'people',view_people,'tracks',view_tracks,
   'player',is_player,'away',is_away,'submitted',ntracks,'total',cnt,'voted',nballots,
   'voters',(select coalesce(jsonb_agg(b.player order by b.player),'[]') from artisong_v1.ballots b where b.room_id=room and b.n=idx),
   'myBallot',(select jsonb_build_object('ranking',b.ranking,'guesses',b.guesses) from artisong_v1.ballots b where b.room_id=room and b.n=idx and b.player=u),
   'results',case when rr.phase='results' then artisong_v1.results(room,idx,r.mode) end);
 end if;
 if r.ended_at is not null then raise exception 'Ce salon est fermé' using errcode='22023';end if;
 if cmd in ('start','exclude','next','end','submit','ballot','unballot','catalogue')
  and coalesce(payload->>'n','')<>current_n::text then
  raise exception 'La partie a changé, actualise le salon' using errcode='22023';
 end if;
 if cmd in ('submit','catalogue') then editing:=coalesce(payload->'replace'='true'::jsonb,false);end if;
 if cmd='catalogue' then
  if rr.phase<>'play' or not exists(select 1 from artisong_v1.players p where p.room_id=room and p.n=current_n and p.player=u)
   or (not editing and exists(select 1 from artisong_v1.tracks t where t.room_id=room and t.n=current_n and t.player=u))
   or (editing and (not exists(select 1 from artisong_v1.tracks t where t.room_id=room and t.n=current_n and t.player=u) or exists(select 1 from artisong_v1.ballots b where b.room_id=room and b.n=current_n) or (r.mode in ('mystery','mixed') and (select count(*) from artisong_v1.tracks t where t.room_id=room and t.n=current_n)=(select count(*) from artisong_v1.players p where p.room_id=room and p.n=current_n))))
   or not exists(select 1 from artisong_private.server_proof p where p.id and p.digest=sha256(convert_to(coalesce(payload->>'proof',''),'UTF8')))
  then return jsonb_build_object('allowed',false);end if;
  perform pg_advisory_xact_lock(48302716);
  if exists(select 1 from artisong_private.music_attempts a where a.user_id=u and a.session_id=rr.quota_id and (not editing or a.edit_attempted_at is not null))
   or (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where a.user_id=u and t.at>=now()-interval '24 hours')>=20
   or (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where t.at>=now()-interval '31 days')>=280
   or (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where t.at>=now()-interval '1 minute')>=9
   or exists(select 1 from artisong_private.music_attempts a where greatest(a.created_at,a.edit_attempted_at)>=now()-interval '2 seconds')
  then return jsonb_build_object('allowed',false);end if;
  insert into artisong_private.music_attempts(user_id,session_id) values(u,rr.quota_id) on conflict(user_id,session_id) do update set edit_attempted_at=now();
  return jsonb_build_object('allowed',true);
 end if;
 if cmd in ('start','exclude','next','end') and u<>r.host then raise exception 'Réservé à l’hôte' using errcode='42501';end if;
 if cmd='end' or (cmd='leave' and u=r.host) then
  update artisong_v1.rooms set ended_at=now() where id=room;
  update artisong_v1.rounds set phase='interrupted' where room_id=room and n=current_n and phase in ('lobby','play');
 elsif cmd='next' then
  if rr.phase<>'results' then raise exception 'La partie n’est pas terminée' using errcode='22023';end if;
  insert into artisong_v1.rounds(room_id,n) values(room,current_n+1);
 elsif cmd='start' then
  if rr.phase<>'lobby' then raise exception 'Partie déjà lancée' using errcode='22023';end if;
  if (select count(*) from artisong_v1.members m where m.room_id=room and not m.away)<2 then raise exception 'Deux joueurs minimum' using errcode='22023';end if;
  insert into artisong_v1.players(room_id,n,player) select room,current_n,m.player from artisong_v1.members m where m.room_id=room and not m.away;
  update artisong_v1.rounds set phase='play' where room_id=room and n=current_n;
 elsif cmd in ('exclude','leave') then
  if cmd='exclude' and coalesce(payload->>'player','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then raise exception 'Joueur invalide' using errcode='22023';end if;
  target:=case when cmd='leave' then u else (payload->>'player')::uuid end;
  if target=r.host then raise exception 'L’hôte ne peut pas être retiré' using errcode='22023';end if;
  update artisong_v1.members set away=true where room_id=room and player=target;
  if rr.phase='play' and exists(select 1 from artisong_v1.players p where p.room_id=room and p.n=current_n and p.player=target) then
   if (select count(*) from artisong_v1.players p where p.room_id=room and p.n=current_n)<=2 then
    update artisong_v1.rounds set phase='interrupted' where room_id=room and n=current_n;
    insert into artisong_v1.rounds(room_id,n) values(room,current_n+1);
   else
    delete from artisong_v1.players where room_id=room and n=current_n and player=target;
    delete from artisong_v1.ballots where room_id=room and n=current_n;
   end if;
  end if;
 elsif cmd='unballot' then
  -- Withdrawing is only possible while others are still ranking: the last ballot closes the round.
  if rr.phase<>'play' then raise exception 'Les résultats sont déjà publiés' using errcode='22023';end if;
  delete from artisong_v1.ballots where room_id=room and n=current_n and player=u;
  if not found then raise exception 'Aucun bulletin à modifier' using errcode='22023';end if;
 elsif cmd in ('submit','ballot') then
  if rr.phase<>'play' or is_away or not exists(select 1 from artisong_v1.players p where p.room_id=room and p.n=current_n and p.player=u) then raise exception 'Tu ne participes pas à cette partie' using errcode='42501';end if;
  if cmd='submit' then
   track_text:=btrim(coalesce(payload->>'title',''));artist_text:=btrim(coalesce(payload->>'artist',''));
   if length(track_text) not between 1 and 160 or length(artist_text) not between 1 and 160 then raise exception 'Titre et artiste requis' using errcode='22023';end if;
   catalogue:='{}';
   trusted:=payload?'proof' and exists(select 1 from artisong_private.server_proof p where p.id and p.digest=sha256(convert_to(coalesce(payload->>'proof',''),'UTF8')));
   if trusted and jsonb_typeof(payload->'catalogue')='object' then catalogue:=payload->'catalogue';end if;
   -- The server looks the track up after answering, then calls artisong_enrich_v1.
   if trusted and payload->'enrich'='true'::jsonb then waiting:=now()+interval '30 seconds';end if;
   if editing then
    if (r.mode in ('mystery','mixed') and (select count(*) from artisong_v1.tracks t where t.room_id=room and t.n=current_n)=(select count(*) from artisong_v1.players p where p.room_id=room and p.n=current_n)) then raise exception 'Les morceaux ont été révélés : la proposition ne peut plus être modifiée' using errcode='22023';end if;
    if exists(select 1 from artisong_v1.ballots b where b.room_id=room and b.n=current_n) then raise exception 'Un bulletin a déjà été validé : la proposition ne peut plus être modifiée' using errcode='22023';end if;
    update artisong_v1.tracks set title=track_text,artist=artist_text,revision=revision+1,
     links=case when jsonb_typeof(catalogue->'links')='object' then catalogue->'links' else '{}' end,
     cover=left(catalogue->>'cover',400),genre=left(catalogue->>'genre',60),pending_until=waiting
     where room_id=room and n=current_n and player=u;
    if not found then raise exception 'Morceau introuvable' using errcode='22023';end if;
   else
    insert into artisong_v1.tracks(room_id,n,player,title,artist,links,cover,genre,pending_until)
    values(room,current_n,u,track_text,artist_text,case when jsonb_typeof(catalogue->'links')='object' then catalogue->'links' else '{}' end,left(catalogue->>'cover',400),left(catalogue->>'genre',60),waiting)
    on conflict(room_id,n,player) do nothing;
    if not found then raise exception 'Ton morceau est déjà enregistré' using errcode='22023';end if;
   end if;
  else
   select count(*) into cnt from artisong_v1.players p where p.room_id=room and p.n=current_n;
   select count(*) into ntracks from artisong_v1.tracks t where t.room_id=room and t.n=current_n;
   if cnt<2 or ntracks<>cnt then raise exception 'Attends toutes les propositions pour valider' using errcode='22023';end if;
   versions:=coalesce(payload->'versions','{}');
   if jsonb_typeof(versions)<>'object'
    or (select count(*) from jsonb_each(versions))<>cnt-1
    or exists(select 1 from artisong_v1.tracks t where t.room_id=room and t.n=current_n and t.player<>u and (versions->(t.id::text)) is distinct from to_jsonb(t.revision))
    then raise exception 'Un morceau a changé. Vérifie ton bulletin et reconfirme' using errcode='22023';end if;
   rank_list:=coalesce(payload->'ranking','[]');guess_map:=coalesce(payload->'guesses','{}');
   if jsonb_typeof(rank_list)<>'array' or jsonb_typeof(guess_map)<>'object' then raise exception 'Bulletin invalide' using errcode='22023';end if;
   if r.mode='mystery' then
    if jsonb_array_length(rank_list)<>0 then raise exception 'Ce mode ne classe pas les morceaux' using errcode='22023';end if;
   else
    if jsonb_array_length(rank_list)<>cnt-1 or (select count(distinct value) from jsonb_array_elements_text(rank_list))<>cnt-1
     or exists(select 1 from jsonb_array_elements_text(rank_list) v where not exists(select 1 from artisong_v1.tracks t where t.room_id=room and t.n=current_n and t.player<>u and t.id::text=v.value))
    then raise exception 'Classe tous les morceaux sauf le tien' using errcode='22023';end if;
   end if;
   if r.mode='classic' then
    if guess_map<>'{}' then raise exception 'Ce mode ne demande pas les auteurs' using errcode='22023';end if;
   else
    if (select count(*) from jsonb_each_text(guess_map))<>cnt-1 or (select count(distinct value) from jsonb_each_text(guess_map))<>cnt-1
     or exists(select 1 from jsonb_each_text(guess_map) g where not exists(select 1 from artisong_v1.tracks t where t.room_id=room and t.n=current_n and t.player<>u and t.id::text=g.key)
      or not exists(select 1 from artisong_v1.players p where p.room_id=room and p.n=current_n and p.player<>u and p.player::text=g.value))
    then raise exception 'Choisis un auteur différent pour chaque morceau' using errcode='22023';end if;
   end if;
   insert into artisong_v1.ballots(room_id,n,player,ranking,guesses) values(room,current_n,u,rank_list,guess_map)
    on conflict(room_id,n,player) do update set ranking=excluded.ranking,guesses=excluded.guesses;
   if (select count(*) from artisong_v1.ballots b where b.room_id=room and b.n=current_n)=cnt then
    update artisong_v1.rounds set phase='results',closed_at=now() where room_id=room and n=current_n;
   end if;
  end if;
 else raise exception 'Action invalide' using errcode='22023';end if;
 return jsonb_build_object('id',room);
end $$;
revoke all on function public.artisong_game_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.artisong_game_v1(text,uuid,jsonb) to authenticated;

-- Action and fresh room state in one call. A failed read never undoes the action.
create or replace function public.artisong_act_v1(cmd text, room uuid, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare done jsonb;
begin
 if cmd is null or cmd not in ('create','join','start','submit','ballot','unballot','exclude','next') then
  raise exception 'Action invalide' using errcode='22023';
 end if;
 done:=public.artisong_game_v1(cmd,room,payload);
 begin
  return public.artisong_game_v1('get',(done->>'id')::uuid,'{}'::jsonb);
 exception when others then return done;
 end;
end $$;
revoke all on function public.artisong_act_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.artisong_act_v1(text,uuid,jsonb) to authenticated;

-- Server only (proof), on the caller's own track and exact revision. Same quotas as the 'catalogue' command.
create or replace function public.artisong_enrich_v1(room uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); quota uuid; rev int; round_n int; found_data jsonb;
begin
 if u is null or payload is null or jsonb_typeof(payload)<>'object'
  or not exists(select 1 from artisong_private.server_proof p
   where p.id and p.digest=sha256(convert_to(coalesce(payload->>'proof',''),'UTF8'))) then
  raise exception 'Accès interdit' using errcode='42501';
 end if;
 if coalesce(payload->>'n','') !~ '^[1-9][0-9]{0,2}$' or coalesce(payload->>'revision','') !~ '^[1-9][0-9]{0,8}$' then
  raise exception 'Requête invalide' using errcode='22023';
 end if;
 round_n:=(payload->>'n')::int;rev:=(payload->>'revision')::int;
 select q.quota_id into quota from artisong_v1.tracks t join artisong_v1.rounds q on q.room_id=t.room_id and q.n=t.n
  where t.room_id=artisong_enrich_v1.room and t.n=round_n and t.player=u and t.revision=rev and t.pending_until is not null;
 if not found then return jsonb_build_object('allowed',false,'retry',false);end if;
 if payload->>'step'='finish' then
  found_data:=case when jsonb_typeof(payload->'catalogue')='object' then payload->'catalogue' else '{}'::jsonb end;
  update artisong_v1.tracks t set pending_until=null,
   links=case when jsonb_typeof(found_data->'links')='object' then found_data->'links' else t.links end,
   cover=coalesce(left(found_data->>'cover',400),t.cover),genre=coalesce(left(found_data->>'genre',60),t.genre)
   where t.room_id=artisong_enrich_v1.room and t.n=round_n and t.player=u and t.revision=rev;
  return jsonb_build_object('allowed',true);
 end if;
 perform pg_advisory_xact_lock(48302716);
 if exists(select 1 from artisong_private.music_attempts a where a.user_id=u and a.session_id=quota and (rev=1 or a.edit_attempted_at is not null))
  or (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where a.user_id=u and t.at>=now()-interval '24 hours')>=20
  or (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where t.at>=now()-interval '31 days')>=280
 then return jsonb_build_object('allowed',false,'retry',false);end if;
 -- Friends often submit together: a busy catalogue is worth another try, a spent quota is not.
 if (select count(*) from artisong_private.music_attempts a cross join lateral (values(a.created_at),(a.edit_attempted_at)) t(at) where t.at>=clock_timestamp()-interval '1 minute')>=9
  or exists(select 1 from artisong_private.music_attempts a where greatest(a.created_at,a.edit_attempted_at)>=clock_timestamp()-interval '2 seconds')
 then return jsonb_build_object('allowed',false,'retry',true);end if;
 insert into artisong_private.music_attempts(user_id,session_id) values(u,quota)
  on conflict(user_id,session_id) do update set edit_attempted_at=now();
 return jsonb_build_object('allowed',true);
end $$;
revoke all on function public.artisong_enrich_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.artisong_enrich_v1(uuid,jsonb) to authenticated;
