import {sb} from './supabase.js';
import {fail} from './music.js';
import {resolveMetadata} from './music-resolver.js';

export async function play({cmd,room,payload},auth){
  const rpc=(cmd,payload,target=room)=>sb('/rest/v1/rpc/artisong_game_v1','POST',{cmd,room:target,payload},auth.access);
  let input=payload;
  if(cmd==='submit'){
   const {title,artist,n}=payload;
   const replace=payload.replace===true;
   if(typeof title!=='string'||typeof artist!=='string'||!title.trim()||!artist.trim()||title.trim().length>160||artist.trim().length>160||!Number.isInteger(n)||n<1||n>100)throw fail(400,'Titre, artiste et partie requis');
   input={title:title.trim(),artist:artist.trim(),n,replace};
   const proof=process.env.ARTISONG_SERVER_PROOF;
   if(/^[a-f0-9]{64}$/.test(proof||'')){
    const reservation=await rpc('catalogue',{proof,n,replace});
    if(reservation.allowed){
     try{input.catalogue=await resolveMetadata(input.title,input.artist,process.env.MUSICLINK_API_KEY?.trim());input.proof=proof}catch(e){console.warn('catalogue failed',e.status||e.name)/* The submission and fallback searches remain usable. */}
    }
   }
  }
  const result=await rpc(cmd,input);
  // A mutation is committed even if the follow-up read fails. Never replay it.
  if(['create','join','start','submit','ballot','unballot','exclude','next'].includes(cmd)){
   try{return await rpc('get',{},result.id)}catch{}
  }
  return result;
}
