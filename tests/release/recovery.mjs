import assert from 'node:assert/strict';
import {pool,tx,sql,game} from './common.mjs';

const original=pool('exercise'),copy=pool('recovery');
async function snapshot(db){
 const rows={};
 for(const table of ['public.artisong_profiles','rooms','members','rounds','players','tracks','ballots']){
  const relation=table.includes('.')?table:'artisong_v1.'+table;
  rows[table]=(await db.query('select to_jsonb(t)::text as value from '+relation+' t order by 1')).rows;
 }
 return rows;
}
const read=(db,player,room,n)=>tx(db,player,c=>game(c,'get',room,{n}));
async function check(db,expected,rooms){
 assert.deepEqual(await snapshot(db),expected);
 for(const {id,host} of rooms){
  const before=await read(original,host,id,1);
  const after=await read(db,host,id,1);
  assert.equal(after.phase,'results');
  assert.deepEqual(after.results.scores,before.results.scores);
 }
 const {id,host}=rooms[0];
 const {player}=(await db.query('select player from artisong_v1.members where room_id=$1 and player<>$2 limit 1',[id,host])).rows[0];
 assert.equal((await read(db,host,id,2)).tracks[0].title,'Unreleased');
 assert.equal((await read(db,player,id,2)).tracks.length,0);
 await assert.rejects(read(db,rooms[1].host,id,1),e=>e.code==='42501');
 await assert.rejects(tx(db,player,c=>c.query('select * from artisong_v1.ballots')),e=>e.code==='42501');
}
try{
 const expected=await snapshot(original);
 const rooms=(await original.query('select id,host from artisong_v1.rooms order by id')).rows;
 assert.deepEqual(Object.values(expected).map(x=>x.length),[160,16,160,17,170,161,160]);
 await check(copy,expected,rooms);
 console.log('Restore OK: identical game rows, all 16 scoreboards, active round, permissions');
 const {host,id}=rooms[1];
 await assert.rejects(tx(copy,host,async c=>{
  await game(c,'next',id,{n:1});
  await c.query('select 1/0');
 }),e=>e.code==='22012');
 await check(copy,expected,rooms);
 console.log('Aborted transaction preserved all rows');
 const triggers=async()=>Number((await copy.query("select count(*) n from pg_trigger where tgname='artisong_v17_signal'")).rows[0].n);
 assert.equal(await triggers(),6);
 for(const [name,count] of [['v17-rollback',0],['v17',6]]){
  await copy.query('begin;'+await sql(name)+'commit;');
  assert.equal(await triggers(),count);
  await check(copy,expected,rooms);
  console.log(name+' OK: unchanged data, scores and permissions');
 }
 await tx(copy,host,c=>game(c,'next',id,{n:1}));
 assert.equal((await read(copy,host,id,2)).phase,'lobby');
 assert.equal((await read(original,host,id,1)).current,1);
 console.log('Independent restored database accepts new actions');
}finally{await Promise.all([original.end(),copy.end()])}
