import express from 'express';
import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import {sameOrigin,noStore,body,sb,safeError} from './supabase.js';
import {fail} from './music.js';

function category(route,b){
 if(route==='room-events')return 'session';
 if(route==='session')return b.op==='signup'?'signup':'session';
 if(route!=='v1-game'||b.cmd==='submit')return 'music';
 if(b.cmd==='find')return 'find';
 return ['get','list'].includes(b.cmd)?'read':'write';
}

async function limit(req,res,bucket){
 const proof=process.env.ARTISONG_SERVER_PROOF;
 if(!/^[a-f0-9]{64}$/.test(proof||''))throw fail(503,'Service indisponible');
 const ip=process.env.VERCEL==='1'
  ? (req.headers['x-vercel-forwarded-for']||req.headers['x-forwarded-for']||'').split(',')[0].trim()
  : req.socket.remoteAddress;
 if(!isIP(ip))throw fail(503,'Service indisponible');
 const fingerprint=createHmac('sha256',proof).update('rate:'+ip).digest('hex');
 let ok;
 try{ok=await sb('/rest/v1/rpc/artisong_limit','POST',{proof,category:bucket,fingerprint})}
 catch{throw fail(503,'Contrôle du trafic indisponible')}
 if(ok!==true){
  res.setHeader('Retry-After',String(60-Math.floor(Date.now()/1000)%60));
  throw fail(429,'Trop de demandes. Réessaie dans une minute.');
 }
}

// One app per Vercel entry point. Never dispatch based on a client-supplied route.
export function api(route,handler){
 const app=express();
 app.disable('x-powered-by');
 app.disable('etag');
 app.use((req,res,next)=>{
  noStore(res);
  if(req.method!=='POST')throw fail(405,'Méthode interdite');
  sameOrigin(req);
  next();
 });
 app.use(express.json({limit:20000,inflate:false}));
 app.use(async(req,res)=>{
  const data=body(req);
  await limit(req,res,category(route,data));
  return handler(req,res);
 });
 app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  if(err.type)err=fail(err.status||400,'Corps JSON invalide');
  return safeError(res,err);
 });
 return app;
}
