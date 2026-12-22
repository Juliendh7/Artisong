import {sameOrigin,body,required,uuid,noStore,safeError} from '../lib/supabase.js';
import {fail} from '../lib/music.js';
import {play} from '../lib/game-service.js';
import {boot,home} from '../lib/boot.js';
import {slim} from '../lib/avatars.js';

import {api} from '../lib/http.js';
const commands=new Set(['boot','home','list','get','create','find','join','start','submit','ballot','unballot','exclude','leave','next','end']);
const roomless=new Set(['boot','home','list','create','find']);
export default api('v1-game',handler);
export async function handler(req,res){
 noStore(res);
 try{
  if(req.method!=='POST')throw fail(405,'Méthode interdite');
  sameOrigin(req);
  const {cmd,room=null,payload={},known}=body(req);
  if(!commands.has(cmd)||(roomless.has(cmd)?room!==null:typeof room!=='string'||!uuid.test(room))||!payload||typeof payload!=='object'||Array.isArray(payload)||(cmd==='find'&&!/^\s*art[a-z0-9]{4}\s*$/i.test(String(payload.code))))throw fail(400,'Requête invalide');
  if(['list','home'].includes(cmd)&&(!['home','history',undefined].includes(payload.view)||('offset' in payload&&(!Number.isSafeInteger(payload.offset)||payload.offset<0||payload.offset>999999999))))throw fail(400,'Page invalide');
  if(cmd==='create'&&'requestId' in payload&&!uuid.test(payload.requestId))throw fail(400,'Création invalide');
  // Work started after the answer must be handed to Vercel, or the instance may stop too early.
  const later=cmd==='submit'?(await import('@vercel/functions')).waitUntil:undefined;
  const auth=cmd==='boot'?null:await required(req,res);
  const work=cmd==='boot'?boot(req,res,payload):cmd==='home'?home(auth,payload.view):play({cmd,room,payload},auth,later);
  work.catch(()=>{});
  await req.gate;
  return res.status(200).json(slim(await work,known));
 }catch(e){
  try{await req.gate}catch(limited){return safeError(res,limited)}
  return safeError(res,e);
 }
}
