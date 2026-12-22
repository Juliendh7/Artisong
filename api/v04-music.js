import {resolveCatalogue} from '../lib/music-resolver.js';
import {sameOrigin,body,required,config,noStore,safeError} from '../lib/supabase.js';
import {fail} from '../lib/music.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import {api} from '../lib/http.js';
export default api('v04-music',handler);
export async function handler(req,res){
noStore(res);
try{
if(req.method!=='POST')throw fail(405,'Méthode interdite');
sameOrigin(req);const a=await required(req,res);const bearer='Bearer '+a.access;const {url,key}=config();
const {sid,title,artist}=body(req);
if(typeof sid!=='string'||!uuid.test(sid)||typeof title!=='string'||typeof artist!=='string'||!title.trim()||!artist.trim()||title.length>160||artist.length>160)throw fail(400,'Titre, artiste et session requis');
const headers={apikey:key,Authorization:bearer,'Content-Type':'application/json'};
const membership=await fetch(url+'/rest/v1/artisong_sessions?select=id,phase&id=eq.'+sid,{headers,signal:AbortSignal.timeout(6000),redirect:'error'});
if(!membership.ok||!(await membership.json()).some(x=>x.phase==='submission'))throw fail(403,'Session inaccessible');
const musicKey=process.env.MUSICLINK_API_KEY?.trim();
const proof=process.env.ARTISONG_SERVER_PROOF;if(!/^[a-f0-9]{64}$/.test(proof||''))throw fail(503,'Service de résolution indisponible');
const reserve=await fetch(url+'/rest/v1/rpc/artisong_reserve_music_secure',{method:'POST',headers,body:JSON.stringify({sid,proof}),signal:AbortSignal.timeout(8000),redirect:'error'});
if(!reserve.ok||await reserve.json()!==true)throw fail(429,'Résolution indisponible ou quota atteint');
const links=await resolveCatalogue(title,artist,musicKey);
return res.status(200).json({links});

}catch(e){return safeError(res,e);}
}
