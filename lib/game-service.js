import {setTimeout as wait} from 'node:timers/promises';
import {sb} from './supabase.js';
import {fail} from './music.js';
import {resolveMetadata} from './music-resolver.js';

const actions=new Set(['create','join','start','submit','ballot','unballot','exclude','next']);
const call=(name,body,auth)=>sb('/rest/v1/rpc/'+name,'POST',body,auth.access);

async function resolve(input){
 return resolveMetadata(input.title,input.artist,process.env.MUSICLINK_API_KEY?.trim());
}

// The track is already saved and the player answered. Covers and links follow through a room signal.
export async function enrich(room,track,input,auth,pause=wait){
 const step=payload=>call('artisong_enrich_v1',{room,payload:{n:input.n,revision:track.revision,proof:input.proof,...payload}},auth);
 let catalogue=null;
 try{
  // Friends who submit together share one catalogue: wait for a turn rather than give up.
  for(let i=0;i<5;i++){
   const turn=await step({step:'reserve'});
   if(turn.allowed){catalogue=await resolve(input);break}
   if(!turn.retry)break;
   await pause(2100+Math.random()*900);
  }
 }catch(e){console.warn('catalogue failed',e.status||e.name)/* Fallback searches remain usable. */}
 try{await step({step:'finish',catalogue})}catch(e){console.warn('enrich failed',e.status||e.name)}
}

export async function play({cmd,room,payload},auth,later=()=>{}){
 let input=payload;
 const proof=process.env.ARTISONG_SERVER_PROOF,trusted=/^[a-f0-9]{64}$/.test(proof||'');
 if(cmd==='submit'){
  const {title,artist,n}=payload;
  if(typeof title!=='string'||typeof artist!=='string'||!title.trim()||!artist.trim()||title.trim().length>160||artist.trim().length>160||!Number.isInteger(n)||n<1||n>100)throw fail(400,'Titre, artiste et partie requis');
  input={title:title.trim(),artist:artist.trim(),n,replace:payload.replace===true};
 }
 if(!actions.has(cmd))return call('artisong_game_v1',{cmd,room,payload:input},auth);
 let state;
 try{state=await call('artisong_act_v1',{cmd,room,payload:cmd==='submit'&&trusted?{...input,proof,enrich:true}:input},auth)}
 catch(e){
  // 404 means the function itself is missing (V1.9 migration not applied): nothing ran, so use the V1.8 path.
  if(e.status!==404)throw e;
  return twoSteps(cmd,room,input,trusted&&proof,auth);
 }
 if(cmd==='submit'&&trusted){
  const track=state.tracks?.find(t=>t.mine);
  if(track)later(enrich(room,track,{...input,proof},auth));
 }
 return state;
}

async function twoSteps(cmd,room,input,proof,auth){
 const rpc=(cmd,payload,target=room)=>call('artisong_game_v1',{cmd,room:target,payload},auth);
 if(cmd==='submit'&&proof){
  const reservation=await rpc('catalogue',{proof,n:input.n,replace:input.replace});
  if(reservation.allowed){
   try{input={...input,catalogue:await resolve(input),proof}}catch(e){console.warn('catalogue failed',e.status||e.name)}
  }
 }
 const result=await rpc(cmd,input);
 // A mutation is committed even if the follow-up read fails. Never replay it.
 try{return await rpc('get',{},result.id)}catch{return result}
}
