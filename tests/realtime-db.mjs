import {readFile} from 'node:fs/promises';
import {makeTestDb,people} from './v1-db-smoke.mjs';
import assert from 'node:assert/strict';
const script=name=>readFile(new URL('../database/'+name+'.sql',import.meta.url),'utf8');

export async function install(db){
 await db.exec(`create schema realtime;
 create table realtime.messages(payload jsonb,event text,topic text,private boolean,extension text);
 alter table realtime.messages enable row level security;
 grant usage on schema realtime,artisong_private to authenticated;
 grant select on realtime.messages to authenticated;
 create function realtime.topic() returns text language sql as $$select current_setting('realtime.topic',true)$$;
 create function realtime.send(p jsonb,e text,t text,priv boolean) returns void language plpgsql as $$
 begin
 insert into realtime.messages values(p,e,t,priv,'broadcast');
 perform pg_notify('artisong_change',t);
 end $$;`);
 await db.exec(await script('v17'));
}
if(import.meta.url===new URL(process.argv[1]||'', 'file:').href){
 const {db,rpc}=await makeTestDb();
 try{
  await install(db);
  await db.exec(await script('v17'));
  const [a,b,c]=people;
  const {id}=await rpc(a,'create',null,{mode:'mixed',title:'Isolation'});
  const topic='artisong:'+id;
  const visible=(actor,channel=topic)=>db.transaction(async tx=>{
   await tx.exec('set local role authenticated');
   await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('realtime.topic',$2,true)",[actor.id,channel]);
   return (await tx.query('select * from realtime.messages')).rows;
  });
  assert.deepEqual(await visible(a),[{payload:{},event:'changed',topic,private:true,extension:'broadcast'}]);
  assert.deepEqual(await visible(a,'other'),[]);
  assert.deepEqual(await visible(c),[]);
  await rpc(b,'join',id);
  await rpc(c,'join',id);
  await rpc(a,'start',id,{n:1});
  await assert.rejects(rpc(b,'start',id,{n:1}));
  await rpc(a,'submit',id,{n:1,title:'Hidden',artist:'Secret'});
  assert.equal((await visible(b)).length,5);
  assert.equal((await rpc(b,'get',id)).tracks.length,0);
  await rpc(c,'leave',id,{n:1});
  assert.deepEqual(await visible(c),[]);
  assert.equal((await visible(b)).length,6);
  await db.exec('begin;update artisong_v1.rooms set title=title;rollback;');
  assert.equal((await visible(b)).length,6);
  const started=performance.now();
  const states=await Promise.all(Array.from({length:100},(_,i)=>rpc(i%2?a:b,'get',id)));
  assert.equal(states.length,100);
  assert.equal((await visible(a)).length,6);
  console.log('100 queued reads (ms)',Math.round(performance.now()-started));
  await db.exec(await script('v17-rollback'));
  assert.equal((await rpc(a,'get',id)).id,id);
  console.log('OK: RLS, single signal, rollback, private tracks, removal');
 }finally{await db.close()}
}
