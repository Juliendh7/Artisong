// The confirmed V1 score rules. Legacy rounds keep their existing scoring.
export const MODES=new Set(['classic','mystery','mixed']);

export function validateV1Ballot(mode,playerId,tracks,ballot){
 if(!MODES.has(mode)||!ballot||typeof ballot!=='object')return false;
 const own=tracks.filter(t=>t.user_id===playerId), eligible=tracks.filter(t=>t.user_id!==playerId);
 if(own.length!==1||eligible.length===0||new Set(eligible.map(t=>t.user_id)).size!==eligible.length)return false;
 const needsRanking=mode!=='mystery',needsGuessing=mode!=='classic';
 const {ranking,guesses,revisions}=ballot;
 if(!revisions||Array.isArray(revisions)||typeof revisions!=='object'||Object.keys(revisions).length!==eligible.length||!eligible.every(t=>Object.hasOwn(revisions,t.id)&&revisions[t.id]===t.revision))return false;
 const ids=new Set(eligible.map(t=>t.id)),authors=new Set(eligible.map(t=>t.user_id));
 if(needsRanking){
  if(!Array.isArray(ranking)||ranking.length!==ids.size||new Set(ranking).size!==ids.size||!ranking.every(x=>ids.has(x)))return false;
 }else if(ranking!==undefined&&(!Array.isArray(ranking)||ranking.length))return false;
 if(needsGuessing){
  if(!guesses||Array.isArray(guesses)||typeof guesses!=='object'||Object.keys(guesses).length!==ids.size)return false;
  const picked=new Set();
  for(const [track,author] of Object.entries(guesses)){
   if(!ids.has(track)||!authors.has(author)||picked.has(author))return false;
   picked.add(author);
  }
 }else if(guesses!==undefined&&(!guesses||Array.isArray(guesses)||typeof guesses!=='object'||Object.keys(guesses).length))return false;
 return true;
}

export function scoreV1Round(mode,tracks,ballots){
 if(!MODES.has(mode))throw new TypeError('Unknown V1 mode');
 const byTrack=new Map(tracks.map(t=>[t.id,t]));
 if(byTrack.size!==tracks.length||new Set(tracks.map(t=>t.user_id)).size!==tracks.length)throw new TypeError('Duplicate track or author');
 const byAuthor=new Map(tracks.map(t=>[t.user_id,{userId:t.user_id,music:0,mystery:0,total:0}]));
 const discoveries=new Map(tracks.map(t=>[t.id,[]]));
 for(const [voterId,ballot] of ballots){
  if(!validateV1Ballot(mode,voterId,tracks,ballot))continue;
  if(mode!=='mystery')ballot.ranking.slice(0,3).forEach((id,index)=>{byAuthor.get(byTrack.get(id).user_id).music+=3-index});
  if(mode!=='classic')for(const [id,guess] of Object.entries(ballot.guesses))if(byTrack.get(id).user_id===guess){byAuthor.get(voterId).mystery++;discoveries.get(id).push(voterId)}
 }
 const scores=[...byAuthor.values()].map(x=>({...x,total:x.music+x.mystery})).sort((a,b)=>b.total-a.total);
 return {scores:scores.map(x=>({...x,rank:1+scores.findIndex(y=>y.total===x.total)})),discoveries};
}
