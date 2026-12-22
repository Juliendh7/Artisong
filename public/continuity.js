// Tab-local, scoped to the current profile. Refusing storage must never block play.
export function memory(user, storage=()=>window.sessionStorage, now=Date.now){
 const key=name=>'artisong-16:'+user()+':'+name;
 function clear(name){try{storage().removeItem(key(name))}catch{}}
 function load(name){
  try{
   const row=JSON.parse(storage().getItem(key(name)));
   if(row&&Number.isFinite(row.at)&&row.at<=now()&&now()-row.at<86400000)return row.data;
  }catch{}
  clear(name);
  return null;
 }
 function save(name,data){
  try{storage().setItem(key(name),JSON.stringify({at:now(),data}));return true}
  catch{return false}
 }
 return {save,load,clear};
}

// Room to reopen after a reload, before the identity is known. The server checks access again.
export function savedRoom(storage=()=>window.sessionStorage,now=Date.now){
 try{
  const store=storage();
  for(let i=0;i<store.length;i++){
   const key=store.key(i);if(!/^artisong-16:[0-9a-f-]{36}:room$/i.test(key))continue;
   const row=JSON.parse(store.getItem(key));
   if(row&&row.at<=now()&&now()-row.at<86400000&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.data))return row.data;
  }
 }catch{}
 return null;
}

export function reconcile(saved,tracks,players){
 const valid=new Set(tracks.map(t=>t.id)),available=new Set(players.map(p=>p.id));
 const preferred=Array.isArray(saved?.rank)?saved.rank:[];
 const rank=[...new Set([...preferred.filter(id=>valid.has(id)),...valid])];
 const guesses={};
 for(const id of rank){
  const player=saved?.guesses?.[id];
  if(available.delete(player))guesses[id]=player;
 }
 return {rank,guesses};
}

export function pollDelay(previous,changed,error){
 if(error)return Math.max(Math.min(60000,previous*2),Math.min(60000,(error.retryAfter||0)*1000));
 return changed===false?Math.min(6000,previous+1000):2000;
}
