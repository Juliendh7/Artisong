// Local only. Three independent browser contexts, actual SQL game engine, synthetic auth.
import {makeTestDb,people} from './v1-db-smoke.mjs';
import {install} from './realtime-db.mjs';
import express from 'express';
const {db,rpc}=await makeTestDb();
const enabled=process.env.TEST_REALTIME==='1';
const streams=new Set();
if(enabled){
 await install(db);
 await db.listen('artisong_change',topic=>{
  for(const client of streams)if(client.topic===topic)client.res.write('data: changed\n\n');
 });
}
const app=express();
app.use(express.json(),express.static('public'));
app.use((req,res,next)=>{
 const user=people[Number(req.headers['x-test-user'])];
 if(!user)return res.sendStatus(401);
 req.actor=user;next();
});
app.post('/api/room-events',async(req,res)=>{
 if(!enabled)return res.sendStatus(503);
 try{await rpc(req.actor,'get',req.body.room)}catch{return res.sendStatus(403)}
 const client={res,topic:'artisong:'+req.body.room};
 streams.add(client);
 const heartbeat=setInterval(()=>res.write('data: ping\n\n'),15000);
 res.on('close',()=>{clearInterval(heartbeat);streams.delete(client)});
 res.setHeader('content-type','text/event-stream');
 res.write('data: ready\n\n');
});
app.post('/api/session',(req,res)=>{
 if(req.body.op==='bootstrap')return res.json({user:req.actor,expires:Date.now()/1000+3600});
 if(req.body.op==='db')return res.json({data:[req.actor]});
 res.json({data:{current:null,sessions:[],own:[],members:[],tracks:[],votes:[],people:[]}});
});
app.post('/api/v1-game',async(req,res)=>{
 const {cmd,room,payload}=req.body;
 try{
  let data=await rpc(req.actor,cmd,room,payload);
  if(['create','join','start','submit','ballot','unballot','exclude','next'].includes(cmd))data=await rpc(req.actor,'get',data.id);
  res.json({data});
 }catch(e){res.status(400).json({error:e.message})}
});
const server=app.listen(4187,'127.0.0.1',()=>console.log('Ready'));
process.on('SIGTERM',async()=>{server.close();await db.close();process.exit()});
