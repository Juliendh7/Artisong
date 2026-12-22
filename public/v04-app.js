import {roomEvents} from './room-events.js?v=190';
import {pollDelay,savedRoom} from './continuity.js?v=190';
import {icon,askText} from './ui-kit.js?v=190';
import {sameRank,mergeRank,loadDraft,saveDraft,clearDraft} from './rank-draft.js?v=190';
import {createV1UI} from './v1-game-ui.js?v=190';
import {designIcon,latestFinished,rankTracks,summariseResult} from './v1-home.js?v=190';
import {recycle,picture} from './images.js?v=190';
import {loadHome,saveHome,clearHome,hydrate} from './home-cache.js?v=190';
const app=document.querySelector('#app'), error=document.querySelector('#error');
const storage='artisong-v04-auth';
let auth=null,profile=null,active=null,rank=[],busy=false,view='sessions',snapshot='',followLatest=true,screen=null,dragging=false,rankKey=null,draftDirty=false,draftPersisted=true,stageKey=null,stage='session';
let invite=new URL(location.href).searchParams.get('join');
let v1Invite=new URL(location.href).searchParams.get('room');
const roomIdPattern=/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
if(v1Invite&&!roomIdPattern.test(v1Invite))v1Invite=null;
if(invite&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invite))invite=null;
const platforms={spotify:'Spotify',apple_music:'Apple Music',deezer:'Deezer',youtube_music:'YouTube Music'};
const node=(tag,text,parent)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(parent)parent.append(e);return e};
async function apiCall(path,payload,timeout=20000){const r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(timeout)});const d=await r.json().catch(()=>null);if(!r.ok)throw Object.assign(Error(d?.error||('Erreur '+r.status)),{status:r.status,retryAfter:Number(r.headers.get('Retry-After'))||0});return d}
let refreshing,booting=null;
async function ensureSession(){if(!auth?.user&&booting)await booting;if(!auth?.user)throw Error('Connexion requise');if(auth.expires>Date.now()/1000+180)return;if(!refreshing)refreshing=apiCall('/api/session',{op:'bootstrap'}).then(a=>{if(!a.user||a.user.id!==auth.user.id)throw Error('Connexion expirée');auth=a}).finally(()=>refreshing=null);await refreshing}
async function db(path,method='GET',data){await ensureSession();return (await apiCall('/api/session',{op:'db',path,method,data})).data}
const rows=(table,query='')=>db('artisong_'+table+'?select=*'+query);
const game=(action,sid,payload={})=>db('rpc/artisong_game','POST',{action,sid,payload});
async function readScreen(target=active,follow=followLatest){await ensureSession();return (await apiCall('/api/session',{op:'snapshot',userId:profile.id,active:target,followLatest:follow})).data}
function signature(s){const sorted=a=>a.slice().sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y)));return JSON.stringify([s.current,...[s.sessions,s.own,s.members,s.tracks,s.votes,s.people].map(sorted)])}
function avatar(p,name,photo){const a=node('span',name.slice(0,1).toUpperCase(),p);a.className='avatar';paintAvatar(a,name,photo);return a}
function paintAvatar(a,name,photo){a.textContent=(name||'?').slice(0,1).toUpperCase();if(typeof photo==='string'&&photo.length<=12000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(photo)){const {img,ready,show}=picture(photo);if(ready)a.textContent='';else{img.onerror=()=>img.remove();img.onload=()=>{if(a.firstChild?.nodeType===3)a.firstChild.remove()}}a.append(show())}}
async function compressPhoto(file){if(!file||!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type)||file.size>15000000)throw Error('Choisis une image JPEG, PNG, WebP ou HEIC de moins de 15 Mo.');const u=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Impossible de lire la photo'));reader.readAsDataURL(file)});const image=new Image();image.src=u;await image.decode();if(!image.width||!image.height)throw Error('Image invalide');const canvas=document.createElement('canvas'),side=Math.min(image.width,image.height);canvas.width=canvas.height=112;const ctx=canvas.getContext('2d');ctx.fillStyle='#252529';ctx.fillRect(0,0,112,112);ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,112,112);for(const q of [.8,.65,.5,.35,.2]){const data=canvas.toDataURL('image/jpeg',q);if(data.length<=12000)return data}throw Error('Photo trop volumineuse')}
function trackCredit(parent,t,people,names){const author=node('span',null,parent);author.className='track-author';const name=names[t.user_id]||'Participant';avatar(author,name,people.find(p=>p.id===t.user_id)?.avatar);node('small','Proposé par '+name+(t.user_id===profile.id?' (toi)':''),author)}
function artwork(parent,t){const cover=node('div','♫',parent);cover.className='cover';if(t)loadCover(cover,t);return cover}
// One action at a time, but navigation (free) never waits for a slow answer: it takes over and the old action stays silent.
function run(f,free=false){return async(e)=>{
 e?.preventDefault();if(busy&&!free)return;
 const mine=busy={},pressed=e?.submitter||(e?.currentTarget?.tagName==='BUTTON'?e.currentTarget:null);
 error.textContent='';pressed?.setAttribute('aria-busy','true');
 try{await f()}catch(e){if(busy===mine)error.textContent=e.message||String(e)}
 finally{if(busy===mine)busy=false;pressed?.removeAttribute('aria-busy')}
}}
function button(p,t,f,secondary=false,free=false){const b=node('button',t,p);b.type='button';if(secondary)b.className='secondary';b.onclick=run(f,free);return b}
function input(p,label,max,value=''){const l=node('label',label,p),i=node('input',null,l);i.required=true;i.maxLength=max;i.value=value;return i}
function select(p,val){const l=node('label','Plateforme préférée',p),s=node('select',null,l);for(const [k,v] of Object.entries(platforms)){const o=node('option',v,s);o.value=k;}s.value=val||'spotify';return s}
function form(p,label,fn){const b=node('button',label,p);b.type='submit';p.onsubmit=run(fn)}
function brand(parent){
 const wrap=node('span',null,parent);wrap.className='brand-lockup';
 const tile=node('span',null,wrap);tile.className='brand-tile';tile.append(designIcon('brand'));
 node('span','artisong',wrap);return wrap;
}
let lastShell='';
function shell(){
 recycle(document.querySelector('main'),true);
 app.replaceChildren();app.className=active?'app-layout game-layout':'app-layout home-layout';const screenKey=view+':'+active;if(!v1.active&&screenKey!==lastShell)app.classList.add('screen-enter');lastShell=v1.active?'':screenKey;document.body.classList.toggle('has-profile',!!profile);document.body.classList.toggle('in-game',!!active);
 const header=document.querySelector('header');header.replaceChildren();document.body.classList.toggle('v1-flow',v1.active);
 const go=async v=>{v1.stop();view=v;active=null;rank=[];await render()};
 if(profile&&v1.active){
  const home=button(header,null,()=>go('sessions'),true,true);home.classList.add('header-home');home.setAttribute('aria-label','Revenir à l’accueil');brand(home);
 }else brand(header);
 if(!profile)return;
 const face=button(header,null,()=>go('profile'),true,true);face.className='header-profile';face.setAttribute('aria-label','Ouvrir mon profil');avatar(face,profile.name,profile.avatar);
 const nav=node('nav',null,app);nav.setAttribute('aria-label','Navigation principale');
 const logo=node('div',null,nav);logo.className='sidebar-brand';brand(logo);node('small','Le jeu musical',logo);
 for(const [v,t,glyph] of [['sessions','Accueil','home'],['history','Historique','history'],['profile','Profil','profile']]){
  const b=button(nav,t,()=>go(v),true,true);b.prepend(designIcon(glyph));if(view===v&&!active)b.setAttribute('aria-current','page');
 }
 const profileLink=button(nav,profile.name,()=>go('profile'),true,true);profileLink.classList.add('sidebar-profile');profileLink.prepend(avatar(profileLink,profile.name,profile.avatar));
}
function profileForm(){if(profile)shell();else shell();const section=node('section',null,app);section.className='profile-panel';const f=node('form',null,section);node('h2',profile?'Ton profil':'Bienvenue !',f);let photo=profile?.avatar||null;const preview=avatar(f,profile?.name||'?',photo);preview.classList.add('profile-avatar');const photoActions=node('div',null,f);photoActions.className='profile-photo-actions';const picker=node('input',null,photoActions);picker.type='file';picker.accept='image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif';picker.hidden=true;const choose=node('button','Choisir une photo',photoActions);choose.type='button';choose.className='secondary';choose.onclick=()=>picker.click();const remove=node('button','Retirer la photo',photoActions);remove.type='button';remove.className='secondary';remove.disabled=!photo;remove.onclick=()=>{photo=null;paintAvatar(preview,profile?.name||'?',null);remove.disabled=true};picker.onchange=async()=>{if(!picker.files?.length)return;try{choose.disabled=true;remove.disabled=true;f.querySelector('button[type=submit]').disabled=true;photo=await compressPhoto(picker.files[0]);paintAvatar(preview,profile?.name||'?',photo);remove.disabled=false}catch(e){error.textContent=e.message||'Format non lisible sur cet appareil'}finally{choose.disabled=false;remove.disabled=!photo;f.querySelector('button[type=submit]').disabled=false;picker.value=''}};node('small','Photo carrée recadrée au centre, visible par les participants de tes sessions.',f);const name=input(f,'Prénom',40,profile?.name),platform=select(f,profile?.platform);node('small','Ton identité reste sur ce navigateur. Si tu effaces ses données, elle ne pourra pas être récupérée.',f);form(f,'Enregistrer',async()=>{if(!name.value.trim())throw Error('Prénom requis');if(!auth?.user)auth=await apiCall('/api/session',{op:'signup'});const id=auth.user.id;const data={id,name:name.value.trim(),platform:platform.value,avatar:photo};await db('artisong_profiles'+(profile?'?id=eq.'+id:''),profile?'PATCH':'POST',data);profile=rawProfile=data;homes.clear();clearHome();view='sessions';if(v1Invite){const target=v1Invite;v1Invite=null;await v1.join(target);return}if(invite)await join(invite);await render()})}
const roomOf=s=>s.room_id||s.id;
const roundsOf=(sessions,id)=>sessions.filter(s=>roomOf(s)===id).sort((a,b)=>a.round_number-b.round_number);
const phaseName=s=>s.interrupted?'Interrompue':s.live_voting&&s.phase==='submission'?'Propositions & votes':({submission:'Propositions',voting:'Votes en cours',closed:'Résultats'})[s.phase];
async function join(id){const all=await rows('sessions');const existing=all.find(s=>s.id===id);const rounds=roundsOf(all,existing?roomOf(existing):id);const latest=rounds.at(-1);let target=null;if(latest){const m=await rows('members','&session_id=eq.'+latest.id+'&user_id=eq.'+profile.id);if(m.some(x=>!x.left_at))target=latest.id}if(!target)target=(await game('join',id)).id;active=target;followLatest=true;view='sessions';rank=[];invite=null;history.replaceState(null,'',location.pathname)}
function link(track){const q=encodeURIComponent(track.title+' '+track.artist);return {spotify:'https://open.spotify.com/search/'+q,apple_music:'https://music.apple.com/fr/search?term='+q,deezer:'https://www.deezer.com/search/'+q,youtube_music:'https://music.youtube.com/search?q='+q}[profile.platform]}
const covers=new Map();async function loadCover(box,t){const id=t.id+':'+(t.revision||1);try{if(!covers.has(id))covers.set(id,ensureSession().then(()=>apiCall('/api/v05-cover',{id:t.id},18000)).then(d=>d.cover||null).catch(()=>null));const u=await covers.get(id);if(u&&box.isConnected){const img=node('img',null,box);img.alt='';img.loading='lazy';img.decoding='async';img.src=u;img.referrerPolicy='no-referrer';img.onload=()=>{if(box.firstChild?.nodeType===3)box.firstChild.remove()};img.onerror=()=>img.remove()}}catch{}} 
const musicShapes={spotify:'<circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M5 9Q12 6 19 10M6.5 12.5Q12.5 10 17.5 13.5M8 16Q12 14 16 16.5" stroke="var(--music-icon-cut)" stroke-width="1.8" stroke-linecap="round" fill="none"/>',deezer:'<path d="M12 21C9 18 2 14 2 8C2 4 7 2 10 5L12 7L14 5C17 2 22 4 22 8C22 14 15 18 12 21Z" fill="currentColor"/><path d="M5 9V12M8 7V14M11 9V16M14 7V15M17 8V13M20 9V11" stroke="var(--music-icon-cut)" stroke-width="1.5" stroke-linecap="round"/>',apple_music:'<rect x="1" y="1" width="22" height="22" rx="6" fill="currentColor"/><path d="M10 17V7L18 5V15M10 9L18 7" stroke="var(--music-icon-cut)" stroke-width="2" fill="none"/><ellipse cx="7.5" cy="17" rx="3.5" ry="2.5" fill="var(--music-icon-cut)"/><ellipse cx="15.5" cy="15" rx="3.5" ry="2.5" fill="var(--music-icon-cut)"/>',youtube:'<rect x="1" y="4" width="22" height="16" rx="5" fill="#FF0000"/><path d="M10 8L16 12L10 16Z" fill="white"/>',youtube_music:'<circle cx="12" cy="12" r="11" fill="currentColor"/><circle cx="12" cy="12" r="6.5" fill="none" stroke="var(--music-icon-cut)" stroke-width="1.4"/><path d="M10 8.5L16 12L10 15.5Z" fill="var(--music-icon-cut)"/>',web:'<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 12H21" stroke="currentColor" stroke-width="1.5"/>'};
function recoveryButton(p,t){if(t.user_id!==profile.id||['spotify','apple_music','deezer','youtube_music'].every(k=>t.links?.[k]))return;const b=button(p,'Compléter les liens',async()=>{await ensureSession();const result=await apiCall('/api/v092-recover',{id:t.id},45000);t.links=result.links;await render();error.textContent='Liens musicaux actualisés.'},true);b.classList.add('recover-links')}
function listen(p,t){let direct=null;try{const u=new URL(t.links?.[profile.platform]);const hosts={spotify:['open.spotify.com'],apple_music:['music.apple.com'],deezer:['deezer.com','www.deezer.com'],youtube_music:['music.youtube.com']};if(u.protocol==='https:'&&hosts[profile.platform]?.includes(u.hostname)&&!u.username&&!u.password)direct=u}catch{}const q=encodeURIComponent(t.title+' '+t.artist),youtube='https://www.youtube.com/results?search_query='+q;const actions=node('div',null,p);actions.className='music-actions';const a=node('a',null,actions);a.className='listen music-icon-only '+(direct?'brand-'+profile.platform:'fallback-play');a.href=direct?direct.href:youtube;a.target='_blank';a.rel='noopener noreferrer';const label=direct?'Écouter sur '+platforms[profile.platform]:'Rechercher sur YouTube';a.setAttribute('aria-label',label);a.title=label;const i=node('span',null,a);i.className='music-icon';i.setAttribute('aria-hidden','true');i.innerHTML='<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">'+musicShapes[direct?profile.platform:'youtube']+'</svg>';const alt=node('a','↗',actions);alt.className='listen music-secondary';alt.href=direct?youtube:link(t);alt.target='_blank';alt.rel='noopener noreferrer';alt.title=direct?'Recherche YouTube':'Recherche '+platforms[profile.platform];alt.setAttribute('aria-label',alt.title)}
function mountStages(s,box){
 const vote=app.querySelector('.vote-panel')||app.querySelector('.track-panel'),results=app.querySelector('.results-panel');
 if(stageKey!==s.id+':'+s.phase){stageKey=s.id+':'+s.phase;stage=s.phase==='closed'&&results?'results':'session'}
 const sessionPanels=[box,vote].filter(Boolean);const tabs=[['session','Session','group',sessionPanels],['results','Résultats','trophy',results?[results]:[]]].filter(x=>x[3].length);
 if(!tabs.some(x=>x[0]===stage))stage='session';
 if(s.phase==='closed'&&results){const controls=box.querySelector('.room-controls');if(controls)results.append(controls)}
 const bar=node('div',null);bar.className='stage-bar';bar.setAttribute('aria-label','Étapes de la partie');
 
 const actions=node('div',null,bar);actions.className='stage-tabs';
 const buttons=[];
 function activate(next){stage=next;for(const [id,,,panels] of tabs)for(const panel of panels)panel.dataset.stageActive=String(id===stage);const stack=app.querySelector('.session-stack');if(stack)stack.hidden=stage!=='session';for(const [id,b] of buttons)b.setAttribute('aria-pressed',String(id===stage))}
 for(const [id,label,glyph,panels] of tabs){for(const panel of panels)panel.classList.add('stage-panel');const b=node('button',null,actions);b.type='button';b.append(document.createTextNode(label));b.onclick=()=>activate(id);buttons.push([id,b])}
 app.insertBefore(bar,box);const wrap=node('div',null);wrap.className='session-stack';app.insertBefore(wrap,box);for(const panel of sessionPanels)wrap.append(panel);activate(stage);
}
let paints=0;
async function render(data=null){const mark=++paints;if(!profile){profileForm();return}if(view==='profile'){profileForm();return}if(!active){showHome(mark);return}const loaded=data||await readScreen();if(mark!==paints||v1.active)return;screen=loaded;snapshot=signature(screen);const sessions=screen.sessions,myMemberships=screen.own;if(active){let s=sessions.find(x=>x.id===active);if(!s){active=null;return render()}const roomId=roomOf(s);const rounds=roundsOf(sessions,roomId),latest=rounds.at(-1),root=rounds.find(r=>r.id===roomId);const roomEnded=!!(root?.ended_at||latest.ended_at);const currentMember=myMemberships.find(m=>m.session_id===latest.id);if(followLatest&&latest.id!==active&&currentMember&&!currentMember.left_at){active=latest.id;s=latest;rank=[]}const isLatest=s.id===latest.id;const canPlay=isLatest&&!roomEnded&&myMemberships.some(m=>m.session_id===s.id&&!m.left_at);const {members,tracks,votes,people}=screen;if(screen.current!==s.id){active=screen.current;return render(screen)}const names=Object.fromEntries(people.map(p=>[p.id,p.name]));const activeMembers=members.filter(m=>!m.left_at);const mine=tracks.find(t=>t.user_id===profile.id);const live=!!s.live_voting&&s.phase==='submission';const ballotValid=id=>{const eligible=tracks.filter(t=>t.user_id!==id),ballot=votes.filter(v=>v.voter_id===id);return eligible.length>0&&ballot.length===eligible.length&&eligible.every(t=>ballot.some(v=>v.track_id===t.id&&(!s.live_voting||v.track_revision===t.revision)))};const voted=s.live_voting?ballotValid(profile.id):votes.some(v=>v.voter_id===profile.id);const host=s.host_id===profile.id;const liveHost=host&&canPlay;const others=tracks.filter(t=>t.user_id!==profile.id);const eligibleIds=others.map(t=>t.id),publishedRank=votes.filter(v=>v.voter_id===profile.id).sort((a,b)=>a.rank-b.rank).map(v=>v.track_id);
const key=profile.id+':'+s.id;
if(rankKey!==key||!rank.length){rankKey=key;const draft=canPlay&&s.phase!=='closed'?loadDraft(localStorage,key):null;draftDirty=!!draft;draftPersisted=true;rank=mergeRank(draft||publishedRank,eligibleIds)}
else rank=mergeRank(draftDirty?rank:publishedRank,eligibleIds);
if(s.phase==='closed'||!canPlay){clearDraft(localStorage,key);draftDirty=false;rank=mergeRank(publishedRank,eligibleIds)}
if(draftDirty&&voted&&sameRank(rank,publishedRank)){clearDraft(localStorage,key);draftDirty=false}
function rememberRank(){draftDirty=true;draftPersisted=saveDraft(localStorage,key,rank);}
shell();const attribution=node('small','Liens musicaux fournis par ',app);attribution.className='attribution';const provider=node('a','MusicLink',attribution);provider.href='https://musiclink.one/';provider.target='_blank';provider.rel='noopener noreferrer';const box=node('section',null,app);box.classList.add('session-panel');const toolbar=node('div',null,box);toolbar.className='session-toolbar';const back=button(toolbar,'‹ Sessions',async()=>{active=null;await render()},true);back.classList.add('quiet-action');const refresh=button(toolbar,'↻',render,true);refresh.classList.add('icon-action');refresh.setAttribute('aria-label','Actualiser la session');refresh.title='Actualiser la session';const heading=node('div',null,box);heading.className='session-heading';const badge=node('span',roomEnded?'SESSION TERMINÉE':s.interrupted?'PARTIE INTERROMPUE':phaseName(s).toUpperCase(),heading);badge.className='session-phase';const sessionArtwork=icon('music');sessionArtwork.classList.add('session-artwork');heading.append(sessionArtwork);node('h2',s.title,heading);node('p','Partie '+s.round_number+' · '+activeMembers.length+' participant(s) · '+tracks.length+' morceau(x)',heading);const switcher=node('div',null,box);switcher.className='round-switcher';for(const r of rounds){const b=button(switcher,'Partie '+r.round_number+' · '+phaseName(r),async()=>{active=r.id;followLatest=r.id===latest.id;rank=[];await render()},r.id!==s.id);b.disabled=r.id===s.id}if(!isLatest){button(box,'Revenir à la dernière partie',async()=>{active=latest.id;followLatest=true;rank=[];await render()},true)}if(canPlay&&s.phase==='submission'){const progress=node('div',null,box);progress.className='submission-progress';node('span',activeMembers.filter(m=>tracks.some(t=>t.user_id===m.user_id)).length+' / '+activeMembers.length+' morceaux proposés',progress);const meter=node('progress',null,progress);meter.max=activeMembers.length||1;meter.value=activeMembers.filter(m=>tracks.some(t=>t.user_id===m.user_id)).length;const participantHeading=node('h3','Les participants ('+activeMembers.length+')',box);participantHeading.prepend(icon('group'));const peopleRow=node('div',null,box);peopleRow.className='participant-list';for(const m of activeMembers){const chip=node('div',null,peopleRow);chip.className='participant-row';const name=names[m.user_id]||'Participant';avatar(chip,name,people.find(p=>p.id===m.user_id)?.avatar);const copy=node('div',null,chip);copy.className='participant-copy';node('strong',name+(m.user_id===s.host_id?' · Hôte':''),copy);const done=tracks.some(t=>t.user_id===m.user_id);const status=node('small',done?(ballotValid(m.user_id)?'✓ Morceau et vote validés':'✓ Morceau proposé'):'○ En attente de proposition',copy);status.className=done?'done':'pending';}const inviteButton=button(box,'↗  Inviter des amis',async()=>{const u=new URL(location.href);u.searchParams.set('join',roomId);if(navigator.share){try{await navigator.share({title:'Artisong',text:'Rejoins ma session musicale',url:u.href});return}catch(e){if(e.name==='AbortError')return}}if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(u.href);error.textContent='Lien copié.'}else{window.prompt('Copie ce lien d’invitation',u.href)}},true);inviteButton.classList.add('invite-action');inviteButton.replaceChildren(icon('share'),document.createTextNode('Inviter des amis'));if(!mine||live){const editor=node('details',null,box);editor.className='track-editor';const label=node('summary',mine?'Modifier mon morceau':'Proposer mon morceau',editor);label.className='track-editor-action';const f=node('form',null,editor);if(mine)node('h3','Mon morceau',f);const t=input(f,'Titre',160,mine?.title||''),a=input(f,'Artiste',160,mine?.artist||'');if(mine)node('small','Une correction de ton morceau invite les autres à reconfirmer leur vote.',f);form(f,mine?'Enregistrer les modifications':'Proposer mon morceau',async()=>{const title=t.value.trim(),artist=a.value.trim();if(!title||!artist)throw Error('Titre et artiste requis');if(mine&&title===mine.title&&artist===mine.artist)return;let links={};error.textContent='Recherche du morceau…';try{await ensureSession();links=(await apiCall('/api/v04-music',{sid:s.id,title,artist},45000)).links||{}}catch{}await game(mine?'edit_track':'submit',s.id,{title,artist,links,...(mine?{revision:mine.revision}:{})});await render();error.textContent=Object.keys(links).length?(mine?'Morceau modifié.':'Morceau ajouté.'):'Morceau enregistré avec recherche de secours.'})}if(box.querySelector('.track-editor'))box.insertBefore(box.querySelector('.track-editor'),inviteButton);if(live)node('small','Les votes sont ouverts : chacun peut voter dès qu’un morceau d’un autre participant est disponible.',box);if(liveHost&&!live){const b=button(box,'Ouvrir les votes',async()=>{await game('open',s.id);await render()});b.classList.add('phase-action');b.disabled=tracks.length<2||activeMembers.some(m=>!tracks.some(t=>t.user_id===m.user_id));if(b.disabled)node('small','Les votes pourront commencer lorsque tous les participants auront proposé leur morceau (2 minimum).',box)}}
if(canPlay){const controls=node('div',null,box);controls.className='room-controls';if(liveHost&&s.phase==='closed'){const next=button(controls,'＋ Lancer une nouvelle partie',async()=>{const r=await game('next_round',roomId,{live_voting:true});active=r.id;followLatest=true;rank=[];await render()});next.classList.add('phase-action')}if(liveHost){const end=button(controls,'Terminer la session',async()=>{if(!confirm('Terminer définitivement cette session ? Les anciennes parties seront conservées. Une partie en cours sera interrompue.'))return;await game('end_session',roomId);view='history';followLatest=false;await render()},true);end.classList.add('end-session')}else{const leave=button(controls,'Quitter la session',async()=>{if(!confirm('Quitter la session ? Tes morceaux et votes seront conservés.'))return;await game('leave',roomId);active=null;rank=[];view='sessions';await render()},true);leave.classList.add('end-session')}}if(!roomEnded&&!canPlay&&isLatest&&s.phase==='submission'){button(box,'Rejoindre cette partie',async()=>{await join(roomId);await render()})}const votingNow=canPlay&&(live||s.phase==='voting'&&!voted&&mine)&&others.length>0;if(!votingNow){const trackBox=node('section',null,app);trackBox.className='track-panel';node('h2','Morceaux',trackBox);if(!tracks.length)node('p','Les propositions apparaîtront ici.',trackBox);for(const t of tracks){const a=node('article',null,trackBox);a.className='track-card';artwork(a,t);const copy=node('div',null,a);copy.className='track-copy';node('strong',t.title,copy);node('small',t.artist,copy);trackCredit(copy,t,people,names);listen(a,t);recoveryButton(a,t)}}if(votingNow){if(mine){const own=node('div',null,box);own.className='track-card';artwork(own,mine);const copy=node('div',null,own);copy.className='track-copy';node('strong',mine.title,copy);node('small','Ton morceau · '+mine.artist,copy);listen(own,mine);recoveryButton(own,mine)}const b=node('section',null,app);b.className='vote-panel';const voteTitle=node('h2','Ton classement',b);const progress=node('p','Votes ouverts · '+activeMembers.filter(m=>s.live_voting?ballotValid(m.user_id):votes.some(v=>v.voter_id===m.user_id)).length+' / '+activeMembers.length+' votes publiés',b);progress.className='vote-progress';const meter=node('progress',null,b);meter.className='vote-meter';meter.max=activeMembers.length||1;meter.value=activeMembers.filter(m=>s.live_voting?ballotValid(m.user_id):votes.some(v=>v.voter_id===m.user_id)).length;node('p','Glisse les morceaux ou utilise les flèches. Ton morceau est exclu.',b);if(live){const saved=votes.some(v=>v.voter_id===profile.id);node('small',draftDirty?(draftPersisted?'Brouillon privé sauvegardé sur cet appareil. Valide pour publier.':'Brouillon privé en mémoire. Le stockage local est indisponible.'):voted?'Vote publié. Modifie ton classement pour le mettre à jour.':saved?'Des morceaux ont changé : reconfirme ton classement.':'Prépare ton classement en privé, puis valide pour le publier.',b)}rank.forEach((id,i)=>{const t=tracks.find(x=>x.id===id),r=node('div',null,b);r.className='vote-card';r.draggable=true;r.addEventListener('dragend',()=>{dragging=false});r.addEventListener('dragstart',e=>{dragging=true;e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move'});r.addEventListener('dragover',e=>e.preventDefault());r.addEventListener('drop',e=>{e.preventDefault();dragging=false;const from=rank.indexOf(e.dataTransfer.getData('text/plain'));if(from>=0&&from!==i)run(async()=>{rank.splice(i,0,...rank.splice(from,1));rememberRank();await render(screen)})()});const l=node('span',String(i+1),r);l.className='rank-grip';artwork(r,t);const copy=node('div',null,r);copy.className='track-copy';node('strong',t.title,copy);node('small',t.artist,copy);trackCredit(copy,t,people,names);listen(r,t);const reorder=node('div',null,r);reorder.className='rank-buttons';for(const [d,txt] of [[-1,'↑'],[1,'↓']]){const x=button(reorder,txt,async()=>{[rank[i],rank[i+d]]=[rank[i+d],rank[i]];rememberRank();await render(screen)},true);x.disabled=i+d<0||i+d>=rank.length;x.setAttribute('aria-label',d<0?'Monter '+t.title:'Descendre '+t.title)}});const publish=button(b,voted?'✓ Mettre à jour mon classement':'✓ Valider mon classement',async()=>{if(!live&&!confirm('Valider ce classement ?'))return;await game('vote',s.id,{ranking:rank,versions:Object.fromEntries(others.map(t=>[t.id,t.revision]))});clearDraft(localStorage,key);draftDirty=false;await render();error.textContent='Classement publié.'});publish.disabled=voted&&sameRank(rank,publishedRank);if(publish.disabled)publish.textContent='✓ Classement publié';}if(s.phase!=='submission'||live){const b=node('section',null,app);b.className='results-panel';const resultTitle=node('h2',s.interrupted?'Classement partiel · Partie interrompue':s.phase==='closed'?'Classement final':'Classement général',b);if(s.phase==='closed'&&!s.interrupted){resultTitle.textContent='Le podium';node('p','Résultats de la partie '+s.round_number,b)}if(live)node('small','Seuls les classements validés et à jour sont comptabilisés.',b);const scores=rankTracks(tracks,votes,s.live_voting);if(s.phase==='closed'&&!s.interrupted&&scores.length){const podium=node('div',null,b);podium.className='podium';scores.slice(0,3).forEach((x,i)=>{const item=node('div',null,podium);item.className='podium-item podium-'+(i+1);const medalRank=1+scores.findIndex(y=>y.score===x.score);item.dataset.rank=String(medalRank);node('b',String(medalRank),item);artwork(item,x.t);node('strong',x.t.title,item);node('small',x.t.artist,item);const points=node('span',x.score+' pts',item);points.className='points'});node('h3','Classement général',b)}let prev=null,pos=0;scores.forEach((x,i)=>{if(x.score!==prev)pos=i+1;prev=x.score;const row=node('div',null,b);row.className='result-row';node('b',String(pos),row);artwork(row,x.t);const copy=node('div',null,row);copy.className='track-copy';node('strong',x.t.title,copy);node('small',x.t.artist,copy);trackCredit(copy,x.t,people,names);const points=node('span',x.score+' pts',row);points.className='points';recoveryButton(row,x.t)});const details=node('details',null,b);details.className='vote-details';node('summary','Détail des votes publiés',details);for(const m of members){const v=votes.filter(x=>x.voter_id===m.user_id).sort((a,b)=>a.rank-b.rank);node('p',(names[m.user_id]||'Participant')+' : '+(v.map(x=>tracks.find(t=>t.id===x.track_id)?.title).join(' → ')||'En attente')+(s.live_voting&&v.length&&!ballotValid(m.user_id)?' · À reconfirmer':''),details)}if(liveHost&&(live||s.phase==='voting')){const c=button(b,'Terminer la partie',async()=>{await game('close',s.id);await render()});c.disabled=live?(tracks.length<2||activeMembers.some(m=>!tracks.some(t=>t.user_id===m.user_id)||!ballotValid(m.user_id))):activeMembers.some(m=>!votes.some(v=>v.voter_id===m.user_id));if(live&&c.disabled)node('small','Tous les participants actifs doivent proposer un morceau et confirmer leur classement.',b)}}mountStages(s,box);return}
}
// Home and history: show what we know at once, then replace it only if something changed.
const homes=new Map(),avatars=new Map();
const onHome=mark=>mark===paints&&!active&&!v1.active;
function keepHome(kind,raw){
 homes.set(kind,raw);
 if(kind==='home')saveHome(rawProfile||profile,raw,avatars);
}
function showHome(mark){
 const kind=view==='history'?'history':'home',known=homes.get(kind);
 paintHome(known?hydrate(known,avatars):null);
 loadScreen(kind,mark,known);
}
async function loadScreen(kind,mark,known){
 try{
  await ensureSession();
  const raw=await gameCall('home',null,{view:kind});
  keepHome(kind,raw);
  if(onHome(mark)&&JSON.stringify(raw)!==JSON.stringify(known))paintHome(hydrate(raw,avatars));
 }catch(e){
  if(!onHome(mark))return;
  error.textContent=e.message;
  const wait=app.querySelector('.loading-rooms');
  if(wait){wait.replaceChildren();wait.className='';button(wait,'Réessayer',render,true)}
 }
}
const previews=new Map();
function preview(id){
 const kept=previews.get(id);if(kept&&Date.now()-kept.at<30000)return kept.work;
 const work=readScreen(id,false);previews.set(id,{at:Date.now(),work});work.catch(()=>previews.delete(id));return work;
}
function placeholders(p,count){
 const box=node('div',null,p);box.className='loading-rooms';box.setAttribute('role','status');box.setAttribute('aria-label','Chargement');
 for(let i=0;i<count;i++)node('div',null,box).className='glass-card loading-card';
}
// data is null while the first answer is on its way: actions already work, lists show placeholders.
function paintHome(data){
 shell();
 const sessions=data?.sessions||[],myMemberships=data?.own||[],vData=data?.v1||{rooms:[],genres:[]};
 if(data&&!data.v1)error.textContent='Les salons V1 sont momentanément indisponibles.';
 const historyView=view==='history',b=node('section',null,app);b.className='home-panel';
 const open=async(s,follow)=>{active=s.id;followLatest=follow;rank=[];await render()};
 if(historyView)node('h1','Historique',b);
 else {
  const welcome=node('div',null,b);welcome.className='welcome';
  node('h1','Bonjour '+profile.name+' !',welcome);
  node('p','Prêt pour une nouvelle soirée musicale ?',welcome);
  const actions=node('div',null,b);actions.className='home-actions glass-card';
  node('h2','Une nouvelle partie ?',actions);
  node('p','Invite tes amis et découvre leurs goûts musicaux.',actions);
  const create=button(actions,'Créer un salon',async()=>v1.create());
  create.prepend(designIcon('note'));create.append(designIcon('note'));create.classList.add('create-room');
  const joinButton=button(actions,'Rejoindre un salon',async()=>{
   const raw=await askText({title:'Rejoindre un salon',description:'Saisis le code de ton hôte (par exemple ART7K2Q) ou colle son lien d’invitation.',label:'Code ou lien du salon',max:1000,submit:'Rejoindre',name:'group'});
   if(!raw?.trim())return;
   let id=raw.trim(),legacy=false;if(/^art[a-z0-9]{4}$/i.test(id))id=(await v1Request('find',null,{code:id})).id;
   try{const u=new URL(id);const old=u.searchParams.get('join');id=u.searchParams.get('room')||old||id;legacy=!!old}catch{}
   if(!roomIdPattern.test(id))throw Error('Lien d’invitation invalide');
   if(legacy){await join(id);await render()}else await v1.join(id);
  },true);
  joinButton.prepend(designIcon('join'));node('h2','Tes salons',b);
 }
 if(!data){placeholders(b,historyView?3:2);return}
 const groups=[...new Set(sessions.map(roomOf))].map(id=>roundsOf(sessions,id));
 const roomList=node('div',null,b);roomList.style.display='contents';
 v1.homeRooms(roomList,vData.rooms,historyView);
 if(historyView&&vData.more){
  let offset=vData.rooms.length;
  const seen=new Set(vData.rooms.map(r=>r.id));
  const more=button(b,'Voir les parties précédentes',async()=>{
   const page=await v1Request('list',null,{view:'history',offset});
   const extra=page.rooms.filter(r=>!seen.has(r.id));
   v1.homeRooms(roomList,extra,true);
   extra.forEach(r=>seen.add(r.id));
   offset+=page.rooms.length;
   if(!page.more)more.remove();
  },true);
 }
 const hasV1=vData.rooms.some(r=>historyView?r.rounds.some(q=>q.phase==='results'):!r.ended_at&&!r.away);
 let count=0;
 for(const group of groups){
  const latest=group.at(-1),root=group.find(s=>s.id===roomOf(latest));
  const ended=!!(root?.ended_at||latest.ended_at);
  const member=myMemberships.find(m=>m.session_id===latest.id&&!m.left_at);
  const visible=historyView?group.filter(s=>s.phase==='closed'):!ended&&member?[latest]:[];
  if(!visible.length)continue;
  count++;
  const card=node('article',null,b);card.className='room-card glass-card';node('h3',latest.title,card);
  const caption=node('p',historyView?visible.length+' partie'+(visible.length===1?'':'s'):null,card);
  if(!historyView){
   const meta=node('div',null,card);meta.className='room-meta';
   const faces=node('div',null,meta);faces.className='room-faces';
   const mode=node('span','Classique',meta);mode.className='mode-badge';
   let sidebarFaces=null;
   if(count===1){
    const nav=app.querySelector('nav'),current=node('div');current.className='sidebar-room';
    node('small','Salon en cours',current);
    const resume=button(current,latest.title,()=>open(latest,true),true);
    resume.classList.add('sidebar-resume');resume.title=latest.title;
    sidebarFaces=node('div',null,current);sidebarFaces.className='room-faces';
    nav.insertBefore(current,nav.querySelector('.sidebar-profile'));
   }
   if(count<=3)preview(latest.id).then(d=>{
    if(!card.isConnected||d.current!==latest.id)return;
    const people=d.members.filter(m=>!m.left_at);
    caption.textContent=people.length+' participant'+(people.length===1?'':'s');
    for(const m of people.slice(0,5)){
     const p=d.people.find(x=>x.id===m.user_id),name=p?.name||'Participant';
     avatar(faces,p?.name||'?',p?.avatar).setAttribute('title',name);
     if(sidebarFaces)avatar(sidebarFaces,p?.name||'?',p?.avatar).setAttribute('title',name);
    }
   }).catch(()=>{});
  }
  for(const s of visible.slice().reverse()){
   const control=button(card,historyView?'Partie '+s.round_number+' · '+phaseName(s):'Reprendre',()=>open(s,!historyView),true);control.classList.add('session-card');
  }
 }
 if(!count&&!hasV1){const empty=node('div',null,b);empty.className='empty-state';node('p',historyView?'Tes parties terminées apparaîtront ici.':'Crée un salon ou rejoins tes amis pour commencer.',empty)}
 if(historyView)return;
 const insights=node('div',null,b);insights.className='home-insights';
 const latest=latestFinished(sessions,myMemberships);
 const result=node('article',null,insights);result.className='glass-card insight-card';
 const resultTitle=node('h3','Dernière partie',result);resultTitle.prepend(designIcon('trophy'));
 const resultBody=node('div',null,result);
 const latestV1=vData.rooms.flatMap(r=>r.rounds).filter(x=>x.phase==='results').map(x=>x.closed_at).sort().at(-1);
 const v1First=!!latestV1&&(!latest||latestV1>String(latest.closed_at||latest.created_at||''));
 node('p',latest||latestV1?'Résultats de ta dernière partie.':'Le résultat de ta prochaine partie terminée apparaîtra ici.',resultBody);
 if(v1First){if(!v1.recent(resultBody,data.recent))resultBody.textContent='Retrouve cette partie dans ton historique.'}
 else if(latest){
  const fallback=button(resultBody,'Voir les résultats',()=>open(latest,false),true);
  preview(latest.id).then(d=>{
   if(!result.isConnected)return;
   const best=summariseResult(latest,d);if(!best)return;
   resultBody.replaceChildren();resultBody.className='last-result';
   const cover=artwork(resultBody,best.track);cover.classList.add('last-cover');
   const copy=node('div',null,resultBody);copy.className='track-copy';
   const win=node('strong',latest.title+' — '+best.names.join(', ')+(best.names.length===1?' a gagné':' ex æquo'),copy);win.className='winning-label';win.title=win.textContent;
   const song=node('strong',best.track.title,copy);song.title=best.track.title;node('small',best.track.artist,copy);
   const more=button(resultBody,null,()=>open(latest,false),true);more.classList.add('result-link');more.setAttribute('aria-label','Voir les résultats de '+latest.title);more.append(designIcon('play'));
  }).catch(()=>{fallback.title='Ouvrir les résultats'});
 }
 v1.genres(insights,vData.genres);
}
// Photos already received are listed by reference, so the server does not send them again.
async function gameCall(cmd,room,payload){
 const answer=await apiCall('/api/v1-game',{cmd,room,payload,known:[...avatars.keys()].slice(-200)},cmd==='submit'?42000:20000);
 for(const [ref,photo] of Object.entries(answer.avatars||{}))avatars.set(ref,photo);
 return answer.data;
}
async function v1Request(cmd,room,payload){
 await ensureSession();
 return hydrate(await gameCall(cmd,room,payload),avatars);
}
const v1=createV1UI({node,button,avatar,formatListen:listen,request:v1Request,notice:t=>{error.textContent=t},shell,onHome:render,app,askText,me:()=>profile?.id,canRender:()=>!busy,left:forgetRoom});
// A room just closed or left must not flash on the home screen before the refresh.
function forgetRoom(id){
 const home=homes.get('home'),r=home?.v1?.rooms.find(x=>x.id===id);
 if(r)homes.set('home',{...home,v1:{...home.v1,rooms:home.v1.rooms.map(x=>x===r?{...r,away:true}:x)}});
}
let rawProfile=null;
async function start(){
 error.textContent='';
 const invited=v1Invite||invite,room=invited?null:savedRoom(),stored=!invited&&!room?loadHome():null;
 let legacy;try{legacy=JSON.parse(localStorage.getItem(storage)||'null')?.refresh_token}catch{}
 if(stored&&!profile){
  for(const [ref,photo] of Object.entries(stored.avatars))avatars.set(ref,photo);
  rawProfile=stored.profile;profile=hydrate(rawProfile,avatars);homes.set('home',stored.home);
  paints++;paintHome(hydrate(stored.home,avatars));
 }
 const mark=paints;
 const work=gameCall('boot',null,{legacy,room,home:!invited});
 // Anything tapped on the stored screen waits for this identity check.
 booting=work.then(a=>{auth=a.user?{user:a.user,expires:a.expires}:null});
 booting.catch(()=>{});
 let first;
 try{first=await work}
 catch(e){
  error.textContent=e.message;
  if(e.status===401)clearHome();
  if(e.status!==401&&profile&&stored){button(error,'Réessayer',start,true);return}
  profile=null;app.replaceChildren();button(app,'Réessayer',start);return;
 }finally{booting=null}
 if(auth){try{localStorage.removeItem(storage)}catch{}}
 const before=profile;
 rawProfile=first.profile||null;profile=rawProfile&&hydrate(rawProfile,avatars);
 if(before&&before.id!==profile?.id){v1.stop();homes.clear();clearHome();view='sessions';active=null;await render();return}
 try{
  if(!profile){await render();return}
  if(first.home){
   const known=stored&&homes.get('home');keepHome('home',first.home);
   if(stored){
    // The stored screen is already up. Touch it only if it is still there and out of date.
    if(onHome(mark)&&view==='sessions'&&(JSON.stringify(known)!==JSON.stringify(first.home)||JSON.stringify(before)!==JSON.stringify(profile)))paintHome(hydrate(first.home,avatars));
    return;
   }
  }
  if(!invited&&await v1.resume(room?first.room&&hydrate(first.room,avatars):undefined))return;
  if(v1Invite){try{const target=v1Invite;v1Invite=null;await v1.join(target);return}catch(e){v1.stop();history.replaceState(null,'',location.pathname);await render();error.textContent=e.message;return}}
  if(invite){try{await join(invite)}catch(e){invite=null;history.replaceState(null,'',location.pathname);await render();error.textContent=e.message;return}}
  if(first.home&&!active){paints++;paintHome(hydrate(first.home,avatars));return}
  await render();
 }catch(e){error.textContent=e.message;app.replaceChildren();button(app,'Réessayer',start)}
}
const sync=document.getElementById('sync');
let pollingV1=false,delay=2000,nextPoll=0,blockedUntil=0;
let pending=false,wakes=0,wakeTimer=0,watchRoom=null;
// Read the room as soon as it changes. Signals within one frame or during a read share the next one.
function wakeSoon(){
 pending=true;wakes++;
 if(!wakeTimer)wakeTimer=setTimeout(()=>{wakeTimer=0;if(pending)pollV1()},20);
}
const stream=roomEvents(wakeSoon);
function manageStream(){
 const room=v1.live&&!document.hidden&&navigator.onLine?v1.room:null;
 if(room!==watchRoom){
  watchRoom=room;pending=false;nextPoll=Date.now()+2000;delay=2000;
 }
 stream.update(room);
}
function connection(message=''){
 sync.hidden=!message;
 sync.querySelector('span').textContent=message;
}
async function pollV1(){
 if(!v1.live){connection();return}
 if(busy||pollingV1||Date.now()<blockedUntil||document.hidden||document.activeElement?.matches('input,select,textarea')||app.querySelector('.v1-dragging'))return;
 if(!navigator.onLine){connection('Hors ligne · Reprise automatique au retour du réseau.');return}
 pollingV1=true;pending=false;
 const target=v1.room,heard=wakes;
 try{
  const changed=await v1.refresh();
  if(target!==v1.room)return;
  if(changed===undefined)pending=true;
  delay=stream.live?45000:pollDelay(Math.min(delay,6000),changed);
  connection();
 }catch(e){
  if(target!==v1.room)return;
  delay=pollDelay(Math.min(delay,6000),null,e);
  if(e.status===429)blockedUntil=Date.now()+delay;
  if(v1.live&&!busy)connection(e.status===429?'Trop de demandes. Nouvelle tentative automatique.':'Connexion interrompue. Nouvelle tentative automatique.');
 }finally{pollingV1=false;if(target===v1.room)nextPoll=Date.now()+delay;if(wakes!==heard)wakeSoon()}
}
sync.querySelector('button').onclick=pollV1;
window.addEventListener('offline',()=>{manageStream();if(v1.live)connection('Hors ligne · Reprise automatique au retour du réseau.')});
window.addEventListener('online',()=>{manageStream();pollV1()});
window.addEventListener('pagehide',()=>stream.update(null));
setInterval(()=>{
 manageStream();
 if(!v1.live){if(!sync.hidden)connection();return}
 if(watchRoom&&(Date.now()>=nextPoll||pending))pollV1();
},250);
const pollScreen=async()=>{if(busy||!active||!profile||document.hidden||dragging||document.activeElement?.matches('input,select,textarea'))return;const mine=busy={},shown=active;try{const data=await readScreen();if(busy===mine&&active===shown&&signature(data)!==snapshot)await render(data)}catch(e){if(busy===mine)error.textContent=e.message}finally{if(busy===mine)busy=false}};setInterval(pollScreen,8000);
// Coming back from sharing the invite link must show who joined at once, not after the next tick.
for(const [target,type] of [[document,'visibilitychange'],[window,'focus']])target.addEventListener(type,()=>{manageStream();if(!document.hidden){pollV1();pollScreen()}});

// iOS applies :active styles only when a touch listener exists.
document.addEventListener('touchstart',()=>{},{passive:true});
start();
