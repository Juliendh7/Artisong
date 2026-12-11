// Lightweight Artisong design primitives. No remote assets or framework.
const glyphs={
 home:'<path d="M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
 history:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 profile:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 group:'<circle cx="9" cy="7" r="3"/><path d="M3 20v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5"/>',
 music:'<path d="M9 18V5l12-3v13M9 9l12-3"/><ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="15" rx="3" ry="3"/>',
 vote:'<path d="M5 19v-6M12 19V5M19 19V9"/>',
 trophy:'<path d="M7 3h10v7a5 5 0 0 1-10 0zM7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4M12 15v5M7 21h10"/>',
 chevron:'<path d="m9 6 6 6-6 6"/>',
 wave:'<path d="M2 12h2m2-5v10m4-14v18m4-15v12m4-9v6m4-3h1"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 share:'<path d="M12 15V3m-4 4 4-4 4 4M5 11v9h14v-9"/>'
};
export function icon(name){const span=document.createElement('span');span.className='ui-icon';span.setAttribute('aria-hidden','true');span.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(Object.hasOwn(glyphs,name)?glyphs[name]:glyphs.music)+'</svg>';return span}
export function decorateAction(button,name,title,description){button.replaceChildren();const pict=icon(name);pict.classList.add('action-icon');const copy=document.createElement('span');copy.className='action-copy';const strong=document.createElement('strong');strong.textContent=title;const sub=document.createElement('small');sub.textContent=description;copy.append(strong,sub);button.append(pict,copy,icon('chevron'))}
export function askText({title,description,label,max=100,submit='Continuer',name='music'}){return new Promise(resolve=>{const d=document.createElement('dialog');d.className='ui-dialog';const form=document.createElement('form');form.method='dialog';const top=document.createElement('div');top.className='dialog-top';top.append(icon(name));const close=document.createElement('button');close.type='button';close.className='secondary dialog-close';close.setAttribute('aria-label','Fermer');close.append(icon('close'));close.onclick=()=>d.close('cancel');top.append(close);const h=document.createElement('h2');h.textContent=title;const p=document.createElement('p');p.textContent=description;const l=document.createElement('label');l.textContent=label;const i=document.createElement('input');i.required=true;i.maxLength=max;i.autocomplete='off';l.append(i);const b=document.createElement('button');b.type='submit';b.value='ok';b.textContent=submit;form.append(top,h,p,l,b);d.append(form);document.body.append(d);d.addEventListener('close',()=>{const value=d.returnValue==='ok'?i.value.trim():null;d.remove();resolve(value)},{once:true});d.showModal();i.focus()})}
