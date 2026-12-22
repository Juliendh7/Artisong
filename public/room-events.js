// One subscription for the visible room. No credentials in the URL or JS storage.
export function roomEvents(wake,request=fetch,now=Date.now){
 let current=null,connection=null,retry=0,failures=0;
 function stop(){
  connection?.abort();
  connection=null;
 }
 async function listen(room,controller){
  const {signal}=controller;
  let timer,renew=false;
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  function deadline(ms){
   clearTimeout(timer);
   timer=setTimeout(()=>controller.abort(),ms);
  }
  try{
   deadline(14000);
   const response=await request('/api/room-events',{
    method:'POST',credentials:'same-origin',cache:'no-store',signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({room})
   });
   if(signal.aborted)return;
   if(!response.ok||!response.body){
    retry=Math.max(retry,now()+Math.min(60,Number(response.headers.get('Retry-After'))||0)*1000);
    return;
   }
   const reader=response.body.getReader(),decoder=new TextDecoder();
   signal.addEventListener('abort',()=>{reader.cancel().catch(()=>{})},{once:true});
   let data='';
   while(!signal.aborted){
    const chunk=await reader.read();
    if(signal.aborted||chunk.done||connection!==controller)return;
    data+=decoder.decode(chunk.value,{stream:true});
    const frames=data.split('\n\n');data=frames.pop();
    if(data.length>512)return;
    for(const frame of frames){
     if(frame==='data: ready'){
      // Catch up after subscribing, including changes during the handshake.
      controller.live=true;wake();
     }else if(frame==='data: ping'){
      failures=0;
     }else if(frame==='data: changed'&&controller.live){
      wake();
     }else if(frame==='data: renew'){
      renew=true;return;
     }else return;
     deadline(36000);
    }
   }
  }catch{/* Adaptive polling covers unavailable streams and network changes. */}
  finally{
   clearTimeout(timer);
   if(connection===controller){
    const wasLive=controller.live;
    stop();
    retry=renew?0:Math.max(retry,now()+Math.min(60000,3000*2**Math.min(5,failures++))+Math.random()*800);
    if(wasLive&&!renew)wake();
   }
  }
 }
 return {
  update(room){
   if(current!==room){stop();current=room;retry=0;failures=0}
   if(room&&!connection&&now()>=retry){
    connection=new AbortController();
    listen(room,connection);
   }
  },
  get live(){return !!connection?.live}
 };
}
