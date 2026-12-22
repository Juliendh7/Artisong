// Phoenix protocol v1. The server alone handles Supabase credentials.
// A browser receives fixed SSE frames only, never provider data or errors.
export function roomStream(res,room,auth,{url,key},Socket=WebSocket){
 const topic='realtime:artisong:'+room;
 const endpoint=new URL('/realtime/v1/websocket',url);
 endpoint.protocol='wss:';
 endpoint.search=new URLSearchParams({apikey:key,vsn:'1.0.0'});
 const ws=new Socket(endpoint);
 let joined=false,closed=false,beat,expiry,pending=null,ref=1;
 const timeout=setTimeout(()=>finish(),8000);
 const send=(channel,event,payload,id)=>ws.send(JSON.stringify({
  topic:channel,event,payload,ref:id,join_ref:channel===topic?'1':null
 }));
 function finish(renew=false){
  if(closed)return;
  closed=true;
  clearTimeout(timeout);clearInterval(beat);clearTimeout(expiry);
  try{ws.close()}catch{}
  if(res.destroyed||res.writableEnded)return;
  if(!joined)return res.status(503).json({error:'Flux indisponible'});
  res.end(renew?'data: renew\n\n':'');
 }
 function frame(value){
  if(!res.write('data: '+value+'\n\n'))finish();
 }
 res.once('close',()=>finish());
 ws.addEventListener('error',()=>finish());
 ws.addEventListener('close',()=>finish());
 ws.addEventListener('open',()=>{
  if(closed)return;
  send(topic,'phx_join',{access_token:auth.access,config:{
   private:true,broadcast:{ack:false,self:false},presence:{enabled:false,key:''},postgres_changes:[]
  }},'1');
 });
 ws.addEventListener('message',({data})=>{
  if(closed)return;
  let m;
  try{m=JSON.parse(data)}catch{return finish()}
  if(m?.topic==='phoenix'&&pending&&m.event==='phx_reply'&&m.ref===pending&&m.payload?.status==='ok'){
   pending=null;return;
  }
  if(m?.topic!==topic)return;
  if(['phx_error','phx_close'].includes(m.event)||m.payload?.status==='error')return finish();
  if(!joined&&m.event==='phx_reply'&&m.ref==='1'&&m.payload?.status==='ok'){
   clearTimeout(timeout);joined=true;
   res.setHeader('Content-Type','text/event-stream; charset=utf-8');
   res.setHeader('Cache-Control','private, no-store, no-transform');
   res.setHeader('X-Accel-Buffering','no');
   const duration=Math.min(235000,auth.expires*1000-Date.now()-30000);
   expiry=setTimeout(()=>finish(true),Math.max(1000,duration));
   beat=setInterval(()=>{
    if(pending||ws.readyState!==1)return finish();
    pending=String(++ref);send('phoenix','heartbeat',{},pending);
    frame('ping');
   },15000);
   frame('ready');
  }else if(joined&&m.event==='broadcast'&&m.payload?.event==='changed')frame('changed');
 });
}
