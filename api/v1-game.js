import {sameOrigin,body,required,sb,uuid,noStore,safeError} from '../lib/supabase.js';
import {fail} from '../lib/music.js';
import {resolveMetadata} from '../lib/music-resolver.js';

const commands=new Set(['list','get','create','find','join','start','submit','ballot','unballot','exclude','leave','next','end']);
import {api} from '../lib/http.js';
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
  const rpc=(cmd,payload,target=room)=>sb('/rest/v1/rpc/artisong_game_v1','POST',{cmd,room:target,payload},auth.access);
  let input=payload;
  if(cmd==='submit'){
   const {title,artist,n}=payload;
   const replace=payload.replace===true;
   if(typeof title!=='string'||typeof artist!=='string'||!title.trim()||!artist.trim()||title.trim().length>160||artist.trim().length>160||!Number.isInteger(n)||n<1||n>100)throw fail(400,'Titre, artiste et partie requis');
   input={title:title.trim(),artist:artist.trim(),n,replace};
   const proof=process.env.ARTISONG_SERVER_PROOF;
   if(/^[a-f0-9]{64}$/.test(proof||'')){
    const reservation=await rpc('catalogue',{proof,n,replace});
    if(reservation.allowed){
     try{input.catalogue=await resolveMetadata(input.title,input.artist,process.env.MUSICLINK_API_KEY?.trim());input.proof=proof}catch(e){console.warn('catalogue failed',e.status||e.name)/* The submission and fallback searches remain usable. */}
    }
   }
  }
  const result=await rpc(cmd,input);
  // Room actions answer with the fresh room, saving the client a second round trip; 'get' carries the id callers need.
  if(['create','join','start','submit','ballot','unballot','exclude','next'].includes(cmd)){try{return res.status(200).json({data:await rpc('get',{},result.id)})}catch{/* The action succeeded; the client refreshes on its own. */}}
  return res.status(200).json({data:result});
 }catch(e){return safeError(res,e)}
}
