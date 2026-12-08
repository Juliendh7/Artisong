import {url,key} from '../public/v04-config.js';
import {safeLinks,json,fail} from '../lib/music.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export default async function(req,res){
res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
try{
if(req.method!=='POST')throw fail(405,'Méthode interdite');
const bearer=req.headers.authorization;if(typeof bearer!=='string'||!/^Bearer [\w.-]+$/.test(bearer))throw fail(401,'Connexion requise');
const {sid,title,artist}=typeof req.body==='string'?JSON.parse(req.body):req.body||{};
if(!uuid.test(sid)||typeof title!=='string'||typeof artist!=='string'||!title.trim()||!artist.trim()||title.length>160||artist.length>160)throw fail(400,'Titre, artiste et session requis');
const headers={apikey:key,Authorization:bearer,'Content-Type':'application/json'};
const membership=await fetch(url+'/rest/v1/artisong_sessions?select=id,phase&id=eq.'+sid,{headers,signal:AbortSignal.timeout(8000)});
if(!membership.ok||!(await membership.json()).some(x=>x.phase==='submission'))throw fail(403,'Session inaccessible');
const musicKey=process.env.MUSICLINK_API_KEY?.trim();if(!musicKey)throw fail(503,'MusicLink non configuré');
const reserve=await fetch(url+'/rest/v1/rpc/artisong_reserve_music',{method:'POST',headers,body:JSON.stringify({sid}),signal:AbortSignal.timeout(8000)});
if(!reserve.ok||await reserve.json()!==true)throw fail(429,'Résolution indisponible ou quota atteint');
const search=new URL('https://itunes.apple.com/search');search.search=new URLSearchParams({term:title+' '+artist,country:process.env.ITUNES_COUNTRY||'FR',media:'music',entity:'song',limit:'12'});
const data=await json(search,{},8000);
const found=(data.results||[]).find(x=>x.kind==='song'&&x.trackId&&norm(x.trackName)===norm(title)&&norm(x.artistName)===norm(artist));
if(!found)throw fail(404,'Correspondance exacte introuvable');
const target=new URL('https://api.musiclink.one/v2/resolve');target.search=new URLSearchParams({q:String(found.trackId),platform:'apple_music',type:'track'});
const result=await json(target,{headers:{Authorization:'Bearer '+musicKey}},22000);
const item=result.success&&Array.isArray(result.data)&&result.data.find(x=>x.type==='track'&&norm(x.title)===norm(found.trackName)&&norm(x.artist)===norm(found.artistName));
if(!item)throw fail(404,'Correspondance non confirmée');
return res.status(200).json({links:safeLinks(item.platforms)});
}catch(e){return res.status(e.status||502).json({error:e.status?e.message:'Résolution indisponible'});}
}
