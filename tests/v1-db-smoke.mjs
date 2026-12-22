import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const engine=process.env.ARTISONG_PGLITE_MODULE||'@electric-sql/pglite';
const {PGlite}=await import(engine);
export const people=['Alice','Basile','Camille','Diane'].map((name,i)=>({name,id:'00000000-0000-4000-8000-00000000000'+(i+1),platform:'spotify'}));
export async function makeTestDb(){
 const db=new PGlite();
 await installGame(db);
 for(const p of people)await db.query('insert into public.artisong_profiles(id,name,platform) values($1,$2,$3)',[p.id,p.name,p.platform]);
 const rpc=(user,cmd,room=null,payload={})=>db.transaction(async tx=>{
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user.id]);
  return (await tx.query('select public.artisong_game_v1($1,$2,$3) as data',[cmd,room,JSON.stringify(payload)])).rows[0].data;
 });
 const call=(user,name,args)=>db.transaction(async tx=>{
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user.id]);
  return (await tx.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as data',args.map(a=>a&&typeof a==='object'?JSON.stringify(a):a))).rows[0].data;
 });
 return {db,rpc,call};
}
async function run(){
 const {db,rpc}=await makeTestDb();
 try{
  for(const mode of ['classic','mystery','mixed']){
   const {id}=await rpc(people[0],'create',null,{mode,title:'Recette '+mode});
   assert.equal((await rpc(people[0],'get',id)).phase,'lobby');
   await assert.rejects(rpc(people[3],'get',id),/refusé/);
   const {code}=await rpc(people[0],'get',id);assert.match(code,/^ART[A-HJ-NP-Z2-9]{4}$/);
   assert.equal((await rpc(people[1],'find',null,{code:' '+code.toLowerCase()})).id,id);
   await assert.rejects(rpc(people[1],'find',null,{code:'ARTZZZZ'}),/Code inconnu/);
   for(const p of people.slice(1,3))await rpc(p,'join',id);
   const listed=(await rpc(people[1],'list')).rooms.find(x=>x.id===id);assert.equal(listed.code,code);assert.deepEqual(listed.faces.map(f=>f.name),['Alice','Basile','Camille']);
   await assert.rejects(rpc(people[1],'start',id,{n:1}),/hôte/);
   await rpc(people[0],'start',id,{n:1});
   for(const [j,p] of people.slice(0,3).entries()){
    await rpc(p,'submit',id,{n:1,title:'Morceau '+j,artist:'Artiste '+j});
    if(j===1)await rpc(p,'submit',id,{n:1,title:'Morceau 1',artist:'Artiste corrigé',replace:true});
    for(const [i,viewer] of people.slice(0,3).entries()){
     const state=await rpc(viewer,'get',id);
     assert.equal(state.submitted,j+1);
     assert.equal(state.tracks.length,mode==='classic'||j===2?j+1:i<=j?1:0);
     if(mode!=='classic'&&j<2)assert.ok(state.tracks.every(t=>t.mine&&t.author===viewer.id));
     if(mode!=='classic')assert.ok(state.tracks.every(t=>t.mine||!Object.hasOwn(t,'author')));
    }
   }
   if(mode!=='classic')await assert.rejects(rpc(people[1],'submit',id,{n:1,title:'Nouveau titre',artist:'Artiste',replace:true}),/révélés/);
   const before=await rpc(people[0],'get',id);
   assert.equal(before.tracks.find(x=>x.title==='Morceau 1').revision,2);assert.equal(before.phase,'play');
   assert.equal(before.results,null);assert.equal(before.tracks.length,3);
   assert.equal(before.tracks.filter(t=>Object.hasOwn(t,'author')).length,mode==='classic'?3:1);
   await assert.rejects(rpc(people[0],'ballot',id,{n:1,ranking:before.tracks.map(x=>x.id),guesses:{},versions:Object.fromEntries(before.tracks.filter(t=>!t.mine).map(t=>[t.id,t.revision]))}),/Ce mode|Classe tous/);
   await assert.rejects(db.transaction(async t=>{await t.exec('set local role authenticated');await t.query('select * from artisong_v1.tracks')}),/permission denied/);
   for(const p of people.slice(0,3)){
    const state=await rpc(p,'get',id),others=state.tracks.filter(t=>!t.mine);
    const guesses=Object.fromEntries(others.map(t=>[t.id,people[Number(t.title.at(-1))].id]));
    await rpc(p,'ballot',id,{n:1,ranking:mode==='mystery'?[]:others.map(t=>t.id),guesses:mode==='classic'?{}:guesses,versions:Object.fromEntries(others.map(t=>[t.id,t.revision]))});
    if(p===people[0]){
     assert.deepEqual((await rpc(people[1],'get',id)).voters,[p.id]);
     await rpc(p,'unballot',id,{n:1});
     const back=await rpc(p,'get',id);assert.deepEqual(back.voters,[]);assert.equal(back.myBallot,null);
     await assert.rejects(rpc(p,'unballot',id,{n:1}),/Aucun bulletin/);
     await rpc(p,'ballot',id,{n:1,ranking:mode==='mystery'?[]:others.map(t=>t.id),guesses:mode==='classic'?{}:guesses,versions:Object.fromEntries(others.map(t=>[t.id,t.revision]))});
    }
    if(p!==people[2])assert.equal((await rpc(people[0],'get',id)).phase,'play');
   }
   const end=await rpc(people[0],'get',id);
   assert.equal(end.phase,'results');
   await assert.rejects(rpc(people[1],'unballot',id,{n:1}),/déjà publiés/);assert.equal(end.voters.length,3);
   assert.equal(end.tracks.filter(t=>t.author).length,3);
   assert.equal(end.results.scores.reduce((a,b)=>a+b.music,0),mode==='mystery'?0:15);
   assert.equal(end.results.scores.reduce((a,b)=>a+b.mystery,0),mode==='classic'?0:6);
   await rpc(people[0],'next',id,{n:1});
   assert.equal((await rpc(people[0],'get',id)).n,2);
   assert.equal((await rpc(people[0],'get',id,{n:1})).phase,'results');
   await rpc(people[0],'end',id,{n:2});
   await assert.rejects(rpc(people[3],'find',null,{code}),/Code inconnu/);
   assert.equal((await rpc(people[0],'get',id,{n:1})).ended,true);
   assert.equal((await rpc(people[0],'get',id,{n:1})).phase,'results');
   console.log(mode+': progression, masquage, barème, historique et revanche OK');
  }
  await db.exec(await readFile(new URL('../database/v10-game.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v11-unballot.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v12-invite-code.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v13-secret-proposals.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v15.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v19.sql',import.meta.url),'utf8'));
  console.log('Migration réexécutable');
 }finally{await db.close()}
}
if(import.meta.url===new URL(process.argv[1]||'', 'file:').href)await run();

export async function installGame(db){
 await db.exec(`
  create role anon;create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;
  create table public.artisong_profiles(id uuid primary key,name text not null,avatar text,platform text not null);
  create schema artisong_private;
  create table artisong_private.server_proof(id boolean primary key,digest bytea not null);
  create table artisong_private.music_attempts(user_id uuid not null,session_id uuid not null,created_at timestamptz not null default now(),edit_attempted_at timestamptz,primary key(user_id,session_id));
  insert into artisong_private.server_proof values(true,sha256(convert_to(repeat('a',64),'UTF8')));
 `);
 await db.exec(await readFile(new URL('../database/v10-game.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../database/v11-unballot.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../database/v12-invite-code.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v13-secret-proposals.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v15.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../database/v19.sql',import.meta.url),'utf8'));
}
