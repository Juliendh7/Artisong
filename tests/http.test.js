import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import session from '../api/session.js';
import game from '../api/v1-game.js';
import music from '../api/v04-music.js';
import cover from '../api/v05-cover.js';
import recovery from '../api/v092-recover.js';

process.env.VERCEL='1';
for(const [index,[name,app]] of Object.entries({session,game,music,cover,recovery}).entries()){
 test(name+' enforces same-origin JSON and shared quotas before dispatch',async t=>{
  process.env.ARTISONG_SUPABASE_URL='https://testartisong.supabase.co';
  process.env.ARTISONG_SUPABASE_PUBLISHABLE_KEY='sb_publishable_test_key';
  process.env.ARTISONG_SERVER_PROOF='a'.repeat(64);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const host='127.0.0.1:'+server.address().port;
  const local=fetch;
  const call=(origin='https://'+host,body='{"op":"bootstrap","cmd":"list"}',ip='192.0.2.'+(index+1))=>
   local('http://'+host,{method:'POST',headers:{origin,'content-type':'application/json','x-vercel-forwarded-for':ip},body});
  let allow=false;
  const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
   assert.match(url,/\/rpc\/artisong_limit$/);
   const payload=JSON.parse(options.body);
   assert.match(payload.fingerprint,/^[a-f0-9]{64}$/);
   assert.equal(payload.category,name==='session'?'session':name==='game'?'read':'music');
   return Response.json(allow);
  });
  assert.equal((await call('https://other.invalid')).status,403);
  assert.equal((await call(undefined,'{')).status,400);
  assert.equal((await call(undefined,JSON.stringify({a:'é'.repeat(12000)}))).status,413);
  assert.equal(mock.mock.callCount(),0);
  const blocked=await call();
  assert.equal(blocked.status,429);
  assert.ok(+blocked.headers.get('retry-after')>0);
  assert.equal(blocked.headers.get('access-control-allow-origin'),null);
  allow=true;
  // The spent minute is remembered: same answer, no extra database call. Other addresses still play.
  assert.equal((await call()).status,429);
  assert.equal(mock.mock.callCount(),1);
  const normal=await call(undefined,undefined,'198.51.100.'+(index+1));
  assert.equal(normal.status,({session:200,game:401,music:401,cover:400,recovery:400})[name]);
  assert.equal(mock.mock.callCount(),2);
 });
}
