import {sameOrigin,body,required,identity,sb,uuid,noStore,safeError} from '../lib/supabase.js';
import {resolveCatalogue} from '../lib/music-resolver.js';
import {fail} from '../lib/music.js';
import {api} from '../lib/http.js';
export default api('v092-recover',handler);
export async function handler(req,res){noStore(res);try{
 if(req.method!=='POST')throw fail(405,'Méthode interdite');sameOrigin(req);const {id}=body(req);if(!uuid.test(id||''))throw fail(400,'Morceau invalide');
 const a=await required(req,res),u=await identity(a);
 const tracks=await sb('/rest/v1/artisong_tracks?select=id,user_id,title,artist,revision,links&id=eq.'+id,'GET',undefined,a.access);
 const t=tracks?.[0];if(!t||t.user_id!==u.id)throw fail(403,'Seul l’auteur du morceau peut compléter ses liens');
 const proof=process.env.ARTISONG_SERVER_PROOF;if(!/^[a-f0-9]{64}$/.test(proof||''))throw fail(503,'Service indisponible');
 const args={tid:id,rev:t.revision,proof};
 if(await sb('/rest/v1/rpc/artisong_reserve_recovery','POST',args,a.access)!==true)throw fail(429,'Récupération déjà tentée ou quota atteint');
 const links=await resolveCatalogue(t.title,t.artist,process.env.MUSICLINK_API_KEY?.trim());
 if(!Object.keys(links).length)throw fail(404,'Aucun lien confirmé');
 const saved=await sb('/rest/v1/rpc/artisong_finish_recovery','POST',{...args,p_links:links},a.access);
 if(!saved||typeof saved!=='object')throw fail(409,'Morceau modifié, récupération annulée');
 return res.status(200).json({links:saved});
}catch(e){return safeError(res,e)}}
