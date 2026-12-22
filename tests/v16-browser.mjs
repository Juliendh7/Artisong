// Local only. Independent browser contexts, the real Express routes and SQL game engine, synthetic auth and catalogue.
// Optional delays (ms) reproduce the network: NET per browser request, HOP per database call, CATALOGUE per music call.
import {makeTestDb,people} from './v1-db-smoke.mjs';
import {install} from './realtime-db.mjs';
import express from 'express';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const root=resolve(process.env.APP_ROOT||'.');
const {NET=0,HOP=0,CATALOGUE=0}=process.env;
Object.assign(process.env,{VERCEL:'1',ARTISONG_SUPABASE_URL:'https://exercise.supabase.co',ARTISONG_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',
 ARTISONG_SERVER_PROOF:'a'.repeat(64),MUSICLINK_API_KEY:CATALOGUE?'test':'',ARTISONG_DISABLE_REALTIME:process.env.TEST_REALTIME==='1'?'0':'1'});
const {db}=await makeTestDb();
await install(db);
const sockets=new Set();
await db.listen('artisong_change',topic=>{
 for(const s of sockets)if(s.topic==='realtime:'+topic)setTimeout(()=>s.emit('broadcast',{event:'changed'}),Number(HOP));
});
const tokens=people.map(p=>'local.'+Buffer.from(JSON.stringify({sub:p.id,exp:Math.ceil(Date.now()/1000)+7200})).toString('base64url')+'.fixture');
const owner=bearer=>people[tokens.indexOf(bearer)];
const sql=(user,text,args)=>db.transaction(async tx=>{
 await tx.exec('set local role authenticated');
 await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user.id]);
 return (await tx.query(text,args)).rows[0].data;
});
globalThis.WebSocket=class extends EventTarget{
 constructor(){super();this.readyState=1;queueMicrotask(()=>this.dispatchEvent(new Event('open')))}
 close(){sockets.delete(this);this.readyState=3}
 emit(event,payload,ref='1',topic=this.topic){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({event,payload,topic,ref})}))}
 async send(frame){
  const {topic,event,payload,ref}=JSON.parse(frame);
  if(event==='heartbeat')return this.emit('phx_reply',{status:'ok'},ref,'phoenix');
  this.topic=topic;const user=owner(payload.access_token);
  const ok=user&&await sql(user,'select artisong_private.can_listen($1) as data',[topic.slice(9)]);
  if(this.readyState!==1)return;
  if(ok)sockets.add(this);
  this.emit('phx_reply',{status:ok?'ok':'error'});
 }
};
const upstream=globalThis.fetch;
const music={
 'api.deezer.com':u=>{
  const [,name,title]=/^artist:"(.*)" track:"(.*)"$/.exec(u.searchParams.get('q')||'')||[];
  return title?{data:[{type:'track',id:1,title,link:'https://www.deezer.com/track/1',artist:{name},album:{id:2}}]}:{};
 },
 'itunes.apple.com':()=>({results:[]}),'api.musiclink.one':()=>({success:false})
};
globalThis.fetch=async(url,options={})=>{
 const u=new URL(url);
 if(u.hostname==='127.0.0.1')return upstream(url,options);
 if(music[u.hostname]){await wait(Number(CATALOGUE));return Response.json(music[u.hostname](u))}
 if(u.origin!==process.env.ARTISONG_SUPABASE_URL)throw Error('External call '+u.hostname);
 await wait(Number(HOP));
 const name=u.pathname.split('/').at(-1),user=owner(options.headers.Authorization?.slice(7));
 if(name==='artisong_limit')return Response.json(true);
 if(name==='user')return Response.json({id:user.id});
 if(name==='artisong_profiles')return Response.json((await db.query('select * from public.artisong_profiles where id=$1',[user.id])).rows);
 if(!u.pathname.includes('/rpc/'))return Response.json([]);
 const {cmd,room,payload}=JSON.parse(options.body);
 try{
  if(!['artisong_game_v1','artisong_act_v1','artisong_enrich_v1'].includes(name))throw Error('Unknown function '+name);
  return Response.json(name==='artisong_enrich_v1'
   ?await sql(user,'select public.artisong_enrich_v1($1,$2) as data',[room,JSON.stringify(payload)])
   :await sql(user,'select public.'+name+'($1,$2,$3) as data',[cmd,room,JSON.stringify(payload)]));
 }catch(e){return Response.json({message:e.message},{status:e.code==='42501'?403:400})}
};
const app=express();
app.use((req,res,next)=>setTimeout(next,Number(NET)));
app.use(express.static(root+'/public',{setHeaders:(res,path)=>{if(/\.(js|css|svg|woff2)$/.test(path))res.setHeader('Cache-Control',process.env.APP_ROOT?'public, max-age=0, must-revalidate':'public, max-age=3600')}}));
app.use('/api',(req,res,next)=>{
 const token=tokens[Number(req.headers['x-test-user'])];
 req.headers.origin='https://'+req.headers.host;delete req.headers['sec-fetch-site'];
 req.headers['x-vercel-forwarded-for']='192.0.2.1';
 if(token)req.headers.cookie='__Host-artisong-access='+token;
 next();
});
for(const name of ['session','v1-game','room-events','v05-cover'])app.use('/api/'+name,(await import(pathToFileURL(root+'/api/'+name+'.js'))).default);
const server=app.listen(4187,'127.0.0.1',()=>console.log('Ready'));
process.on('SIGTERM',async()=>{server.close();server.closeAllConnections();await db.close();process.exit()});
