import {api} from '../lib/http.js';
import {required,config,uuid} from '../lib/supabase.js';
import {fail} from '../lib/music.js';
import {roomStream} from '../lib/room-stream.js';

export default api('room-events',async(req,res)=>{
 const {room}=req.body;
 if(typeof room!=='string'||!uuid.test(room))throw fail(400,'Salon invalide');
 const auth=await required(req,res);
 if(process.env.ARTISONG_DISABLE_REALTIME==='1'){
  res.setHeader('Retry-After','60');
  throw fail(503,'Actualisation périodique active');
 }
 // The private channel join checks the signed JWT and active membership via RLS.
 if(!res.destroyed)roomStream(res,room.toLowerCase(),auth,config());
});
