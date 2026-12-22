import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {installGame} from '../v1-db-smoke.mjs';
import {install} from '../realtime-db.mjs';
import {pool,game,tx} from './common.mjs';
import {transport} from './transport.mjs';

const db=pool('exercise');
const fixture={exec:statement=>db.query(statement)};
await installGame(fixture);
await install(fixture);
const api=await transport(db);
const parallel=(items,fn)=>Promise.all(items.map(fn));
async function until(test){
 for(let i=0;i<200;i++){if(test())return;await wait(25)}
 throw Error('Timed out waiting for streams');
}
async function watch(p){
 const res=await p.post('stream',{room:p.room},p.abort.signal);
 assert.equal(res.status,200);
 const reader=res.body.getReader(),decoder=new TextDecoder();
 let pending='';
 for(;;){
  const {done,value}=await reader.read();
  if(done){assert.ok(p.abort.signal.aborted);return}
  pending+=decoder.decode(value,{stream:true});
  const frames=pending.split('\n\n');pending=frames.pop();
  for(const frame of frames){
   if(frame==='data: ready')p.ready=true;
   else if(frame==='data: changed')p.signals++;
   else assert.equal(frame,'data: ping');
  }
 }
}
async function run(size,ip){
 const rooms=Array.from({length:size/10},(_,i)=>Array.from({length:10},(_,j)=>({
  ...api.player(ip+i),index:j,abort:new AbortController(),signals:0
 })));
 const players=rooms.flat(),hosts=rooms.map(r=>r[0]);
 const timings=[],streams=[];
 let current=0,peak=0;
 const action=async(p,cmd,payload={},expected=200,room=p.room??null)=>{
  const start=performance.now();
  peak=Math.max(peak,++current);
  try{
   const res=await p.post('game',{cmd,room,payload},AbortSignal.timeout(15000));
   const body=await res.json();
   assert.equal(res.status,expected,cmd+' '+res.status+' '+(body.error||''));
   if(expected===200)timings.push(performance.now()-start);
   return body.data;
  }finally{current--}
 };
 try{
  await db.query("insert into public.artisong_profiles(id,name,platform) select id,'QA-'||left(id::text,8),'spotify' from unnest($1::uuid[]) as id",[players.map(p=>p.id)]);
  await parallel(rooms,async group=>{
   const args={title:'Group '+size,mode:'mixed',requestId:randomUUID()};
   const [first,retry]=await Promise.all([action(group[0],'create',args),action(group[0],'create',args)]);
   assert.equal(first.id,retry.id);
   for(const p of group)p.room=first.id;
  });
  const outsider=api.player(ip+12);
  await action(outsider,'get',{},403,hosts[0].room);
  if(rooms.length>1)await action(hosts[1],'get',{},403,hosts[0].room);
  await parallel(players.filter(p=>p.index),p=>action(p,'join'));
  await action(players[1],'start',{n:1},403);
  for(const p of players)streams.push(watch(p).catch(e=>{if(e.name!=='AbortError')api.problems.push(e)}));
  await until(()=>players.every(p=>p.ready));
  assert.equal(api.sockets.size,size);
  await parallel(hosts,p=>action(p,'start',{n:1}));
  await parallel(players,p=>action(p,'submit',{n:1,title:'Track '+p.index,artist:'Artist '+p.index}));
  await parallel(players,async p=>{
   const state=await action(p,'get');
   assert.equal(state.tracks.length,10);
   assert.equal(state.results,null);
   assert.equal(state.id,p.room);
   const other=state.tracks.filter(t=>!t.mine);
   assert.equal(other.length,9);assert.ok(other.every(t=>!('author' in t)));
   const group=rooms.find(g=>g[0].room===p.room);
   p.ballot={n:1,ranking:other.map(t=>t.id),guesses:Object.fromEntries(other.map(t=>[t.id,group[Number(t.title.split(' ')[1])].id])),
    versions:Object.fromEntries(other.map(t=>[t.id,t.revision]))};
  });
  await action(players[0],'ballot',{...players[0].ballot,versions:{}},400);
  await parallel(hosts,async p=>{
   await Promise.all([action(p,'ballot',p.ballot),action(p,'ballot',p.ballot)]);
   const state=await action(p,'get');
   assert.equal(state.voted,1);
  });
  await parallel(players.filter(p=>p.index),p=>action(p,'ballot',p.ballot));
  await parallel(players,async p=>{
   const state=await action(p,'get');
   assert.equal(state.phase,'results');
   assert.equal(state.voted,10);
   assert.equal(state.results.scores.length,10);
   assert.equal(state.results.scores.reduce((a,b)=>a+b.total,0),150);
  });
  await until(()=>players.every(p=>p.signals>=22));
  assert.ok(players.every(p=>p.signals===22),'unexpected cross-room or duplicate events');
  assert.equal(peak,size);
  assert.deepEqual(api.problems,[]);
  timings.sort((a,b)=>a-b);
  const pct=p=>Math.round(timings[Math.ceil(timings.length*p)-1]);
  console.log(JSON.stringify({size,rooms:rooms.length,peak,successful:timings.length,signals:players.reduce((n,p)=>n+p.signals,0),p50:pct(.50),p95:pct(.95),p99:pct(.99)}));
 }finally{
  players.forEach(p=>p.abort.abort());
  await Promise.all(streams);
  await until(()=>api.sockets.size===0);
 }
}
try{
 for(const [i,n] of [10,50,100].entries())await run(n,20*i+1);
 assert.deepEqual(api.problems,[]);
 // Leave a second round in progress at backup time, with one secret proposal.
 const {id,host}=(await db.query('select id,host from artisong_v1.rooms order by id limit 1')).rows[0];
 for(const [cmd,payload] of [['next',{n:1}],['start',{n:2}],['submit',{n:2,title:'Unreleased',artist:'Fixture'}]]){
  await tx(db,host,c=>game(c,cmd,id,payload));
 }
}finally{await api.close();await db.end()}
