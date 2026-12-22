import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {once} from 'node:events';
import {roomStream} from '../lib/room-stream.js';
import {roomEvents} from '../public/room-events.js';
import app from '../api/room-events.js';

class Socket extends EventTarget{
 static pool=[];
 constructor(url){super();Socket.pool.push(this);this.url=url;this.readyState=1}
 send(frame){this.sent=JSON.parse(frame)}
 close(){this.readyState=3}
 emit(event,payload,topic=this.sent.topic){
  this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({event,payload,topic,ref:'1'})}));
 }
}
function connect(room){
 const res=Object.assign(new EventEmitter(),{
  frames:[],setHeader(){},write(x){this.frames.push(x);return true},
  status(code){this.code=code;return this},json(x){this.response=x},end(){this.ended=true}
 });
 roomStream(res,room,{access:'private-token',expires:Date.now()/1000+3600},{url:'https://example.invalid',key:'server-only'},Socket);
 const ws=Socket.pool.at(-1);
 ws.dispatchEvent(new Event('open'));
 return {res,ws};
}

test('40 concurrent room streams relay only fixed frames, isolate rooms and release sockets',()=>{
 const clients=Array.from({length:40},()=>connect('one'));
 try{
  for(const {ws,res} of clients){
   assert.equal(ws.sent.payload.config.private,true);
   assert.equal(ws.sent.payload.access_token,'private-token');
   ws.emit('phx_reply',{status:'ok'});
   ws.emit('broadcast',{event:'changed'},'realtime:artisong:other');
   ws.emit('broadcast',{event:'unknown'});
   assert.deepEqual(res.frames,['data: ready\n\n']);
  }
  for(let i=0;i<100;i++)for(const {ws} of clients)ws.emit('broadcast',{event:'changed',payload:{title:'private',author:'hidden'}});
  for(const {res} of clients)assert.deepEqual(res.frames.slice(1),Array(100).fill('data: changed\n\n'));
 }finally{
  for(const {res,ws} of clients){res.emit('close');assert.equal(ws.readyState,3)}
 }
});
test('failed subscription returns no provider error details',()=>{
 const {ws,res}=connect('other');
 ws.emit('phx_reply',{status:'error',response:{reason:'secret'}});
 assert.equal(res.code,503);assert.equal(ws.readyState,3);
 assert.deepEqual(res.frames,[]);
 assert.doesNotMatch(JSON.stringify(res.response),/secret/);
});
test('Express rejects missing cookies, invalid rooms and cross-origin streams before opening sockets',async t=>{
 process.env.ARTISONG_SUPABASE_URL='https://testartisong.supabase.co';
 process.env.ARTISONG_SUPABASE_PUBLISHABLE_KEY='sb_publishable_test_key';
 process.env.ARTISONG_SERVER_PROOF='a'.repeat(64);
 const local=fetch;
 const quota=t.mock.method(globalThis,'fetch',async()=>Response.json(true));
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());await once(server,'listening');
 const host='127.0.0.1:'+server.address().port;
 const call=(room,origin='https://'+host)=>local('http://'+host,{method:'POST',headers:{origin,'content-type':'application/json','x-vercel-forwarded-for':'192.0.2.1'},body:JSON.stringify({room})});
 assert.equal((await call('x','https://other.invalid')).status,403);
 assert.equal((await call('x')).status,400);
 assert.equal((await call('00000000-0000-4000-8000-000000000001')).status,401);
 assert.equal(quota.mock.callCount(),2);
});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('split frames, reconnection, background shutdown and room switch',async()=>{
 let time=0,count=0;
 const connections=[];
 const stream=roomEvents(()=>count++,async(_,opts)=>{
  const body=new ReadableStream({start(controller){connections.push({controller,opts})}});
  return new Response(body);
 },()=>time);
 const send=async str=>{connections.at(-1).controller.enqueue(new TextEncoder().encode(str));await tick()};
 try{
  stream.update('a');stream.update('a');
  assert.equal(connections.length,1);
  await send('data: rea');assert.equal(stream.live,false);
  await send('dy\n\ndata: ping\n\ndata: changed\n\n');
  assert.equal(count,2);assert.equal(stream.live,true);
  connections[0].controller.close();await tick();
  assert.equal(stream.live,false);assert.equal(count,3);
  stream.update('a');assert.equal(connections.length,1);
  time=5000;stream.update('a');await send('data: ready\n\n');
  stream.update('b');assert.equal(connections[1].opts.signal.aborted,true);
  await send('data: ready\n\ndata: renew\n\n');
  stream.update('b');assert.equal(connections.length,4);
 }finally{stream.update(null)}
 assert.equal(connections.at(-1).opts.signal.aborted,true);
});
test('emergency fallback returns a bounded retry delay without opening a socket',async t=>{
 const local=fetch;
 process.env.ARTISONG_SUPABASE_URL='https://testartisong.supabase.co';
 process.env.ARTISONG_SUPABASE_PUBLISHABLE_KEY='sb_publishable_test_key';
 process.env.ARTISONG_SERVER_PROOF='a'.repeat(64);
 const flag=process.env.ARTISONG_DISABLE_REALTIME;
 process.env.ARTISONG_DISABLE_REALTIME='1';
 t.after(()=>{if(flag===undefined)delete process.env.ARTISONG_DISABLE_REALTIME;else process.env.ARTISONG_DISABLE_REALTIME=flag});
 t.mock.method(globalThis,'fetch',async()=>Response.json(true));
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());await once(server,'listening');
 const host='127.0.0.1:'+server.address().port;
 const token='session.'+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+3600})).toString('base64url')+'.test';
 const r=await local('http://'+host,{method:'POST',headers:{origin:'https://'+host,'content-type':'application/json','x-vercel-forwarded-for':'192.0.2.1',cookie:'__Host-artisong-access='+token},body:JSON.stringify({room:'00000000-0000-4000-8000-000000000001'})});
 assert.equal(r.status,503);assert.equal(r.headers.get('retry-after'),'60');
 assert.equal((await r.json()).error,'Actualisation périodique active');
});
