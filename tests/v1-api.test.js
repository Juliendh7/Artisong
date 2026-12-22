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
  assert.match(u,/\/rpc\/artisong_game_v1$/);
  assert.equal(o.headers.Authorization,'Bearer '+token);
  const sent=JSON.parse(o.body);
  if(sent.cmd==='get'){assert.deepEqual(sent,{cmd:'get',room:id,payload:{}});return new Response(JSON.stringify({id,phase:'play'}))}
  assert.deepEqual(sent,{cmd:'submit',room:id,payload:{title:'Track',artist:'Artist',n:1,replace:false}});
  return new Response(JSON.stringify({id}));
 });
 const r=await call({cmd:'submit',room:id,payload:{title:' Track ',artist:'Artist',n:1,proof:'not-trusted',catalogue:{genre:'unverified'}}});
 assert.deepEqual(r.params,{data:{id,phase:'play'}});assert.equal(f.mock.callCount(),2);
});
