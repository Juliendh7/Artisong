-- Private invalidations only. Game state and visibility remain in artisong_game_v1.
create or replace function artisong_private.can_listen(channel text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from artisong_v1.members m join artisong_v1.rooms r on r.id=m.room_id
  where m.player=auth.uid() and not m.away and r.ended_at is null
    and channel='artisong:'||m.room_id::text
 )
$$;
revoke all on function artisong_private.can_listen(text) from public,anon,authenticated;
grant execute on function artisong_private.can_listen(text) to authenticated;

drop policy if exists artisong_v17_receive on realtime.messages;
create policy artisong_v17_receive on realtime.messages for select to authenticated
using (extension='broadcast' and topic=(select realtime.topic())
       and (select artisong_private.can_listen(realtime.topic())));

create or replace function artisong_private.signal_room()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 rid uuid;
 marker text;
begin
 if tg_table_name='rooms' then rid:=coalesce(new.id,old.id);
 else rid:=coalesce(new.room_id,old.room_id);end if;
 -- Several tables can change in one action, but one signal per transaction suffices.
 marker:='artisong.room_'||replace(rid::text,'-','');
 if current_setting(marker,true) is distinct from 'sent' then
  perform realtime.send('{}'::jsonb,'changed','artisong:'||rid::text,true);
  perform set_config(marker,'sent',true);
 end if;
 return null;
exception when others then
 -- A temporary Realtime outage must not undo a successful game action.
 raise warning 'Artisong signal unavailable (%)',sqlstate;
 return null;
end $$;
revoke all on function artisong_private.signal_room() from public,anon,authenticated;
do $$
declare t text;
begin
 foreach t in array array['rooms','members','rounds','players','tracks','ballots'] loop
  execute format('drop trigger if exists artisong_v17_signal on artisong_v1.%I',t);
  execute format('create trigger artisong_v17_signal after insert or update or delete on artisong_v1.%I for each row execute function artisong_private.signal_room()',t);
 end loop;
end $$;
