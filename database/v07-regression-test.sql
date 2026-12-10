begin;
insert into auth.users(id,aud,role,raw_app_meta_data,raw_user_meta_data,is_anonymous) values
('00000000-0000-4000-8000-000000000071','authenticated','authenticated','{}','{}',true),
('00000000-0000-4000-8000-000000000072','authenticated','authenticated','{}','{}',true),
('00000000-0000-4000-8000-000000000073','authenticated','authenticated','{}','{}',true);
insert into public.artisong_profiles(id,name,platform) values
('00000000-0000-4000-8000-000000000071','Audit A','spotify'),
('00000000-0000-4000-8000-000000000072','Audit B','deezer'),
('00000000-0000-4000-8000-000000000073','Audit C','apple_music');
set local role authenticated;
do $$
declare a constant uuid:='00000000-0000-4000-8000-000000000071'; b constant uuid:='00000000-0000-4000-8000-000000000072'; c constant uuid:='00000000-0000-4000-8000-000000000073'; sid uuid; ta uuid; tb uuid; nextid uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 sid:=(public.artisong_game('create',null,'{"title":"Test rollback"}')->>'id')::uuid;
 ta:=(public.artisong_game('submit',sid,'{"title":"Test A","artist":"Audit"}')->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 if exists(select 1 from public.artisong_sessions where id=sid) then raise exception 'FAIL RLS outsider'; end if;
 perform public.artisong_game('join',sid,'{}');
 tb:=(public.artisong_game('submit',sid,'{"title":"Test B","artist":"Audit"}')->>'id')::uuid;
 denied:=false;begin perform public.artisong_game('open',sid,'{}');exception when others then denied:=sqlerrm='Action interdite';end;
 if not denied then raise exception 'FAIL host-only voting';end if;
 if public.artisong_reserve_music_secure(sid,repeat('0',64)) is distinct from false then raise exception 'FAIL server proof';end if;
 perform set_config('request.jwt.claim.sub',c::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 if exists(select 1 from public.artisong_tracks where session_id=sid) then raise exception 'FAIL outsider track visibility';end if;
 denied:=false;begin perform public.artisong_game('submit',sid,'{"title":"Intrusion","artist":"Audit"}');exception when others then denied:=sqlerrm='Session inaccessible';end;
 if not denied then raise exception 'FAIL outsider submit';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.artisong_game('open',sid,'{}');
 denied:=false;begin perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta)));exception when others then denied:=sqlerrm='Classement invalide';end;
 if not denied then raise exception 'FAIL self vote';end if;
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(tb)));
 denied:=false;begin perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(tb)));exception when others then denied:=sqlerrm='Vote déjà enregistré';end;
 if not denied then raise exception 'FAIL duplicate vote';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta)));
 denied:=false;begin perform public.artisong_game('end_session',sid,'{}');exception when others then denied:=sqlerrm='Action interdite';end;
 if not denied then raise exception 'FAIL non-host end';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.artisong_game('close',sid,'{}');
 nextid:=(public.artisong_game('next_round',sid,'{}')->>'id')::uuid;
 if nextid=sid or exists(select 1 from public.artisong_votes where session_id=nextid) or (select count(*) from public.artisong_votes where session_id=sid)<>2 then raise exception 'FAIL round isolation';end if;
 perform set_config('request.jwt.claim.sub',c::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 if (public.artisong_game('join',sid,'{}')->>'id')::uuid<>nextid then raise exception 'FAIL stable invite';end if;
 perform public.artisong_game('leave',sid,'{}');
 if not exists(select 1 from public.artisong_members where session_id=nextid and user_id=c and left_at is not null) then raise exception 'FAIL leave after late join';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.artisong_game('end_session',sid,'{}');
 denied:=false;begin perform public.artisong_game('next_round',sid,'{}');exception when others then denied:=sqlerrm='Action interdite';end;
 if not denied then raise exception 'FAIL closed room restart';end if;
end $$;
select 'PASS: RLS, host rights, quota proof, vote validation, rounds, stable invite, leave and closure' as regression;
rollback;