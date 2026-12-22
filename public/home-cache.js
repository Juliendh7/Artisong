// Last home screen on this device, shown at once on launch then refreshed. No credentials.
// Photos are stored once each; any refused or damaged entry is simply ignored.
const KEY='artisong-home-19',TTL=7*86400000,MAX=600000;
export function loadHome(storage=()=>window.localStorage,now=Date.now()){
 try{
  const row=JSON.parse(storage().getItem(KEY));
  if(row&&Number.isFinite(row.at)&&row.at<=now&&now-row.at<TTL&&row.profile?.id&&Array.isArray(row.home?.sessions)&&row.avatars&&typeof row.avatars==='object')return row;
 }catch{}
 clearHome(storage);
 return null;
}
export function saveHome(profile,home,avatars,storage=()=>window.localStorage,now=Date.now()){
 try{
  const used={},text=JSON.stringify({profile,home});
  for(const [ref,data] of avatars)if(text.includes('"ref:'+ref+'"'))used[ref]=data;
  const row=JSON.stringify({at:now,profile,home,avatars:used});
  if(row.length>MAX){clearHome(storage);return false}
  storage().setItem(KEY,row);return true;
 }catch{return false}
}
export function clearHome(storage=()=>window.localStorage){try{storage().removeItem(KEY)}catch{}}

// Replace the short photo references sent by the server.
export function hydrate(value,avatars){
 if(Array.isArray(value))return value.map(x=>hydrate(x,avatars));
 if(!value||typeof value!=='object')return value;
 return Object.fromEntries(Object.entries(value).map(([key,x])=>[key,key==='avatar'&&typeof x==='string'&&x.startsWith('ref:')?avatars.get(x.slice(4))||null:hydrate(x,avatars)]));
}
