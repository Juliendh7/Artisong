import {memory,reconcile} from './continuity.js?v=190';
import {designIcon} from './v1-home.js?v=190';
import {recycle,picture} from './images.js?v=190';

export const modeLabels={classic:'Classique',mystery:'Mystère',mixed:'Mixte'};
const descriptions={classic:['Classe les morceaux de tes amis.','3 / 2 / 1 point'],mystery:['Retrouve qui a proposé chaque morceau.','+1 par auteur retrouvé'],mixed:['Classe les morceaux et identifie leurs auteurs.','Musique + mystère']};
const coverTints=['#3c6359','#395e75','#77513b','#554368'];
const palette=['#ff7300','#b89af3','#65bee5','#78d7aa','#f1b85d'];
const titleOf=(p,id)=>p.people.find(x=>x.id===id)?.name||'Participant';
const formatPoints=n=>n+' '+(n===1?'pt':'pts');
const coverURL=value=>{try{const u=new URL(value);return u.protocol==='https:'&&(u.hostname.endsWith('.mzstatic.com')||u.hostname.endsWith('.dzcdn.net'))&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}};
export function createV1UI({node,button,avatar,formatListen,request,notice,shell,onHome,app,askText,me,canRender,left}){
 let watch=false;
 let lastScreen='',id=null,round=null,last='',active=false,draft={key:'',rank:[],guesses:{}},view='home',revision=0,shownKey='';
 const store=memory(me);
 // Last known state of each room opened in this tab, and reads started when a finger touches a button.
 const seen=new Map(),warmed=new Map();
 const keyOf=(room,n)=>room+':'+(n||'');
 function remember(key,data){seen.delete(key);seen.set(key,data);if(seen.size>12)seen.delete(seen.keys().next().value)}
 function warm(room,n=null){
  const key=keyOf(room,n);if(warmed.has(key))return;
  const work=rpc('get',n?{n}:{},room);work.catch(()=>{});
  warmed.set(key,work);setTimeout(()=>{if(warmed.get(key)===work)warmed.delete(key)},4000);
 }
 const openButton=(p,label,room,n=null)=>{const b=button(p,label,()=>open(room,n),true);b.onpointerdown=()=>warm(room,n);return b};
 // found: the state the start request already returned (null when the room is no longer accessible).
 const resume=async found=>{
  const target=store.load('room');
  if(typeof target!=='string'||!/^([a-f0-9]{8})(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(target))return false;
  if(found===null){stop();return false}
  try{await open(target,null,found?.id===target?found:null);return true}
  catch(e){
   if([400,403,404].includes(e.status)){stop();return false}
   active=false;view='home';id=null;revision++;
   throw e;
  }
 };
 const rpc=(cmd,payload={},target=id)=>request(cmd,target,payload);
 const localButton=(p,t,act)=>{const b=node('button',t,p);b.type='button';b.className='secondary';b.onclick=act;return b};
 const textOnly=(cls,txt,p)=>{const a=node('span',txt,p);a.className=cls;return a};
 const para=(txt,p)=>node('p',txt,p);
 const person=(p,obj)=>avatar(p,obj?.name||'?',obj?.avatar);
 const back=async()=>{stop();await onHome()};
 const stop=()=>{watch=false;store.clear('room');active=false;id=null;round=null;view='home';last='';revision++};
 const card=(p,cls='')=>{const el=node('div',null,p);el.className='glass-card '+cls;return el};
 function open(idToOpen,n=null,fresh=null){
  watch=false;revision++;id=idToOpen;round=n;active=true;view='game';last='';
  const known=!fresh&&seen.get(keyOf(id,n));
  if(!known)return refresh(true,fresh);
  // Seen in this tab: show it now and correct it as soon as the server answers.
  show(known,id);
  refresh(false).catch(e=>{if(id===idToOpen)notice(e.message)});
 }
 async function join(room){
  const mine=++revision,fresh=await rpc('join',{},room);
  if(mine!==revision)return;
  history.replaceState(null,'',location.pathname);
  return open(room,null,fresh);
 }
 function create(){
  const attempts=new Map();
  active=true;view='create';id=null;round=null;shell();
  const panel=node('section',null,app);panel.className='v1-panel';
  button(panel,'‹ Retour à l’accueil',back,true,true).classList.add('v1-back');
  node('h1','Choisis ton mode',panel);
  para('Trois façons de jouer avec tes amis.',panel);
  const modes=node('fieldset',null,panel);modes.className='v1-modes';
  const legend=node('legend','Mode de jeu',modes);legend.className='visually-hidden';
  for(const [key,label] of Object.entries(modeLabels)){
   const box=node('label',null,modes);box.className='glass-card v1-mode';
   const radio=node('input',null,box);radio.type='radio';radio.name='mode';radio.value=key;radio.checked=key==='classic';
   node('strong',label,box);
   textOnly('mode-description',descriptions[key][0],box);textOnly('mode-rule',descriptions[key][1],box);
  }
  button(panel,'Créer le salon',async()=>{
   const title=await askText({title:'Nouveau salon',description:'Donne un nom à ton salon musical.',label:'Nom du salon',submit:'Créer le salon',name:'plus'});
   if(!title)return;
   const mode=modes.querySelector('input:checked')?.value||'classic';
   const key=JSON.stringify([title,mode]);
   if(!attempts.has(key))attempts.set(key,crypto.randomUUID());
   const mine=revision,result=await rpc('create',{title,mode,requestId:attempts.get(key)},null);
   if(mine===revision)await open(result.id,null,result);
  });
 }
 // fresh: the room state an action already returned, so no extra request is needed.
 async function refresh(force=false,fresh=null){
  if(view!=='game'||!id)return;
  const generation=++revision,target=id;
  const payload=round?{n:round}:{};
  let data;
  try{data=fresh?.phase&&fresh.id===target&&!round?fresh:await (warmed.get(keyOf(target,round))||rpc('get',payload,target))}
  catch(e){
   if(generation!==revision||id!==target)return;
   if(!force&&[403,404].includes(e.status)){
    await back();notice('Ce salon n’est plus accessible.');return;
   }
   throw e;
  }
  warmed.delete(keyOf(target,round));
  if(generation!==revision||id!==target||(!force&&!canRender()))return;
  const sig=JSON.stringify(data);
  if(force||sig!==last){
   if(!force&&(app.querySelector('.v1-track-form:focus-within')||app.querySelector('.v1-dragging')))return;
   show(data,target,sig);
   return true;
  }
  return false;
 }
 function show(data,target,sig=JSON.stringify(data)){
  remember(keyOf(target,round),data);
  render(data);last=sig;
  watch=!round&&!data.ended&&!data.away;
  if(watch)store.save('room',target);
  else store.clear('room');
 }
 function titleIcon(p,name,text){const h=node('h3',text,p);h.prepend(designIcon(name));return h}
 function genres(p,list){
  const g=card(p,'insight-card');titleIcon(g,'chart','Ton profil musical');
  para('Tes genres de prédilection',g);
  if(!list.length){node('small','Tes genres apparaîtront avec tes premiers morceaux reconnus.',g);return}
  const colors=node('div',null,g);colors.className='v1-genre-bar';colors.setAttribute('aria-hidden','true');
  const tags=node('ul',null,g);tags.className='v1-genres';
  list.forEach((v,i)=>{
   const color=palette[i%palette.length],segment=node('i',null,colors);
   segment.style.flexGrow=String(v.count);segment.style.backgroundColor=color;
   const tag=node('li',null,tags);const dot=textOnly('genre-dot','',tag);dot.style.backgroundColor=color;
   node('span',v.genre,tag);
  });
 }
 function showCover(p,track){
  const item=node('div',null,p);item.className='v1-cover';
  item.style.setProperty('--cover',coverTints[[...String(track.id||track.title||'')].reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,0)%coverTints.length]);
  const u=coverURL(track.cover);
  if(u){const {img,show}=picture(u);img.decoding='async';img.referrerPolicy='no-referrer';img.onerror=()=>img.remove();item.append(show())}
  return item;
 }
 function trackInfo(p,t,credit){
  showCover(p,t);
  const copy=node('div',null,p);copy.className='track-copy';
  const song=node('strong',t.title,copy);song.title=t.title;
  const artist=node('small',t.artist,copy);artist.title=t.artist;
  if(credit)node('small',credit,copy);
  return copy;
 }
 // Desktop sidebar card for the room in progress (the CSS hides it below 820px).
 function sidebarRoom(r){
  const nav=app.querySelector('nav');if(!nav||nav.querySelector('.sidebar-room'))return;
  const box=node('div');box.className='sidebar-room';node('small','Salon en cours',box);
  const resume=openButton(box,r.title,r.id);resume.classList.add('sidebar-resume');resume.title=r.title;
  if(r.code)textOnly('sidebar-code',r.code,box);
  const faces=node('div',null,box);faces.className='room-faces';for(const f of r.faces||[])person(faces,f);
  nav.insertBefore(box,nav.querySelector('.sidebar-profile'));
 }
 function homeRooms(p,rooms,historyView){
  const live=!historyView&&rooms.find(r=>!r.ended_at&&!r.away);if(live)sidebarRoom(live);
  for(const room of rooms){
   const results=room.rounds.filter(x=>x.phase==='results');
   if(historyView?!results.length:room.ended_at||room.away)continue;
   const box=card(p,'v1-home-room');node('h3',room.title,box);
   const meta=node('div',null,box);meta.className='room-meta';
   para(historyView?results.length+' partie'+(results.length===1?'':'s'):room.count+' participant'+(room.count===1?'':'s'),meta);
   // Figma: participant initials on the left of the mode badge.
   let badgeRow=meta;
   if(!historyView&&room.faces?.length){badgeRow=node('div',null,box);badgeRow.className='room-meta';const faces=node('div',null,badgeRow);faces.className='room-faces';for(const f of room.faces)person(faces,f)}
   textOnly('mode-badge',modeLabels[room.mode],badgeRow);
   if(historyView)for(const item of results)openButton(box,'Partie '+item.n+' · Résultats',room.id,item.n);
   else openButton(box,'Reprendre',room.id);
  }
 }
 function recent(p,d){
  if(!d)return false;
  const leaders=(d.results?.scores||[]).filter(x=>x.rank===1);
  if(!leaders.length)return false;
  const winner=leaders[0],track=d.tracks.find(t=>t.author===winner.player);
  p.replaceChildren();p.className='last-result';
  if(track)showCover(p,track);
  else textOnly('v1-cover','♪',p);
  const copy=node('div',null,p);copy.className='track-copy';
  textOnly('winning-label',d.title+' — '+leaders.map(row=>titleOf(d,row.player)).join(', ')+(leaders.length===1?' a gagné':' ex æquo'),copy);
  if(track){node('strong',track.title,copy);node('small',track.artist,copy)}
  const more=openButton(p,null,d.id,d.n);more.classList.add('result-link');more.setAttribute('aria-label','Voir les résultats de '+d.title);more.append(designIcon('play'));
  return true;
 }
 // Two screens, no step tabs: the room (lobby, proposal, ranking) and the board (waiting, then results).
 function render(d){
  const editing=d.id+':'+d.n===shownKey&&app.querySelector('.v1-own details')?.open;
  shell();shownKey=d.id+':'+d.n;
  const host=d.host===me(),voted=new Set(d.voters||[]);
  const key=d.id+':'+d.n,proposal='song:'+key;
  // expected: what the room will look like if the server agrees, shown while the answer travels.
  const command=async(cmd,payload={},expected=null)=>{
   const generation=++revision;
   if(expected){render({...d,...expected,sending:true});last=''}
   let fresh;
   try{fresh=await rpc(cmd,{...payload,n:d.n},d.id)}
   catch(e){if(expected&&id===d.id&&generation===revision)render(d);throw e}
   if(cmd==='submit'){store.clear(proposal);shownKey=''}
   if(id!==d.id||generation!==revision)return;
   round=null;
   await refresh(true,fresh);
  };
  if(d.phase==='results'||d.phase==='interrupted'||d.ended||d.away){
   store.clear(proposal);store.clear('vote:'+key);
   if(draft.key===key)draft={key:'',rank:[],guesses:{}};
  }
  const board=d.phase==='results'||(d.phase==='play'&&!!d.myBallot);
  app.classList.add('v1-with-aside');
  const screen=d.id+':'+d.n+':'+d.phase+':'+board;if(screen!==lastScreen){lastScreen=screen;app.classList.add('screen-enter')}
  if(!d.ended)sidebarRoom({id:d.id,title:d.title,code:d.code,faces:d.people.slice(0,4)});
  const panel=node('section',null,app);panel.className='v1-panel';
  const aside=node('aside',null,app);aside.className='v1-aside';aside.setAttribute('aria-label','Joueurs du salon');
  players(aside,d,host,command,voted);
  const inline=()=>{const box=node('div',null,panel);box.className='v1-inline';players(box,d,host,command,voted)};
  const home=()=>button(panel,'‹ Retour à l’accueil',back,true,true).classList.add('v1-back');
  if(d.phase==='lobby'&&!d.ended){
   node('h1',d.title,panel);para('Mode '+modeLabels[d.mode]+' · Partie '+d.n,panel);
   const invitation=card(panel,'v1-invite');textOnly('v1-eyebrow','Code d’invitation',invitation);
   const shareLink=new URL(location.pathname,location.origin);shareLink.searchParams.set('room',d.id);
   const copyLink=async()=>{await navigator.clipboard.writeText(shareLink.href);notice('Lien copié.')};
   const row=node('div',null,invitation);row.className='v1-invite-code';
   if(d.code)textOnly('v1-code',d.code,row);
   const actions=node('div',null,row);actions.className='v1-invite-actions';
   button(actions,'Copier',d.code?async()=>{await navigator.clipboard.writeText(d.code);notice('Code copié.')}:copyLink,true);
   button(actions,'Partager',async()=>{if(navigator.share){try{await navigator.share({title:'Artisong',text:d.code?'Rejoins mon salon Artisong avec le code '+d.code:undefined,url:shareLink.href});return}catch(e){if(e.name==='AbortError')return}}await copyLink()},true);
   para(d.code?'Partage ce code avec tes amis.':'Partage ce lien avec tes amis.',invitation);
   inline();
   if(host){const b=button(panel,'Lancer la partie',()=>command('start'));b.disabled=d.people.length<2;if(b.disabled)para('Il faut au moins deux participants.',panel)}
   else para('Seul l’hôte peut lancer la partie.',panel);
   home();
  }else if(d.phase==='play'&&!board){
   node('h1','Partie '+d.n+' · '+modeLabels[d.mode],panel);
   if(!d.player){para('La partie est déjà lancée. Tu pourras participer à la prochaine.',panel);home();return}
   para(d.submitted+'/'+d.total+' morceaux proposés',panel);
   const bar=node('progress',null,panel);bar.max=d.total;bar.value=d.submitted;bar.setAttribute('aria-label','Morceaux proposés');
   const mine=d.tracks.find(t=>t.mine);
   const secret=d.mode==='mystery'||d.mode==='mixed';
   const waiting=secret&&d.submitted<d.total;
   const canEdit=!d.voted&&(!secret||waiting);
   if(!canEdit)store.clear(proposal);
   const own=card(panel,'v1-own');
   textOnly('v1-eyebrow','Ta proposition',own);
   let formParent=own;
   if(mine){
    const row=node('div',null,own);row.className='v1-track';trackInfo(row,mine);formatListen(row,mine);
    if(canEdit){formParent=node('details',null,own);formParent.open=!!editing;node('summary','Morceau enregistré · Modifier',formParent)}
   }
   if(!mine||canEdit){
    const form=node('form',null,formParent);form.className='v1-track-form';
    const make=(label,value)=>{const l=node('label',label,form),i=node('input',null,l);i.required=true;i.maxLength=160;i.value=value||'';return i};
    const title=make('Titre',mine?.title),artist=make('Artiste',mine?.artist);
    const saved=store.load(proposal),version=mine?.revision||0;
    const hint=node('small',null,form);hint.className='draft-hint';hint.setAttribute('role','status');
    if(saved?.version===version&&typeof saved.title==='string'&&typeof saved.artist==='string'){
     title.value=saved.title;artist.value=saved.artist;
     if(mine)formParent.open=true;
     hint.textContent='Brouillon retrouvé dans cet onglet.';
    }else store.clear(proposal);
    form.oninput=()=>{
     if(title.value===(mine?.title||'')&&artist.value===(mine?.artist||'')){
      store.clear(proposal);hint.textContent='';return;
     }
     hint.textContent=store.save(proposal,{title:title.value,artist:artist.value,version})
      ?'Brouillon conservé dans cet onglet.':'Sauvegarde locale indisponible.';
    };
    const submit=button(form,mine?'Enregistrer la modification':'Proposer mon morceau',async()=>{if(!form.reportValidity())return;await command('submit',{title:title.value.trim(),artist:artist.value.trim(),replace:!!mine})});
    submit.type='submit';form.onsubmit=e=>{e.preventDefault();if(e.submitter!==submit)submit.click()};
   }
   if(waiting){
    const pending=card(panel,'v1-wait');
    textOnly('v1-eyebrow','Propositions secrètes',pending);
    node('h2',mine?'Ton morceau est enregistré !':'À toi de proposer un morceau',pending);
    para('Les morceaux seront révélés ensemble lorsque tous les joueurs auront enregistré le leur.',pending);
    const left=d.total-d.submitted;
    para(left===1?'En attente du dernier morceau…':'En attente de '+left+' morceaux…',pending);
   }else showBallot(panel,d,command);
   home();
  }else if(d.phase==='play'){
   draft={key,rank:d.myBallot.ranking||[],guesses:d.myBallot.guesses||{}};
   store.save('vote:'+key,draft);
   node('h1',(d.mode==='mystery'?'Bulletin ':'Classement ')+(d.sending?'en cours d’envoi':'enregistré'),panel);para('Les résultats apparaîtront automatiquement.',panel);
   const box=card(panel,'v1-wait');
   textOnly(d.sending?'v1-check v1-sending':'v1-check',d.sending?'…':'✓',box);node('h2',d.sending?'Envoi…':'C’est dans la boîte !',box);
   node('strong',d.voted+'/'+d.total+' joueurs ont validé',box);
   const bar=node('progress',null,box);bar.max=d.total;bar.value=d.voted;bar.setAttribute('aria-label','Joueurs ayant validé');
   const left=d.total-d.voted;para(left<1?'Calcul des résultats…':left===1?'En attente du dernier joueur…':'En attente de '+left+' joueurs…',box);
   inline();
   // Withdrawing reopens the ranking; the saved draft keeps the previous order.
   button(panel,d.mode==='mystery'?'‹ Modifier mon bulletin':'‹ Modifier mon classement',()=>command('unballot',{},{myBallot:null,voted:d.voted-1,voters:(d.voters||[]).filter(x=>x!==me())}),true).classList.add('v1-back');
  }else if(d.phase==='results'){
   node('h1','Les résultats',panel);para('Tous les bulletins ont été enregistrés.',panel);showResults(panel,d);
   const shown='artisong-confetti-'+d.id+':'+d.n;
   if(d.results?.scores?.some(s=>s.rank===1&&s.player===me())&&!store.load(shown)){store.save(shown,true);confetti()}
   if(!d.ended&&host&&d.n===d.current)button(panel,'Lancer la partie suivante',()=>command('next'));
   if(!d.ended&&d.n!==d.current)button(panel,'Reprendre le salon',async()=>{round=null;await refresh(true)},true);
   home();
  }else{node('h1','Partie interrompue',panel);para('Les résultats des parties terminées restent dans l’historique.',panel);home()}
  if(!d.ended&&d.n===d.current)button(panel,host?'Fermer le salon':'Quitter le salon',async()=>{if(confirm(host?'Fermer le salon et conserver ses résultats ?':'Quitter ce salon ?')){await rpc(host?'end':'leave',{n:d.n},d.id);seen.delete(keyOf(d.id));left(d.id);await back()}},true).classList.add('v1-back','v1-quit');
 }
 // Winner celebration; the global reduced-motion rule also stops the animation.
 function confetti(){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const box=node('div',null,document.body);box.className='confetti';box.setAttribute('aria-hidden','true');
  for(let i=0;i<90;i++){const s=node('i',null,box);s.style.left=Math.random()*100+'%';s.style.background=palette[i%palette.length];s.style.animationDelay=Math.random()*.7+'s';s.style.animationDuration=2.2+Math.random()*1.6+'s';s.style.setProperty('--x',Math.round(Math.random()*160-80)+'px');s.style.setProperty('--r',Math.round(Math.random()*720-360)+'deg')}
  setTimeout(()=>box.remove(),5000);
 }
 function players(p,d,host,command,voted){
  node('h2','Joueurs ('+d.people.length+')',p);
  const list=card(p,'v1-people');
  const canRemove=host&&!d.ended&&d.n===d.current&&['lobby','play'].includes(d.phase);
  for(const x of d.people){
   const row=node('div',null,list);row.className='v1-person'+(x.id===me()?' self':'');person(row,x);
   const copy=node('div',null,row);copy.className='track-copy';node('strong',x.name,copy);
   node('small',x.id===d.host?(x.id===me()?'Hôte · toi':'Hôte'):x.id===me()?'Toi':'Participant',copy);
   const [label,state]=d.phase==='lobby'?['Prêt','ready']:d.phase==='results'||voted.has(x.id)?['Validé','done']:['En écoute','listening'];
   const end=node('div',null,row);end.className='v1-person-end';textOnly('v1-status '+state,'● '+label,end);
   if(canRemove&&x.id!==me())button(end,'Retirer',async()=>{if(confirm('Retirer '+x.name+(d.phase==='lobby'?' de ce salon ? Le lien reste utilisable.':' de cette partie ?')))await command('exclude',{player:x.id})},true).setAttribute('aria-label','Retirer '+x.name);
  }
 }
 function showBallot(panel,d,command){
  const rankMode=d.mode!=='mystery',guessMode=d.mode!=='classic',others=d.tracks.filter(t=>!t.mine);
  if(!others.length||(guessMode&&d.submitted!==d.total))return;
  const key=d.id+':'+d.n,candidates=d.people.filter(x=>x.id!==me());
  const saved=draft.key===key?draft:store.load('vote:'+key);
  draft={key,...reconcile(saved,others,candidates)};
  const save=()=>store.save('vote:'+key,draft);
  node('h2',rankMode?'Ton classement':'Qui a proposé quoi ?',panel);
  para(guessMode?(rankMode?'Classe les morceaux et attribue un auteur unique à chacun.':'Associe un seul joueur à chaque morceau. Ton morceau n’est pas dans la liste.'):'Glisse les morceaux du meilleur au moins bon.',panel);
  const progress=node('small',null,panel);progress.className='draft-hint';progress.setAttribute('role','status');
  const stack=node('div',null,panel);stack.className=rankMode?'v1-ballot v1-rankable':'v1-ballot';
  // A lifted card must not scroll the page under the finger (iOS needs a non-passive listener).
  stack.addEventListener('touchmove',e=>{if(stack.classList.contains('v1-dragging'))e.preventDefault()},{passive:false});
  const draw=(focus)=>{
   recycle(stack);stack.replaceChildren();
   const count=Object.keys(draft.guesses).length;
   progress.textContent=(guessMode?count+' / '+others.length+' auteurs associés · ':'')+
    (save()?'Brouillon conservé dans cet onglet.':'Brouillon en mémoire uniquement.');
   const move=(from,to,keep)=>{if(to<0||to>=draft.rank.length||from===to)return;draft.rank.splice(to,0,...draft.rank.splice(from,1));draw(keep?draft.rank[to]:null)};
   const drag=(wrap,i,y0)=>{
    const cards=[...stack.querySelectorAll('.v1-vote-card')],rects=cards.map(c=>c.getBoundingClientRect());
    const gap=rects[1]?rects[1].top-rects[0].bottom:0,size=rects[i].height+gap,mid=rects[i].top+rects[i].height/2;
    let to=i;stack.classList.add('v1-dragging');wrap.classList.add('v1-lifted');navigator.vibrate?.(10);
    // At most one update per frame, and the other cards move only when the target place changes.
    let y=y0,frame=0;
    const place=()=>{
     frame=0;
     const dy=y-y0;wrap.style.transform=`translate3d(0,${dy}px,0) scale(1.02)`;
     const next=rects.filter((r,j)=>j!==i&&r.top+r.height/2<mid+dy).length;
     if(next===to)return;to=next;
     cards.forEach((c,j)=>{if(j!==i)c.style.transform=j>i&&j<=to?`translate3d(0,${-size}px,0)`:j<i&&j>=to?`translate3d(0,${size}px,0)`:''});
    };
    const onMove=e=>{y=e.clientY;if(!frame)frame=requestAnimationFrame(place)};
    const end=e=>{
     if(frame){cancelAnimationFrame(frame);if(e.type==='pointerup')place()}
     removeEventListener('pointermove',onMove);removeEventListener('pointerup',end);removeEventListener('pointercancel',end);
     stack.classList.remove('v1-dragging');
     if(e.type==='pointerup'&&to!==i)move(i,to);else{cards.forEach(c=>c.style.transform='');wrap.classList.remove('v1-lifted')}
    };
    addEventListener('pointermove',onMove);addEventListener('pointerup',end);addEventListener('pointercancel',end);
   };
   for(const [i,id] of draft.rank.entries()){
    const song=others.find(t=>t.id===id), wrap=card(stack,'v1-vote-card');wrap.dataset.track=id;
    const row=node('div',null,wrap);row.className='v1-track';
    if(rankMode){
     const handle=node('button',null,row);handle.type='button';handle.className='v1-handle';handle.append(designIcon('handle'));
     handle.setAttribute('aria-label',`Déplacer ${song.title}, position ${i+1} sur ${draft.rank.length}. Flèches haut et bas pour changer.`);
     handle.onkeydown=e=>{const step={ArrowUp:-1,ArrowDown:1}[e.key];if(step){e.preventDefault();move(i,i+step,true)}};
     if(focus===id)queueMicrotask(()=>handle.focus());
     // Mouse and handle start at once; elsewhere on the card a short press lifts it so a swipe still scrolls.
     wrap.onpointerdown=e=>{
      if(e.button||e.target.closest('a,button:not(.v1-handle),input,.v1-picks'))return;
      const y0=e.clientY;
      if(e.pointerType==='mouse'||e.target.closest('.v1-handle')){e.preventDefault();return drag(wrap,i,y0)}
      const timer=setTimeout(()=>{stop();drag(wrap,i,y0)},220);
      const stop=()=>{clearTimeout(timer);removeEventListener('pointermove',far);removeEventListener('pointerup',stop);removeEventListener('pointercancel',stop)};
      const far=m=>{if(Math.abs(m.clientY-y0)>8)stop()};
      addEventListener('pointermove',far);addEventListener('pointerup',stop);addEventListener('pointercancel',stop);
     };
     wrap.oncontextmenu=e=>e.preventDefault();
     textOnly('v1-rank',String(i+1),row);
    }
    trackInfo(row,song);formatListen(row,song);
    if(guessMode){
     const picks=node('div',null,wrap);picks.className='v1-picks';picks.setAttribute('role','group');picks.setAttribute('aria-label','Auteur de '+song.title);
     for(const p of candidates){
      const chosen=draft.guesses[id]===p.id;
      const used=!chosen&&Object.values(draft.guesses).includes(p.id);
      const b=localButton(picks,p.name,()=>{if(chosen)delete draft.guesses[id];else draft.guesses[id]=p.id;draw()});b.prepend(person(b,p));b.setAttribute('aria-pressed',String(chosen));b.setAttribute('aria-label',p.name+(used?' · déjà choisi':''));b.disabled=used;if(used)node('small','déjà choisi',b);
     }
    }
   }
   const send=button(stack,d.mode==='classic'?'Enregistrer mon classement':'Enregistrer mon bulletin',()=>command('ballot',{ranking:rankMode?draft.rank:[],guesses:guessMode?draft.guesses:{},versions:Object.fromEntries(others.map(t=>[t.id,t.revision]))},
    {myBallot:{ranking:rankMode?[...draft.rank]:[],guesses:guessMode?{...draft.guesses}:{}},voted:d.voted+1,voters:[...(d.voters||[]),me()]}));
   send.disabled=d.submitted!==d.total||(guessMode&&Object.keys(draft.guesses).length<others.length);
   if(d.submitted!==d.total)para('Tu pourras valider quand tous les morceaux seront proposés.',stack);
  };
  draw();
 }
 function showResults(panel,d){
  const scores=d.results?.scores||[],best=scores.filter(s=>s.rank===1);
  if(best.length){
   const hero=card(panel,'v1-winner');person(hero,d.people.find(p=>p.id===best[0].player));
   const words=node('div',null,hero);words.className='track-copy';
   textOnly('v1-eyebrow',best.length===1?'Vainqueur de la partie':'Vainqueurs ex æquo',words);
   node('h2',best.map(x=>titleOf(d,x.player)).join(', '),words);
   textOnly('v1-score',formatPoints(best[0].total),words);
  }
  const sections=node('div',null,panel);sections.className='v1-result-sections';
  let part=0;const title=(p,t)=>node('h2',d.mode==='classic'?t:String(++part).padStart(2,'0')+' · '+t,p);
  if(d.mode!=='mystery'){
   const scoresMusic=[...scores].sort((a,b)=>b.music-a.music);
   const music=card(sections,'v1-result-card');title(music,d.mode==='classic'?'Classement final':'Classement musical');
   if(d.mode==='classic')music.classList.add('v1-final');
   for(const s of scoresMusic){
    const song=d.tracks.find(t=>t.author===s.player);if(!song)continue;
    const row=node('div',null,music);row.className='v1-result-row '+(s.player===me()?'self':'');
    const place=1+scoresMusic.findIndex(x=>x.music===s.music);
    if(d.mode==='classic'&&place<=3)row.dataset.rank=place;
    textOnly('v1-rank',String(place),row);
    trackInfo(row,song,s.player===me()?'Toi':titleOf(d,s.player));textOnly('v1-score',formatPoints(s.music),row);
   }
  }
  if(d.mode!=='classic'){
   const reveal=card(sections,'v1-result-card');title(reveal,'Révélation des auteurs');
   for(const track of d.tracks){
    const row=node('div',null,reveal);row.className='v1-reveal-row '+(track.author===me()?'self':'');
    trackInfo(row,track,track.author===me()?'Toi':titleOf(d,track.author));
    const hits=node('div',null,row);hits.className='room-faces';const found=d.results.discovery[track.id]||[];
    for(const id of found){const p=d.people.find(x=>x.id===id);person(hits,p).title=(p?.name||'Participant')+' a trouvé'}
    if(!found.length)node('small','Personne n’a trouvé',hits);
   }
   const final=card(sections,'v1-result-card v1-final');title(final,'Classement final');
   for(const s of scores){
    const row=node('div',null,final);row.className='v1-result-row '+(s.player===me()?'self':'');
    if(s.rank<=3)row.dataset.rank=s.rank;
    textOnly('v1-rank',String(s.rank),row);person(row,d.people.find(p=>p.id===s.player));const who=node('div',null,row);who.className='track-copy';node('strong',s.player===me()?'Toi':titleOf(d,s.player),who);if(d.mode==='mixed')node('small',s.music+' musique + '+s.mystery+' mystère',who);textOnly('v1-score',formatPoints(s.total),row);
   }
  }
 }
 return {get active(){return active},get live(){return active&&watch&&view==='game'&&!!id&&!round},get room(){return watch?id:null},resume,stop,create,join,open,homeRooms,genres,recent,refresh};
}
