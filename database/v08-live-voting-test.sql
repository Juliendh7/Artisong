begin;
insert into auth.users(id,aud,role,raw_app_meta_data,raw_user_meta_data,is_anonymous) values
('00000000-0000-4000-8000-000000000081','authenticated','authenticated','{}','{}',true),
('00000000-0000-4000-8000-000000000082','authenticated','authenticated','{}','{}',true),
('00000000-0000-4000-8000-000000000083','authenticated','authenticated','{}','{}',true);
insert into public.artisong_profiles(id,name,platform) values
('00000000-0000-4000-8000-000000000081','Audit A','spotify'),
('00000000-0000-4000-8000-000000000082','Audit B','deezer'),
('00000000-0000-4000-8000-000000000083','Audit C','apple_music');
set local role authenticated;
do $$
declare a constant uuid:='00000000-0000-4000-8000-000000000081'; b constant uuid:='00000000-0000-4000-8000-000000000082'; c constant uuid:='00000000-0000-4000-8000-000000000083'; sid uuid; ta uuid; tb uuid; tc uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 sid:=(public.artisong_game('create',null,'{"title":"Test rollback","live_voting":true}')->>'id')::uuid;
 ta:=(public.artisong_game('submit',sid,'{"title":"Test A","artist":"Audit"}')->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 perform public.artisong_game('join',sid,'{}');
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta),'versions',jsonb_build_object(ta::text,1)));
 denied:=false;begin perform public.artisong_game('edit_track',sid,'{"title":"Unauthorized","artist":"Audit","revision":1}');exception when others then denied:=sqlerrm='Morceau inchangé ou modifié entre-temps';end;
 if not denied then raise exception 'FAIL owner edit';end if;
 tb:=(public.artisong_game('submit',sid,'{"title":"Test B","artist":"Audit"}')->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.artisong_game('edit_track',sid,'{"title":"Corrected A","artist":"Corrected artist","revision":1}');
 if not exists(select 1 from public.artisong_tracks where id=ta and title='Corrected A' and revision=2) then raise exception 'FAIL edit revision';end if;
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(tb),'versions',jsonb_build_object(tb::text,1)));
 denied:=false;begin perform public.artisong_game('close',sid,'{}');exception when others then denied:=sqlerrm='Votes incomplets ou à reconfirmer';end;
 if not denied then raise exception 'FAIL invalidated vote closure';end if;
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 denied:=false;begin perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta),'versions',jsonb_build_object(ta::text,1)));exception when others then denied:=sqlerrm='Des morceaux ont changé, actualise ton classement';end;
 if not denied then raise exception 'FAIL stale vote';end if;
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta),'versions',jsonb_build_object(ta::text,2)));
 perform set_config('request.jwt.claim.sub',c::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 perform public.artisong_game('join',sid,'{}');
 tc:=(public.artisong_game('submit',sid,'{"title":"Test C","artist":"Audit"}')->>'id')::uuid;
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta,tb),'versions',jsonb_build_object(ta::text,2,tb::text,1)));
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 denied:=false;begin perform public.artisong_game('close',sid,'{}');exception when others then denied:=sqlerrm='Votes incomplets ou à reconfirmer';end;
 if not denied then raise exception 'FAIL new track closure';end if;
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(tb,tc),'versions',jsonb_build_object(tb::text,1,tc::text,1)));
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 perform public.artisong_game('vote',sid,jsonb_build_object('ranking',jsonb_build_array(ta,tc),'versions',jsonb_build_object(ta::text,2,tc::text,1)));
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.artisong_game('close',sid,'{}');
 if not exists(select 1 from public.artisong_sessions where id=sid and phase='closed') then raise exception 'FAIL close';end if;
end $$;
select 'PASS: live voting, owner edit, stale votes, new tracks, reconfirmation, closure' as regression;
rollback;