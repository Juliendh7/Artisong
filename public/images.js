// Screens are rebuilt often. Moving an already decoded picture into the new screen avoids any flash.
const spare=new Map();
export function recycle(root,reset=false){
 if(reset)spare.clear();
 for(const img of root?.querySelectorAll('img')||[]){
  if(!img.complete||!img.naturalWidth)continue;
  const key=img.getAttribute('src'),list=spare.get(key);
  if(list)list.push(img);else spare.set(key,[img]);
 }
}
// ready: the picture is decoded and can be shown without a placeholder.
export function picture(src){
 const kept=spare.get(src)?.pop();
 const img=kept||document.createElement('img');
 img.onload=img.onerror=null;
 img.className='';img.alt='';
 return {img,ready:!!kept,show(){if(!kept)img.src=src;return img}};
}
