import test from 'node:test';
import assert from 'node:assert/strict';
import {handler as endpoint} from '../api/v1-game.js';

process.env.ARTISONG_SUPABASE_URL='https://testartisong.supabase.co';
process.env.ARTISONG_SUPABASE_PUBLISHABLE_KEY='sb_publishable_test_key';
const id='00000000-0000-4000-8000-000000000001';
const token='test.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,sub:id})).toString('base64url')+'.test';
const host='artisong.test';
async function call(body,authenticated=true){
 const headers={host,origin:'https://'+host,'content-type':'application/json','sec-fetch-site':'same-origin'};
 if(authenticated)headers.cookie='__Host-artisong-access='+token;
 const res={code:200,params:null,setHeader(){},status(code){this.code=code;return this},json(x){this.params=x;return this}};
 await endpoint({method:'POST',headers,body},res);return res;
}
test('V1 API requires session and exposes only the intended game actions',async t=>{
 const f=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected network')});
 assert.equal((await call({cmd:'list'},false)).code,401);
 assert.equal((await call({cmd:'catalogue',room:id})).code,400);
 assert.equal((await call({cmd:'get',room:'bad'})).code,400);
 assert.equal(f.mock.callCount(),0);
});
test('V1 API submits normal form and ignores caller supplied catalogue and proof',async t=>{
 delete process.env.ARTISONG_SERVER_PROOF;
 const f=t.mock.method(globalThis,'fetch',async(u,o)=>{
  assert.match(u,/\/rpc\/artisong_act_v1$/);
  assert.equal(o.headers.Authorization,'Bearer '+token);
  const sent=JSON.parse(o.body);
  assert.deepEqual(sent,{cmd:'submit',room:id,payload:{title:'Track',artist:'Artist',n:1,replace:false}});
  return new Response(JSON.stringify({id,phase:'play'}));
 });
 const r=await call({cmd:'submit',room:id,payload:{title:' Track ',artist:'Artist',n:1,proof:'not-trusted',catalogue:{genre:'unverified'}}});
 assert.deepEqual(r.params,{data:{id,phase:'play'}});assert.equal(f.mock.callCount(),1);
});
const reply=(x,status=200)=>new Response(JSON.stringify(x),{status});
test('a database without the V1.9 functions keeps the previous two-step path',async t=>{
 delete process.env.ARTISONG_SERVER_PROOF;
 const seen=[];
 t.mock.method(globalThis,'fetch',async(u,o)=>{
  const {cmd}=JSON.parse(o.body);seen.push(u.split('/').at(-1)+':'+cmd);
  if(u.endsWith('artisong_act_v1'))return reply({code:'PGRST202',message:'missing'},404);
  return reply(cmd==='get'?{id,phase:'play'}:{id});
 });
 assert.deepEqual((await call({cmd:'start',room:id,payload:{n:1}})).params,{data:{id,phase:'play'}});
 assert.deepEqual(seen,['artisong_act_v1:start','artisong_game_v1:start','artisong_game_v1:get']);
});
test('refused actions are never replayed on the fallback path',async t=>{
 const f=t.mock.method(globalThis,'fetch',async()=>reply({message:'Réservé à l’hôte'},403));
 assert.equal((await call({cmd:'next',room:id,payload:{n:1}})).code,403);
 assert.equal(f.mock.callCount(),1);
});
test('a proposal is answered before the catalogue lookup, which waits for its turn then completes the track',async t=>{
 const {play,enrich}=await import('../lib/game-service.js');
 process.env.ARTISONG_SERVER_PROOF='a'.repeat(64);
 t.after(()=>delete process.env.ARTISONG_SERVER_PROOF);
 let turns=0,finished=null,searched=0;
 t.mock.method(globalThis,'fetch',async(u,o)=>{
  u=String(u);
  if(u.includes('deezer')){searched++;return reply(u.includes('/search')?{data:[{type:'track',id:1,title:'Song',link:'https://www.deezer.com/track/1',artist:{name:'Band'},album:{id:2}}]}:{})}
  if(!o.body)throw Error('unexpected '+u);
  const {payload}=JSON.parse(o.body);
  if(u.endsWith('artisong_act_v1')){assert.equal(payload.enrich,true);return reply({id,phase:'play',tracks:[{mine:true,revision:3}]})}
  assert.match(u,/artisong_enrich_v1$/);assert.equal(payload.revision,3);
  if(payload.step==='reserve')return reply(++turns<3?{allowed:false,retry:true}:{allowed:true});
  finished=payload.catalogue;return reply({allowed:true});
 });
 const auth={access:token};let background;
 const state=await play({cmd:'submit',room:id,payload:{title:'Song',artist:'Band',n:1}},auth,p=>{background=p});
 assert.equal(state.phase,'play');assert.equal(searched,0);assert.ok(background);
 await enrich(id,{revision:3},{title:'Song',artist:'Band',n:1,proof:'a'.repeat(64)},auth,async()=>{});
 assert.equal(finished.links.deezer,'https://www.deezer.com/track/1');
});
test('one start request returns the identity, profile and home screen; photos already held are not resent',async t=>{
 const photo='data:image/jpeg;base64,/9j/'+'A'.repeat(400);
 t.mock.method(globalThis,'fetch',async(u,o)=>{
  u=String(u);assert.equal(o.headers.Authorization,'Bearer '+token);
  if(u.includes('artisong_profiles'))return reply([{id,name:'Alice',avatar:photo}]);
  if(u.includes('/rpc/')){const {cmd}=JSON.parse(o.body);return reply(cmd==='list'?{rooms:[{id,faces:[{name:'Alice',avatar:photo}],rounds:[{n:2,phase:'results',closed_at:'2026'}]}],genres:[]}:{id,n:2,phase:'results'})}
  return reply([]);
 });
 const first=(await call({cmd:'boot',payload:{home:true},known:[]})).params;
 assert.equal(first.data.user.id,id);assert.equal(first.data.home.recent.n,2);
 const [ref]=Object.keys(first.avatars);
 assert.equal(first.data.profile.avatar,'ref:'+ref);assert.equal(first.data.home.v1.rooms[0].faces[0].avatar,'ref:'+ref);
 assert.equal(first.avatars[ref],photo);
 assert.deepEqual((await call({cmd:'boot',payload:{home:true},known:[ref]})).params.avatars,{});
 assert.equal((await call({cmd:'boot',payload:{home:true}})).params.data.profile.avatar,photo);
 assert.deepEqual((await call({cmd:'boot'},false)).params,{data:{user:null,expires:0}});
});
