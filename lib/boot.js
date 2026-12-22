import {refresh,identity,subject,sb,uuid} from './supabase.js';

// Everything the home or history screen shows, in one browser round trip. All reads use the caller's JWT.
export async function home(auth,view='home'){
 const id=subject(auth);
 const read=path=>sb('/rest/v1/'+path,'GET',undefined,auth.access);
 const game=(cmd,room,payload)=>sb('/rest/v1/rpc/artisong_game_v1','POST',{cmd,room,payload},auth.access);
 const rooms=game('list',null,{view});
 const recent=view==='home'?rooms.then(async list=>{
  const last=list.rooms.flatMap(r=>r.rounds.filter(n=>n.phase==='results').map(n=>({id:r.id,n:n.n,at:String(n.closed_at)}))).sort((a,b)=>b.at.localeCompare(a.at))[0];
  return last?await game('get',last.id,{n:last.n}):null;
 }).catch(()=>null):null;
 const [sessions,own,v1,result]=await Promise.all([
  read('artisong_sessions?select=*&order=created_at.desc'),
  read('artisong_members?select=*&user_id=eq.'+id),
  rooms.catch(()=>null),recent
 ]);
 return {sessions,own,v1,recent:result};
}

export async function boot(req,res,{legacy,room,home:wanted}){
 const auth=await refresh(req,res,legacy);
 if(!auth)return {user:null,expires:0};
 const id=subject(auth);
 const profile=sb('/rest/v1/artisong_profiles?select=*&id=eq.'+id,'GET',undefined,auth.access);
 const open=uuid.test(room||'')
  ?sb('/rest/v1/rpc/artisong_game_v1','POST',{cmd:'get',room,payload:{}},auth.access)
   .catch(e=>{if([400,403,404].includes(e.status))return null;throw e}):null;
 const screen=open?open.then(found=>found||!wanted?null:home(auth)):wanted?home(auth):null;
 // A new player has no profile yet, so the game refuses the reads above. That is not a failure.
 const [rows,opened,shown]=await Promise.all([profile,...[open,screen].map(p=>p&&p.then(value=>({value}),error=>({error})))]);
 if(!rows[0]){
  await identity(auth);
  return {user:{id},expires:auth.expires,profile:null};
 }
 for(const part of [opened,shown])if(part?.error)throw part.error;
 return {user:{id},expires:auth.expires,profile:rows[0],room:opened?.value??null,home:shown?.value??null};
}
