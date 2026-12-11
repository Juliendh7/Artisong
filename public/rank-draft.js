// Store only unpublished track IDs, never authentication or music metadata.
const KEY='artisong-rank-drafts-v1', TTL=7*24*60*60*1000, MAX=30;
export function sameRank(a,b){return a.length===b.length&&a.every((id,i)=>id===b[i])}
export function mergeRank(preferred,eligible){const allowed=new Set(eligible),unique=new Set();for(const id of preferred)if(allowed.has(id))unique.add(id);for(const id of eligible)unique.add(id);return [...unique]}
function read(storage,now){try{const rows=JSON.parse(storage.getItem(KEY)||'[]');return Array.isArray(rows)?rows.filter(r=>r&&typeof r.key==='string'&&Number.isFinite(r.at)&&r.at<=now&&now-r.at<TTL&&Array.isArray(r.rank)&&r.rank.length<=100&&r.rank.every(id=>typeof id==='string'&&id.length<=36)).slice(0,MAX):[]}catch{return []}}
export function loadDraft(storage,key,now=Date.now()){return read(storage,now).find(r=>r.key===key)?.rank||null}
export function saveDraft(storage,key,rank,now=Date.now()){try{const rows=read(storage,now).filter(r=>r.key!==key);storage.setItem(KEY,JSON.stringify([{key,at:now,rank:rank.slice(0,100)},...rows].slice(0,MAX)));return true}catch{return false}}
export function clearDraft(storage,key,now=Date.now()){try{storage.setItem(KEY,JSON.stringify(read(storage,now).filter(r=>r.key!==key)))}catch{}}
