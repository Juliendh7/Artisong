import {matchScore,searchCatalogue} from './music-match.js';
import {safeLinks,json,fail} from './music.js';
export async function resolveMetadata(title,artist,musicKey){
const found=await searchCatalogue(title,artist,u=>json(u,{redirect:'error'},4000),process.env.ITUNES_COUNTRY||'FR');
if(!found){console.warn('music no match',JSON.stringify([title,artist]));throw fail(404,'Correspondance introuvable')}
const direct=safeLinks({apple_music:found.trackViewUrl});
let links=direct;
if(musicKey){try{
const target=new URL('https://api.musiclink.one/v2/resolve');target.search=new URLSearchParams({q:String(found.trackId),platform:'apple_music',type:'track'});
const result=await json(target,{headers:{Authorization:'Bearer '+musicKey},redirect:'error'},18000);
const item=result.success&&Array.isArray(result.data)&&result.data.filter(x=>x.type==='track').map(x=>({x,score:matchScore(found.trackName,found.artistName,x.title,x.artist)})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score)[0]?.x;
if(item)links={...direct,...safeLinks(item.platforms)};
}catch(e){console.warn('musiclink failed',e.status||e.name);/* A confirmed Apple Music URL remains usable if the cross-platform service fails. */}}

let cover=null;
try{const u=new URL(found.artworkUrl100);if(u.protocol==='https:'&&u.hostname.endsWith('.mzstatic.com')&&!u.username&&!u.password&&!u.port)cover=u.href}catch{}
const genre=typeof found.primaryGenreName==='string'&&found.primaryGenreName.trim()?found.primaryGenreName.trim().slice(0,60):null;
return {links,cover,genre};
}

export async function resolveCatalogue(title,artist,musicKey){return (await resolveMetadata(title,artist,musicKey)).links}

