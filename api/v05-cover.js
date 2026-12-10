import {sameOrigin,body,required,sb,uuid,noStore,safeError} from '../lib/supabase.js';
import {fail} from '../lib/music.js';

const cache=new Map(),pending=new Map();
const norm=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();

async function lookup(title,artist){
  const u=new URL('https://itunes.apple.com/search');
  u.search=new URLSearchParams({term:title+' '+artist,country:'FR',media:'music',entity:'song',limit:'12'});
  const r=await fetch(u,{signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!r.ok)throw fail(502,'Pochette indisponible');
  const d=await r.json();
  if(!Array.isArray(d?.results))throw fail(502,'Pochette indisponible');
  const x=d.results.find(x=>norm(x?.trackName)===norm(title)&&norm(x?.artistName)===norm(artist));
  try{
    const p=new URL(x?.artworkUrl100);
    if(p.protocol==='https:'&&p.hostname.endsWith('.mzstatic.com')&&!p.username&&!p.password&&!p.port)return p.href;
  }catch{}
  return null;
}

function coverFor(title,artist){
  const key=JSON.stringify([title,artist]);
  const cached=cache.get(key);
  if(cached?.until>Date.now())return cached.cover;
  cache.delete(key);
  if(pending.has(key))return pending.get(key);
  if(pending.size>=8)throw fail(429,'Trop de recherches de pochettes. Réessaie bientôt.');
  const work=lookup(title,artist).then(cover=>{
    if(cache.size>=256)cache.delete(cache.keys().next().value);
    cache.set(key,{cover,until:Date.now()+(cover?3600000:300000)});
    return cover;
  }).finally(()=>pending.delete(key));
  pending.set(key,work);
  return work;
}

export default async function(req,res){
  noStore(res);
  try{
    if(req.method!=='POST')throw fail(405,'Méthode interdite');
    sameOrigin(req);
    const {id}=body(req);
    if(typeof id!=='string'||!uuid.test(id))throw fail(400,'Morceau invalide');
    const session=await required(req,res);
    const tracks=await sb('/rest/v1/artisong_tracks?select=title,artist&id=eq.'+id,'GET',undefined,session.access);
    if(!Array.isArray(tracks)||!tracks.length)throw fail(404,'Morceau inaccessible');
    const {title,artist}=tracks[0];
    if(typeof title!=='string'||typeof artist!=='string'||!title.trim()||!artist.trim()||title.length>160||artist.length>160)return res.status(200).json({cover:null});
    return res.status(200).json({cover:await coverFor(title,artist)});
  }catch(e){return safeError(res,e)}
}
