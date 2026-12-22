import {sameOrigin,body,required,uuid,noStore,safeError} from '../lib/supabase.js';
import {fail} from '../lib/music.js';
import {play} from '../lib/game-service.js';

import {api} from '../lib/http.js';
const commands=new Set(['list','get','create','find','join','start','submit','ballot','unballot','exclude','leave','next','end']);
export default api('v1-game',handler);
export async function handler(req,res){
 noStore(res);
 try{
  if(req.method!=='POST')throw fail(405,'Méthode interdite');
  sameOrigin(req);
  const {cmd,room=null,payload={}}=body(req);
  if(!commands.has(cmd)||(['list','create','find'].includes(cmd)?room!==null:typeof room!=='string'||!uuid.test(room))||!payload||typeof payload!=='object'||Array.isArray(payload)||(cmd==='find'&&!/^\s*art[a-z0-9]{4}\s*$/i.test(String(payload.code))))throw fail(400,'Requête invalide');
  if(cmd==='list'&&(!['home','history',undefined].includes(payload.view)||('offset' in payload&&(!Number.isSafeInteger(payload.offset)||payload.offset<0||payload.offset>999999999))))throw fail(400,'Page invalide');
  if(cmd==='create'&&'requestId' in payload&&!uuid.test(payload.requestId))throw fail(400,'Création invalide');
  const auth=await required(req,res);
  return res.status(200).json({data:await play({cmd,room,payload},auth)});
 }catch(e){return safeError(res,e)}
}
