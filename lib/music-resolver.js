import {matchScore,searchCatalogue,parts} from './music-match.js';
import {safeLinks,json,fail} from './music.js';

const lookup=u=>json(u,{redirect:'error'},4000);
const image=(value,suffix)=>{try{const u=new URL(value);return u.protocol==='https:'&&u.hostname.endsWith(suffix)&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}};

// Deezer searches title and artist fields exactly and is fast; Apple stays the fallback for tracks Deezer lacks.
export async function deezerTrack(title,artist){
 const {clean,primary}=parts(title,artist),q=s=>s.replace(/"/g,'');
 for(const query of [`artist:"${q(primary)}" track:"${q(clean)}"`,clean+' '+primary]){
  const u=new URL('https://api.deezer.com/search');u.search=new URLSearchParams({q:query,limit:'25'});
  const d=await lookup(u);
  const hit=(Array.isArray(d?.data)?d.data:[]).filter(x=>x?.type==='track'&&x.id&&x.artist?.name)
   .map(x=>({x,score:Math.max(matchScore(title,artist,x.title,x.artist.name),matchScore(title,artist,x.title_short,x.artist.name))}))
   .filter(x=>x.score>=0).sort((a,b)=>b.score-a.score)[0]?.x;
  if(hit)return hit;
 }
 return null;
}

export async function findTrack(title,artist){
 const dz=await deezerTrack(title,artist).catch(e=>{console.warn('deezer failed',e.status||e.name);return null});
 if(dz)return {platform:'deezer',id:String(dz.id),album:dz.album?.id,name:dz.title,artist:dz.artist.name,links:safeLinks({deezer:dz.link}),cover:image(dz.album?.cover_medium,'.dzcdn.net'),genre:null};
 const it=await searchCatalogue(title,artist,lookup,process.env.ITUNES_COUNTRY||'FR');
 if(!it)return null;
 const genre=typeof it.primaryGenreName==='string'&&it.primaryGenreName.trim()?it.primaryGenreName.trim().slice(0,60):null;
 return {platform:'apple_music',id:String(it.trackId),name:it.trackName,artist:it.artistName,links:safeLinks({apple_music:it.trackViewUrl}),cover:image(it.artworkUrl100,'.mzstatic.com'),genre};
}

async function otherPlatforms(found,musicKey){
 if(!musicKey)return {};
 try{
  const target=new URL('https://api.musiclink.one/v2/resolve');target.search=new URLSearchParams({q:found.id,platform:found.platform,type:'track'});
  const result=await json(target,{headers:{Authorization:'Bearer '+musicKey},redirect:'error'},6000);
  const item=result.success&&Array.isArray(result.data)&&result.data.filter(x=>x.type==='track').map(x=>({x,score:matchScore(found.name,found.artist,x.title,x.artist)})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score)[0]?.x;
  return item?safeLinks(item.platforms):{};
 }catch(e){console.warn('musiclink failed',found.platform,e.status||e.name);return {}}/* The confirmed source link stays usable. */
}

async function albumGenre(id){
 if(!Number.isSafeInteger(id))return null;
 try{const name=(await lookup('https://api.deezer.com/album/'+id))?.genres?.data?.[0]?.name;return typeof name==='string'&&name.trim()?name.trim().slice(0,60):null}catch{return null}
}

async function loadMetadata(title,artist,musicKey){
 const found=await findTrack(title,artist);
 if(!found)throw fail(404,'Correspondance introuvable');
 const [extra,genre]=await Promise.all([otherPlatforms(found,musicKey),found.genre??albumGenre(found.album)]);
 return {links:{...extra,...found.links},cover:found.cover,genre};
}

export async function resolveCatalogue(title,artist,musicKey){return (await resolveMetadata(title,artist,musicKey)).links}

// Cache catalogue data only. Callers still check membership and reserve quota.
const metadata=new Map(),inflight=new Map();
export function resolveMetadata(title,artist,musicKey){
 const key=JSON.stringify([title.trim(),artist.trim(),!!musicKey]);
 const hit=metadata.get(key);
 if(hit?.until>Date.now())return Promise.resolve(hit.value);
 if(inflight.has(key))return inflight.get(key);
 if(inflight.size>=12)throw fail(429,'Catalogue occupé');
 const task=loadMetadata(title,artist,musicKey).then(value=>{
  if(metadata.size>=256)metadata.delete(metadata.keys().next().value);
  metadata.set(key,{value,until:Date.now()+(Object.keys(value.links).length>1?3600000:60000)});
  return value;
 }).finally(()=>inflight.delete(key));
 inflight.set(key,task);
 return task;
}
