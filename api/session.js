import {fail} from '../lib/music.js';
import {sameOrigin,body,refresh,signup,required,identity,sb,uuid,noStore,safeError} from '../lib/supabase.js';
const tables=new Set(['artisong_profiles','artisong_members','artisong_sessions','artisong_tracks','artisong_votes']);
const actions=new Set(['create','join','submit','edit_track','open','vote','close','next_round','end_session','leave','remove_member']);
function restPath(path,method,data){if(typeof path!=='string'||path.length>500||path.includes('#')||path.includes('\\')||path.includes('%'))throw fail(400,'Chemin invalide');if(path==='rpc/artisong_game'){if(method!=='POST'||!data||!actions.has(data.action)||!(data.sid===null&&data.action==='create'||uuid.test(data.sid||''))||!data.payload||Array.isArray(data.payload)||typeof data.payload!=='object')throw fail(400,'Action invalide');return '/rest/v1/'+path}
const [table,query='',extra]=path.split('?');if(extra!==undefined||!tables.has(table))throw fail(400,'Ressource invalide');const p=new URLSearchParams(query),seen=new Set();for(const [k,v] of p){if(seen.has(k))throw fail(400,'Filtre dupliqué');seen.add(k);if(k==='select'&&v==='*')continue;if(k==='order'&&['created_at.asc','created_at.desc'].includes(v))continue;if(['id','session_id','user_id'].includes(k)&&v.startsWith('eq.')&&uuid.test(v.slice(3)))continue;throw fail(400,'Filtre invalide')}
if(method==='GET'){if(data!==undefined)throw fail(400,'Requête invalide');if(p.get('select')!=='*')throw fail(400,'Sélection invalide')}else if(table==='artisong_profiles'&&['POST','PATCH'].includes(method)){if(!data||Object.keys(data).some(k=>!['id','name','platform','avatar'].includes(k))||!uuid.test(data.id||'')||('avatar' in data&&data.avatar!==null&&(typeof data.avatar!=='string'||data.avatar.length>12000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data.avatar)))||typeof data.name!=='string'||!data.name.trim()||data.name.length>40||!['spotify','apple_music','deezer','youtube_music'].includes(data.platform)||method==='PATCH'&&p.get('id')!=='eq.'+data.id||method==='POST'&&seen.size)throw fail(400,'Profil invalide')}else throw fail(405,'Méthode interdite');return '/rest/v1/'+path}
// Read only the current screen in one browser round trip; all reads use the caller's JWT and RLS.
async function screenSnapshot(b,a){
 if(!uuid.test(b.userId||'')||(b.active!==null&&!uuid.test(b.active||''))||typeof b.followLatest!=='boolean')throw fail(400,'Vue invalide');
 // Supabase validates the signed token on every read. The decoded subject is used only to reject a mismatched filter.
 let sub;try{sub=JSON.parse(Buffer.from(a.access.split('.')[1],'base64url').toString('utf8')).sub}catch{}
 if(sub!==b.userId)throw fail(403,'Profil inaccessible');
 const read=(table,query='')=>sb('/rest/v1/artisong_'+table+'?select=*'+query,'GET',undefined,a.access);
 const [sessions,own]=await Promise.all([read('sessions','&order=created_at.desc'),read('members','&user_id=eq.'+b.userId)]);
 let current=sessions.find(x=>x.id===b.active);
 if(current&&b.followLatest){
  const root=current.room_id||current.id;
  const latest=sessions.filter(x=>(x.room_id||x.id)===root).sort((x,y)=>y.round_number-x.round_number)[0];
  if(latest&&own.some(m=>m.session_id===latest.id&&!m.left_at))current=latest;
 }
 if(!current)return {sessions,own,current:null,members:[],tracks:[],votes:[],people:[]};
 const q='&session_id=eq.'+current.id;
 const [members,tracks,votes,people]=await Promise.all([read('members',q),read('tracks',q+'&order=created_at.asc'),read('votes',q),read('profiles')]);
 return {sessions,own,current:current.id,members,tracks,votes,people};
}
import {api} from '../lib/http.js';
export default api('session',handler);
export async function handler(req,res){noStore(res);try{if(req.method!=='POST')throw fail(405,'Méthode interdite');sameOrigin(req);const b=body(req);if(b.op==='bootstrap'){const a=await refresh(req,res,b.legacy);if(!a)return res.status(200).json({user:null,expires:0});return res.status(200).json({user:await identity(a),expires:a.expires})}if(b.op==='signup'){const a=await signup(req,res);return res.status(200).json({user:a.user||await identity(a),expires:a.expires})}if(b.op==='snapshot'){const a=await required(req,res);return res.status(200).json({data:await screenSnapshot(b,a)})}if(b.op!=='db')throw fail(400,'Action invalide');const path=restPath(b.path,b.method,b.data),a=await required(req,res);const d=await sb(path,b.method,b.data,a.access);return res.status(200).json({data:d})}catch(e){return safeError(res,e)}}
