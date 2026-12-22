import {picture} from './images.js?v=190';
const files={brand:'imgANote',home:'imgIconeHome',history:'imgIconeHistory',profile:'imgIconeProfile',play:'imgIconePlay',join:'imgIconeJoin',trophy:'imgIconeTrophy',chart:'imgIconeChart',handle:'imgIconePoignee',note:'imgIconeNote'};
export function designIcon(name){const el=picture('/v1/'+files[name]+'.svg').show();el.className='design-icon design-'+name;el.setAttribute('aria-hidden','true');return el}
export function rankTracks(tracks,votes,requiresCurrentRevisions){
  const valid=new Map();
  function ballotValid(id){
    if(!valid.has(id)){
      const eligible=tracks.filter(t=>t.user_id!==id),ballot=votes.filter(v=>v.voter_id===id);
      valid.set(id,eligible.length>0&&ballot.length===eligible.length&&eligible.every(t=>ballot.some(v=>v.track_id===t.id&&v.track_revision===t.revision)));
    }
    return valid.get(id);
  }
  return tracks.map(t=>({t,score:votes.filter(v=>v.track_id===t.id&&(!requiresCurrentRevisions||ballotValid(v.voter_id))).reduce((sum,v)=>sum+tracks.length-v.rank,0)})).sort((a,b)=>b.score-a.score);
}
export function latestFinished(sessions,own){const mine=new Set(own.map(m=>m.session_id));return sessions.filter(s=>mine.has(s.id)&&s.phase==='closed'&&!s.interrupted).sort((a,b)=>String(b.closed_at||b.created_at||'').localeCompare(String(a.closed_at||a.created_at||'')))[0]??null}
export function summariseResult(session,details){
  if(details.current!==session.id||!details.votes.length)return null;
  const scores=rankTracks(details.tracks,details.votes,session.live_voting),best=scores[0];
  if(!best||best.score<=0)return null;
  return {track:best.t,names:scores.filter(x=>x.score===best.score).map(x=>details.people.find(p=>p.id===x.t.user_id)?.name||'Participant')};
}
