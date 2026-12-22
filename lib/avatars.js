import {createHash} from 'node:crypto';
// Photos travel once: a client lists those it already holds and receives short references instead.
export const reference=/^[A-Za-z0-9_-]{12}$/;
export function slim(data,known){
 if(!Array.isArray(known)||known.length>200||!known.every(k=>typeof k==='string'&&reference.test(k)))return {data};
 const held=new Set(known),avatars={};
 const walk=value=>{
  if(Array.isArray(value))return value.map(walk);
  if(!value||typeof value!=='object')return value;
  return Object.fromEntries(Object.entries(value).map(([key,x])=>{
   if(key!=='avatar'||typeof x!=='string'||!x.startsWith('data:'))return [key,walk(x)];
   const ref=createHash('sha256').update(x).digest('base64url').slice(0,12);
   if(!held.has(ref))avatars[ref]=x;
   return [key,'ref:'+ref];
  }));
 };
 return {data:walk(data),avatars};
}
