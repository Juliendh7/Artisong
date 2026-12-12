// Shared conservative matching for catalogue metadata.
export const norm=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const credit=/\s*[([]\s*(?:feat(?:uring)?\.?|ft\.?|with)\s+([^\])]+)[\])]\s*$/i;
const trailing=/\s+(?:feat(?:uring)?\.?|ft\.?)\s+(.+)$/i;
function artistParts(value){return String(value||'').split(/\s*(?:,|;|\bfeat(?:uring)?\.?\s+|\bft\.?\s+)\s*/i).map(norm).filter(Boolean)}
function metadata(title,artist){let t=String(title||'').trim();const m=t.match(credit)||t.match(trailing);const parts=artistParts(artist);if(m)t=t.slice(0,m.index).trim();return {title:norm(t),full:norm(title),primary:parts[0],credits:new Set([...parts.slice(1),...(m?artistParts(m[1]):[])].map(x=>x.replace(/ /g,'')))}}
export function matchScore(title,artist,candidateTitle,candidateArtist){const a=metadata(title,artist),b=metadata(candidateTitle,candidateArtist);if(!a.title||!a.primary||a.title!==b.title||a.primary!==b.primary)return -1;
 // Reject conflicting explicitly identified guests, but permit omitted credits.
 if(a.credits.size&&b.credits.size&&![...a.credits].some(x=>b.credits.has(x)))return -1;
 return 10+(a.full===b.full?4:0)+(norm(artist)===norm(candidateArtist)?3:0)+[...a.credits].filter(x=>b.credits.has(x)).length;
}
export function bestTrack(results,title,artist){return (Array.isArray(results)?results:[]).filter(x=>x?.kind==='song'&&x.trackId).map(x=>({x,score:matchScore(title,artist,x.trackName,x.artistName)})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score)[0]?.x||null}
function parts(title,artist){const t=String(title).trim(),m=t.match(credit)||t.match(trailing);return {clean:m?t.slice(0,m.index).trim():t,primary:String(artist).split(/\s*(?:,|;|\bfeat(?:uring)?\.?\s+|\bft\.?\s+)\s*/i)[0].trim()}}
export function searchTerms(title,artist){const {clean,primary}=parts(title,artist);return [...new Set([clean+' '+primary,String(title).trim()+' '+String(artist).trim()])]}
// Free-text search ranks loosely ("Italia Jul" returns Julio Iglesias first), so misses retry by song title, then by artist.
function searches(title,artist){const {clean,primary}=parts(title,artist);return [...searchTerms(title,artist).map(term=>({term,limit:'25'})),{term:clean,attribute:'songTerm',limit:'200'},{term:primary,attribute:'artistTerm',limit:'200'}]}
export async function searchCatalogue(title,artist,request,country='FR'){for(const {term,...extra} of searches(title,artist)){const u=new URL('https://itunes.apple.com/search');u.search=new URLSearchParams({term,country,media:'music',entity:'song',...extra});const d=await request(u);const hit=bestTrack(d?.results,title,artist);if(hit)return hit;console.warn('catalogue miss',JSON.stringify({term,count:d?.resultCount,top:(d?.results||[]).slice(0,3).map(x=>[x.kind,x.trackName,x.artistName])}))}return null}
