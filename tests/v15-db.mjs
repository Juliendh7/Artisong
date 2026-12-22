import {makeTestDb,people} from './v1-db-smoke.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {db,rpc}=await makeTestDb();
const migration=name=>readFile(new URL('../database/'+name+'.sql',import.meta.url),'utf8');
try{
 const create={title:'Test',mode:'mixed',requestId:people[0].id};
 const first=await rpc(people[0],'create',null,create);
 assert.deepEqual(await rpc(people[0],'create',null,create),first);
 await assert.rejects(rpc(people[0],'create',null,{...create,title:'Other'}));
 await db.exec(`
  insert into artisong_v1.rooms(host,title,mode,ended_at)
  select '${people[0].id}',i::text,'classic',now() from generate_series(1,250) i;
  insert into artisong_v1.members(room_id,player) select id,host from artisong_v1.rooms where ended_at is not null;
  insert into artisong_v1.rounds(room_id,n,phase,closed_at) select id,1,'results',now() from artisong_v1.rooms where ended_at is not null;
  analyze;
 `);
 const list=payload=>rpc(people[0],'list',null,payload);
 const page=await list({view:'history'});
 assert.equal(page.more,true);assert.equal(page.rooms.length,20);
 const next=await list({view:'history',offset:20});
 assert.equal(new Set([...page.rooms,...next.rooms].map(r=>r.id)).size,40);
 assert.equal((await list({view:'history',offset:240})).more,false);
 assert.equal((await list({view:'home'})).rooms.length,2);
 assert.equal((await list({})).rooms.length,251);
 assert.equal((await rpc(people[1],'list',null,{view:'history'})).rooms.length,0);
 const quota=async key=>(await db.query("select public.artisong_limit($1,'signup',repeat('c',64)) ok",[key])).rows[0].ok;
 await db.exec('set role anon');
 await assert.rejects(quota('invalid'));
 await assert.rejects(db.exec('select * from artisong_private.api_windows'));
 await db.exec('begin');
 for(let i=1;i<=16;i++)assert.equal(await quota('a'.repeat(64)),i<=15);
 await db.exec('rollback;reset role');
 const bench=async view=>{
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[people[0].id]);
  const times=[];
  for(let i=0;i<6;i++)times.push((await db.query("explain (analyze,format json) select public.artisong_game_v1('list',null,$1)",[JSON.stringify({view})])).rows[0]['QUERY PLAN'][0]['Execution Time']);
  return times.sort((a,b)=>a-b)[3];
 };
 const after=await bench('home');
 await db.exec('begin;'+await migration('v13-secret-proposals')+await migration('v15-rollback')+'commit;');
 assert.equal((await list({})).rooms.length,251);
 console.log('251 salons, EXPLAIN ANALYZE (ms), V1.4 / V1.5',await bench('home'),after);
 await db.exec(await migration('v15'));await db.exec(await migration('v19'));
 assert.deepEqual(await rpc(people[0],'create',null,create),first);
 console.log('Paging, isolation, retry, quota, rollback & reapply OK');
}finally{await db.close()}
