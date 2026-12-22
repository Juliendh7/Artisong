-- Restore the V1.6 deployment first. No game rows are changed.
do $$
declare t text;
begin
 foreach t in array array['rooms','members','rounds','players','tracks','ballots'] loop
  execute format('drop trigger if exists artisong_v17_signal on artisong_v1.%I',t);
 end loop;
end $$;
drop policy if exists artisong_v17_receive on realtime.messages;
drop function if exists artisong_private.signal_room();
drop function if exists artisong_private.can_listen(text);
