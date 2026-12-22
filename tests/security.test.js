import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {handler as session} from '../api/session.js';
import {handler as resolve} from '../api/v04-music.js';
import {handler as cover} from '../api/v05-cover.js';
import oldSearch from '../api/search.js';
import oldResolve from '../api/resolve.js';

const id='00000000-0000-4000-8000-000000000071';
const base='https://audittest.supabase.co';
const proof='a'.repeat(64), music='mock-music-key', refresh='mock-refresh-token';
const jwt='eyJhbGciOiJub25lIn0.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,sub:id})).toString('base64url')+'.mocksignature';
const cookie='__Host-artisong-access='+jwt+'; __Host-artisong-refresh='+refresh;
const host='artisong-test.vercel.app';
function request(body,headers={},method='POST'){return {method,body,headers:{host,origin:'https://'+host,'sec-fetch-site':'same-origin','content-type':'application/json',...headers}}}
function response(){return {statusCode:200,headers:{},payload:null,setHeader(k,v){this.headers[k.toLowerCase()]=v},status(n){this.statusCode=n;return this},json(x){this.payload=x;return this},end(){return this}}}
function json(x,status=200){return new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json'}})}
async function call(fn,body,headers={},method='POST'){const r=response();await fn(request(body,headers,method),r);return r}
function mock(t,fn){return t.mock.method(globalThis,'fetch',fn)}
process.env.ARTISONG_SUPABASE_URL=base;
process.env.ARTISONG_SUPABASE_PUBLISHABLE_KEY='sb_publishable_fake_test_key';
process.env.ARTISONG_SERVER_PROOF=proof;
process.env.MUSICLINK_API_KEY=music;

test('syntax and frontend credential boundaries',()=>{for(const f of ['public/v04-app.js','public/pwa.js','public/sw.js','api/session.js','api/v04-music.js','api/v05-cover.js','api/search.js','api/resolve.js','lib/music.js','lib/supabase.js'])execFileSync(process.execPath,['--check',f]);for(const f of ['public/v04-config.js','public/v04-app.js'])assert.doesNotMatch(readFileSync(f,'utf8'),/sb_(?:publishable|secret)_[A-Za-z0-9_-]{12,}|localStorage\.setItem\(storage/);const v=JSON.parse(readFileSync('vercel.json','utf8'));assert.match(JSON.stringify(v.headers),/frame-ancestors 'none'/);assert.match(JSON.stringify(v.headers),/connect-src 'self';/)});
test('cross-origin calls and methods denied without upstream fetch',async t=>{mock(t,()=>{throw Error('must not fetch')});assert.equal((await call(session,{op:'bootstrap'},{origin:'https://untrusted.example'})).statusCode,403);assert.equal((await call(session,{op:'bootstrap'},{},'GET')).statusCode,405);assert.equal((await call(session,{op:'bootstrap'},{'content-type':'text/plain'})).statusCode,415)});
test('bootstrap without a session returns no identity or token',async t=>{mock(t,()=>{throw Error('must not fetch')});const r=await call(session,{op:'bootstrap'});assert.deepEqual(r.payload,{user:null,expires:0});assert.match(r.headers['cache-control'],/no-store/)});
test('signup returns only user identity and writes secure cookies',async t=>{mock(t,async(u,o)=>{assert.equal(String(u),base+'/auth/v1/signup');assert.equal(o.method,'POST');return json({access_token:jwt,refresh_token:refresh,user:{id}})});const r=await call(session,{op:'signup'});assert.equal(r.statusCode,200);assert.equal(r.payload.user.id,id);assert.doesNotMatch(JSON.stringify(r.payload),/mock-refresh-token|mocksignature/);assert.equal(r.headers['set-cookie'].length,2);for(const h of r.headers['set-cookie']){assert.match(h,/HttpOnly/);assert.match(h,/Secure/);assert.match(h,/SameSite=Lax/);assert.match(h,/Path=\//)}});
test('legacy refresh migration preserves identity and hides new tokens',async t=>{mock(t,async(u,o)=>{if(String(u).includes('/token?')){assert.deepEqual(JSON.parse(o.body),{refresh_token:'old-refresh-token'});return json({access_token:jwt,refresh_token:refresh,user:{id}})}assert.equal(String(u),base+'/auth/v1/user');assert.equal(o.headers.Authorization,'Bearer '+jwt);return json({id})});const r=await call(session,{op:'bootstrap',legacy:'old-refresh-token'});assert.equal(r.statusCode,200);assert.equal(r.payload.user.id,id);assert.equal(r.headers['set-cookie'].length,2);assert.doesNotMatch(JSON.stringify(r.payload),/mock-refresh-token|mocksignature/)});
test('proxy allows only explicit resources and preserves caller token',async t=>{const f=mock(t,async(u,o)=>{assert.equal(String(u),base+'/rest/v1/artisong_sessions?select=*&order=created_at.desc');assert.equal(o.headers.Authorization,'Bearer '+jwt);return json([{id}])});const r=await call(session,{op:'db',path:'artisong_sessions?select=*&order=created_at.desc',method:'GET'},{cookie});assert.deepEqual(r.payload,{data:[{id}]});for(const path of ['rpc/artisong_reserve_music','rpc/rls_auto_enable','https://untrusted.example','../auth/v1/user','artisong_profiles?select=*&select=*','artisong_sessions?select=*&id=neq.'+id])assert.equal((await call(session,{op:'db',path,method:'GET'},{cookie})).statusCode,400);assert.equal((await call(session,{op:'db',path:'artisong_votes',method:'POST',data:{}},{cookie})).statusCode,405);assert.equal((await call(session,{op:'db',path:'artisong_sessions?select=*',method:'GET'})).statusCode,401);assert.equal(f.mock.callCount(),1)});
test('music lookup uses secure reservation and never returns secrets',async t=>{let reserved=false;mock(t,async(u,o)=>{u=String(u);if(u.includes('/artisong_sessions?'))return json([{id,phase:'submission'}]);if(u.endsWith('/rpc/artisong_reserve_music_secure')){assert.equal(o.headers.Authorization,'Bearer '+jwt);assert.deepEqual(JSON.parse(o.body),{sid:id,proof});reserved=true;return json(true)}if(u.startsWith('https://itunes.apple.com/'))return json({results:[{kind:'song',trackId:123,trackName:'Song',artistName:'Artist'}]});if(u.startsWith('https://api.musiclink.one/')){assert.ok(reserved);assert.equal(o.headers.Authorization,'Bearer '+music);assert.equal(o.redirect,'error');return json({success:true,data:[{type:'track',title:'Song',artist:'Artist',platforms:{spotify:'https://open.spotify.com/track/123',deezer:'https://untrusted.example/track/123'}}]})}throw Error('Unexpected request')});const r=await call(resolve,{sid:id,title:'Song',artist:'Artist'},{cookie});assert.equal(r.statusCode,200);assert.deepEqual(r.payload,{links:{spotify:'https://open.spotify.com/track/123'}});assert.doesNotMatch(JSON.stringify(r.payload),/mock-music-key|mocksignature/);assert.equal((await call(resolve,{sid:id,title:'Song',artist:'Artist'})).statusCode,401)});
test('artwork access is checked before any external request',async t=>{const f=mock(t,async(u,o)=>{assert.equal(String(u),base+'/rest/v1/artisong_tracks?select=title,artist&id=eq.'+id);assert.equal(o.headers.Authorization,'Bearer '+jwt);return json([])});assert.equal((await call(cover,{id},{cookie})).statusCode,404);assert.equal((await call(cover,{id})).statusCode,401);assert.equal(f.mock.callCount(),1)});
test('legacy prototype endpoints are disabled',async()=>{assert.equal((await call(oldSearch,{})).statusCode,410);assert.equal((await call(oldResolve,{})).statusCode,410)});

test('JSON media type is matched exactly and accepts charset',async t=>{
  const f=mock(t,()=>{throw Error('must not fetch')});
  assert.equal((await call(session,{op:'bootstrap'},{'content-type':'application/json; charset=utf-8'})).statusCode,200);
  assert.equal((await call(session,{op:'bootstrap'},{'content-type':'application/jsonp'})).statusCode,415);
  assert.equal(f.mock.callCount(),0);
});
test('new access cookies expire no later than their issued JWT',async t=>{
  mock(t,async()=>json({access_token:jwt,refresh_token:refresh,user:{id}}));
  const r=await call(session,{op:'signup'});
  const ttl=Number(/Max-Age=(\d+)/.exec(r.headers['set-cookie'][0])[1]);
  assert.ok(ttl>0&&ttl<=3600);
});
test('authorized cover requests share a bounded upstream lookup but still check membership',async t=>{
  let authReads=0,apple=0;
  mock(t,async u=>{
    if(String(u).startsWith(base)){
      authReads++;return json(authReads<=2?[{title:'Cached',artist:'Artist'}]:[]);
    }
    if(String(u).startsWith('https://api.deezer.com/'))return json({data:[]});
    apple++;
    return json({results:[{kind:'song',trackId:456,trackName:'Cached',artistName:'Artist',artworkUrl100:'https://is1-ssl.mzstatic.com/image.jpg'}]});
  });
  const result=await Promise.all([call(cover,{id},{cookie}),call(cover,{id},{cookie})]);
  for(const r of result)assert.deepEqual(r.payload,{cover:'https://is1-ssl.mzstatic.com/image.jpg'});
  assert.equal((await call(cover,{id},{cookie})).statusCode,404);
  assert.equal(authReads,3);
  assert.equal(apple,1);
});

test('screen snapshot batches reads with caller token and follows authorized latest round',async t=>{
 const newer='00000000-0000-4000-8000-000000000072',seen=[];
 mock(t,async(u,o)=>{const path=String(u).slice(base.length);seen.push(path);assert.equal(o.headers.Authorization,'Bearer '+jwt);
 if(path.includes('artisong_sessions?'))return json([{id,round_number:1},{id:newer,room_id:id,round_number:2}]);
 if(path.includes('user_id=eq.'))return json([{session_id:id,user_id:id},{session_id:newer,user_id:id}]);
 if(path.includes('artisong_profiles?'))return json([{id,name:'Tester'}]);
 if(path.includes('session_id=eq.'+newer))return json([]);
 throw Error('Unexpected '+path)});
 const r=await call(session,{op:'snapshot',userId:id,active:id,followLatest:true},{cookie});
 assert.equal(r.statusCode,200);assert.equal(r.payload.data.current,newer);assert.equal(seen.length,6);
 assert.equal((await call(session,{op:'snapshot',userId:newer,active:id,followLatest:true},{cookie})).statusCode,403);
 assert.equal((await call(session,{op:'snapshot',userId:id,active:'invalid',followLatest:true},{cookie})).statusCode,400);
 assert.equal((await call(session,{op:'snapshot',userId:id,active:id,followLatest:true})).statusCode,401);
 assert.equal(seen.length,6);
});
test('home snapshot only loads session and membership lists',async t=>{
 const f=mock(t,async(u,o)=>{assert.equal(o.headers.Authorization,'Bearer '+jwt);return json([])});
 const r=await call(session,{op:'snapshot',userId:id,active:null,followLatest:true},{cookie});
 assert.equal(r.statusCode,200);assert.equal(r.payload.data.current,null);assert.equal(f.mock.callCount(),2);
});
test('V0.8 retains region and responsive stylesheet',()=>{
 const v=JSON.parse(readFileSync('vercel.json','utf8'));assert.deepEqual(v.regions,['dub1']);
 const css=readFileSync('public/v05.css','utf8');assert.ok(css.includes('.vote-card'));assert.ok(css.includes('@media(min-width:740px)'));
 const js=readFileSync('public/v04-app.js','utf8');assert.ok(js.includes('await render(screen)'));assert.ok(js.includes('fallback-play'));
});

test('track correction passes only authenticated game RPC with revision',async t=>{
 const edit={action:'edit_track',sid:id,payload:{title:'Correct title',artist:'Correct artist',revision:1,links:{}}};
 const f=mock(t,async(u,o)=>{assert.equal(String(u),base+'/rest/v1/rpc/artisong_game');assert.equal(o.headers.Authorization,'Bearer '+jwt);assert.deepEqual(JSON.parse(o.body),edit);return json({id})});
 assert.equal((await call(session,{op:'db',path:'rpc/artisong_game',method:'POST',data:edit},{cookie})).statusCode,200);
 assert.equal((await call(session,{op:'db',path:'rpc/artisong_game',method:'POST',data:edit})).statusCode,401);
 assert.equal((await call(session,{op:'db',path:'artisong_tracks?id=eq.'+id,method:'PATCH',data:{title:'Unauthorized'}},{cookie})).statusCode,405);
 assert.equal(f.mock.callCount(),1);
});

test('local ranking drafts preserve order, isolate parties, expire and never publish',async()=>{
 const {sameRank,mergeRank,loadDraft,saveDraft,clearDraft}=await import('../public/rank-draft.js');
 const m=new Map(),storage={getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v)},now=Date.now();
 assert.deepEqual(mergeRank(['b','a','obsolete','b'],['a','b','c']),['b','a','c']);
 assert.equal(sameRank(['a','b'],['b','a']),false);assert.equal(sameRank(['a','b'],['a','b']),true);
 assert.equal(saveDraft(storage,'user1:round1',['b','a'],now),true);
 assert.deepEqual(loadDraft(storage,'user1:round1',now),['b','a']);
 assert.equal(loadDraft(storage,'user2:round1',now),null);
 assert.equal(loadDraft(storage,'user1:round2',now),null);
 assert.equal(loadDraft(storage,'user1:round1',now+8*86400000),null);
 clearDraft(storage,'user1:round1',now);assert.equal(loadDraft(storage,'user1:round1',now),null);
 assert.equal(saveDraft({getItem(){throw Error()},setItem(){throw Error()}},'x',['a'],now),false);
});

test('UI kit uses static icons, native dialogs and local stage navigation',async()=>{
 const {icon,decorateAction}=await import('../public/ui-kit.js');
 const make=tag=>({tag,children:[],classList:{add(){}},setAttribute(){},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a}});
 const old=globalThis.document;globalThis.document={createElement:make};
 try{const b=make('button');decorateAction(b,'plus','Créer','Une session');assert.equal(b.children.length,3);assert.equal(b.children[1].children[0].textContent,'Créer');assert.doesNotMatch(icon('<script>').innerHTML,/<script>/)}finally{globalThis.document=old}
 const js=readFileSync('public/v04-app.js','utf8'),css=readFileSync('public/v05.css','utf8');
 assert.ok(js.includes('mountStages(s,box)'));assert.ok(js.includes('b.onclick=()=>activate(id)'));assert.ok(js.includes('askText({title:'));
 assert.ok(css.includes('.stage-panel[data-stage-active=false]'));assert.ok(css.includes('.ui-dialog::backdrop'));
});

test('desktop game uses the same local tab switching and one visible panel',()=>{
 const css=readFileSync('public/v05.css','utf8');
 const desktop=css.slice(css.indexOf('@media(min-width:740px)'));
 assert.ok(desktop.includes('.game-layout .stage-bar{grid-column:2;grid-row:1'));
 assert.ok(desktop.includes('.game-layout .session-stack,.game-layout>.results-panel{grid-column:2;grid-row:2'));
 assert.ok(css.includes('.stage-panel[data-stage-active=false]{display:none!important}'));
 const js=readFileSync('public/v04-app.js','utf8');
 assert.ok(js.includes('b.onclick=()=>activate(id)'));
});

test('V0.9 session contains voting and listening in one local tab',()=>{
 const js=readFileSync('public/v04-app.js','utf8'),css=readFileSync('public/v05.css','utf8');
 const mount=js.slice(js.indexOf('function mountStages'),js.indexOf('async function render'));
 assert.ok(mount.includes('const sessionPanels=[box,vote].filter(Boolean)'));
 assert.ok(mount.includes("['session','Session','group',sessionPanels]"));
 assert.ok(!mount.includes("['vote','Vote'"));
 assert.ok(mount.includes('for(const panel of sessionPanels)wrap.append(panel)'));
 assert.ok(mount.includes("stack.hidden=stage!=='session'"));
 assert.ok(!mount.includes('await '));assert.ok(!mount.includes('readScreen('));
 assert.ok(css.includes('.session-stack[hidden],.stage-panel[data-stage-active=false]{display:none!important}'));
 assert.ok(js.includes("await game('vote',s.id,{ranking:rank,versions:"));
 assert.ok(js.includes('rememberRank();await render(screen)'));
});

test('catalogue matching accepts featured artist spelling without changing song versions',async()=>{
 const {matchScore,bestTrack,searchTerms,searchCatalogue}=await import('../lib/music-match.js');
 const title='Playground Love (with Gordon Tracks)',artist='Air, Gordon Tracks';
 const hit={kind:'song',trackId:715749030,trackName:'Playground Love (feat. Gordon Tracks)',artistName:'Air'};
 assert.ok(matchScore(title,artist,hit.trackName,hit.artistName)>=0);
 assert.ok(matchScore(title,artist,'Playground Love','Air')>=0);
 assert.equal(matchScore(title,artist,'Playground Love (Live)','Air'),-1);
 assert.equal(matchScore(title,artist,'Playground Love (feat. Other Artist)','Air'),-1);
 assert.equal(matchScore(title,artist,'Playground Love','Chair'),-1);
 assert.equal(bestTrack([{...hit,trackName:'Playground Love (Remix)'},hit],title,artist),hit);
 assert.equal(searchTerms(title,artist)[0],'Playground Love Air');
 let calls=0;assert.equal(await searchCatalogue(title,artist,async()=>({results:++calls===1?[]:[hit]})),hit);assert.equal(calls,2);
});

test('profile avatar accepts bounded JPEG only, never remote URLs or SVG',async t=>{
 let sent;mock(t,async(u,o)=>{sent=JSON.parse(o.body);return json(null)});
 const p={id,name:'Tester',platform:'spotify',avatar:'data:image/jpeg;base64,/9j/AA=='};
 const callProfile=avatar=>call(session,{op:'db',path:'artisong_profiles?id=eq.'+id,method:'PATCH',data:{...p,avatar}},{cookie});
 assert.equal((await callProfile(p.avatar)).statusCode,200);assert.equal(sent.avatar,p.avatar);
 assert.equal((await callProfile(null)).statusCode,200);
 for(const bad of ['https://example.com/a.jpg','data:image/svg+xml;base64,aaaa','data:image/jpeg;base64,/9j/'+'A'.repeat(12000)])assert.equal((await callProfile(bad)).statusCode,400);
});
test('historical recovery is owner-only, reserves quota and stores verified links without editing votes',async t=>{
 const {handler:recover}=await import('../api/v092-recover.js');let owner=id,reserved=false,stored=false;
 mock(t,async(u,o)=>{const s=String(u);
 if(s.endsWith('/auth/v1/user'))return json({id});
 if(s.includes('/artisong_tracks?'))return json([{id,user_id:owner,title:'Playground Love (with Gordon Tracks)',artist:'Air, Gordon Tracks',revision:1,links:{}}]);
 if(s.endsWith('/rpc/artisong_reserve_recovery')){assert.deepEqual(JSON.parse(o.body),{tid:id,rev:1,proof});reserved=true;return json(true)}
 if(s.startsWith('https://itunes.apple.com/')){assert.ok(reserved);return json({results:[{kind:'song',trackId:123,trackName:'Playground Love (feat. Gordon Tracks)',artistName:'Air',trackViewUrl:'https://music.apple.com/fr/album/playground-love/123?i=123'}]})}
 if(s.startsWith('https://api.musiclink.one/'))return json({success:true,data:[{type:'track',title:'Playground Love (with Gordon Tracks)',artist:'Air, Gordon Tracks',platforms:{spotify:'https://open.spotify.com/track/123',deezer:'https://untrusted.example/track/123'}}]});
 if(s.endsWith('/rpc/artisong_finish_recovery')){const b=JSON.parse(o.body);assert.equal(b.rev,1);assert.equal(b.proof,proof);assert.ok(b.p_links.spotify);assert.ok(!b.p_links.deezer);stored=true;return json(b.p_links)}
 throw Error('Unexpected request')});
 const ok=await call(recover,{id},{cookie});assert.equal(ok.statusCode,200);assert.ok(stored);assert.ok(ok.payload.links.spotify);
 owner='00000000-0000-4000-8000-000000000099';assert.equal((await call(recover,{id},{cookie})).statusCode,403);
 assert.equal((await call(recover,{id})).statusCode,401);
});
