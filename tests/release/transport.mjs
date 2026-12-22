// Local-only adapter. The Express routes, quotas, SQL engine and SSE encoding run unchanged.
import {once} from 'node:events';
import express from 'express';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {tx,game} from './common.mjs';
import actions from '../../api/v1-game.js';
import events from '../../api/room-events.js';

export async function transport(pool){
 Object.assign(process.env,{VERCEL:'1',ARTISONG_SUPABASE_URL:'https://exercise.supabase.co',
  ARTISONG_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',ARTISONG_SERVER_PROOF:'a'.repeat(64),
  ARTISONG_DISABLE_REALTIME:'0',MUSICLINK_API_KEY:''});
 const request=globalThis.fetch,users=new Map(),sockets=new Set(),problems=[];
 const listener=await pool.connect();
 await listener.query('listen artisong_change');
 listener.on('notification',({payload})=>{
  for(const socket of sockets)if(socket.topic==='realtime:'+payload)socket.emit('broadcast',{event:'changed'});
 });
 globalThis.WebSocket=class extends EventTarget{
  constructor(){super();this.readyState=1;queueMicrotask(()=>this.dispatchEvent(new Event('open')))}
  close(){sockets.delete(this);this.readyState=3}
  emit(event,payload,ref='1',topic=this.topic){
   this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({event,payload,topic,ref})}));
  }
  async send(frame){
   const {topic,event,payload,ref}=JSON.parse(frame);
   if(event==='heartbeat')return this.emit('phx_reply',{status:'ok'},ref,'phoenix');
   this.topic=topic;
   try{
    const id=users.get(payload.access_token);
    assert.ok(id&&payload.config.private);
    const ok=await tx(pool,id,async c=>(await c.query('select artisong_private.can_listen($1) as ok',[topic.slice(9)])).rows[0].ok);
    if(this.readyState!==1)return;
    if(ok)sockets.add(this);
    this.emit('phx_reply',{status:ok?'ok':'error'});
   }catch(e){problems.push(e);this.dispatchEvent(new Event('error'))}
  }
 };
 globalThis.fetch=async(url,options)=>{
  const path=new URL(url);
  assert.equal(path.origin,process.env.ARTISONG_SUPABASE_URL,'No external calls in this test');
  const args=JSON.parse(options.body);
  try{
   if(path.pathname==='/rest/v1/rpc/artisong_limit'){
    const ok=await tx(pool,null,async c=>(await c.query('select public.artisong_limit($1,$2,$3) ok',[args.proof,args.category,args.fingerprint])).rows[0].ok);
    return Response.json(ok);
   }
   const fn=path.pathname.replace('/rest/v1/rpc/','');
   assert.ok(['artisong_game_v1','artisong_act_v1','artisong_enrich_v1'].includes(fn));
   const id=users.get(options.headers.Authorization.slice(7));
   assert.ok(id);
   // No reservations or music provider traffic during a load run.
   if(args.cmd==='catalogue')return Response.json({allowed:false});
   if(fn==='artisong_enrich_v1'){
    if(args.payload.step==='reserve')return Response.json({allowed:false,retry:false});
    return Response.json(await tx(pool,id,async c=>(await c.query('select public.artisong_enrich_v1($1,$2) as data',[args.room,args.payload])).rows[0].data));
   }
   if(fn==='artisong_act_v1')return Response.json(await tx(pool,id,async c=>(await c.query('select public.artisong_act_v1($1,$2,$3) as data',[args.cmd,args.room,args.payload])).rows[0].data));
   return Response.json(await tx(pool,id,c=>game(c,args.cmd,args.room,args.payload)));
  }catch(e){
   if(!['42501','22023'].includes(e.code))problems.push(e);
   return Response.json({message:e.message},{status:e.code==='42501'?403:400});
  }
 };
 const app=express();
 app.use('/game',actions);app.use('/stream',events);
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 const host='127.0.0.1:'+server.address().port;
 function player(ip){
  const id=randomUUID(),token='local.'+Buffer.from(JSON.stringify({sub:id,exp:Math.ceil(Date.now()/1000)+3600})).toString('base64url')+'.fixture';
  users.set(token,id);
  const post=(path,body,signal)=>request('http://'+host+'/'+path,{method:'POST',signal,
   headers:{origin:'https://'+host,'content-type':'application/json','x-vercel-forwarded-for':'192.0.2.'+ip,
   cookie:'__Host-artisong-access='+token},body:JSON.stringify(body)});
  return {id,post};
 }
 return {player,problems,sockets,async close(){
  globalThis.fetch=request;
  server.close();server.closeAllConnections();
  await listener.query('unlisten *');listener.release();
 }};
}
