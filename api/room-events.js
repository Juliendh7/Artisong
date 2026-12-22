import {api} from '../lib/http.js';
import {required,config,uuid} from '../lib/supabase.js';
import {fail} from '../lib/music.js';
import {roomStream} from '../lib/room-stream.js';

export default api('room-events',async(req,res)=>{
 const {room}=req.body;
 if(typeof room!=='string'||!uuid.test(room))throw fail(400,'Salon invalide');
 const auth=await required(req,res);
 // The private channel join checks the signed JWT and active membership via RLS.
 if(!res.destroyed)roomStream(res,room.toLowerCase(),auth,config());
});
