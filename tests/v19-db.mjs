// Catalogue lookup after the answer: quotas, secrecy, revisions and the combined action.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeTestDb,people} from './v1-db-smoke.mjs';
const {db,rpc,call}=await makeTestDb();
const proof='a'.repeat(64),[a,b,c]=people,trio=[a,b,c];
const act=(p,cmd,room,payload={})=>call(p,'artisong_act_v1',[cmd,room,payload]);
const enrich=(p,room,payload)=>call(p,'artisong_enrich_v1',[room,{proof,n:1,revision:1,...payload}]);
const found={links:{deezer:'https://www.deezer.com/track/1'},cover:'https://cdn-images.dzcdn.net/x.jpg',genre:'Pop'};
try{
 for(const mode of ['mixed','classic']){
  const room=(await act(a,'create',null,{mode,title:'Vitesse'})).id;
  assert.equal((await act(b,'join',room)).people.length,2);await act(c,'join',room);
  assert.equal((await act(a,'start',room,{n:1})).phase,'play');
  await assert.rejects(act(b,'next',room,{n:1}),/hôte/);
  await assert.rejects(act(b,'end',room,{n:1}),/invalide/);
  for(const p of trio)await act(p,'submit',room,{n:1,title:p.name,artist:'X',proof,enrich:true});
  await assert.rejects(enrich(a,room,{proof:'b'.repeat(64),step:'reserve'}),/interdit/);
  assert.deepEqual(await enrich(a,room,{step:'reserve',revision:9}),{allowed:false,retry:false});
  await db.exec("update artisong_private.music_attempts set created_at=created_at-interval '1 hour'");
  assert.deepEqual(await enrich(a,room,{step:'reserve'}),{allowed:true});
  assert.deepEqual(await enrich(b,room,{step:'reserve'}),{allowed:false,retry:true},'two seconds apart');
  assert.deepEqual(await enrich(a,room,{step:'finish',catalogue:found}),{allowed:true});
  const seen=async(p,title)=>(await rpc(p,'get',room)).tracks.find(t=>t.title===title);
  assert.equal((await seen(a,'Alice')).cover,found.cover);
  // Secret modes hide every other cover until the last lookup ends, so none points to its author.
  assert.equal((await seen(b,'Alice')).cover,mode==='classic'?found.cover:undefined);
  for(const p of [b,c])await enrich(p,room,{step:'finish',catalogue:null});
  const shown=await seen(b,'Alice');
  assert.equal(shown.cover,found.cover);assert.equal(shown.revision,1);assert.equal('author' in shown,mode==='classic');
  assert.deepEqual(await enrich(a,room,{step:'finish',catalogue:{cover:'late'}}),{allowed:false,retry:false},'only once');
  await db.exec("update artisong_v1.tracks set pending_until=now()-interval '1 second'");
  assert.equal((await seen(b,'Alice')).cover,found.cover,'an interrupted lookup never hides covers for long');
 }
 // V1.8 code on the V1.9 engine, then rollback and reapply.
 const old=(await rpc(a,'create',null,{mode:'mixed',title:'Ancien'})).id;
 await rpc(b,'join',old);await rpc(a,'start',old,{n:1});
 await rpc(a,'submit',old,{n:1,title:'T',artist:'X',proof,catalogue:found});
 assert.equal((await db.query('select pending_until from artisong_v1.tracks where room_id=$1',[old])).rows[0].pending_until,null);
 const sql=n=>readFile(new URL('../database/'+n+'.sql',import.meta.url),'utf8');
 await db.exec('begin;'+await sql('v15')+await sql('v19-rollback')+'commit;');
 assert.equal((await rpc(a,'get',old)).tracks[0].cover,found.cover);
 await db.exec(await sql('v19'));
 assert.equal((await act(b,'submit',old,{n:1,title:'U',artist:'Y',proof,enrich:true})).submitted,2);
 console.log('V1.9: action unique, recherche différée, quotas, secret, retour arrière OK');
}finally{await db.close()}
