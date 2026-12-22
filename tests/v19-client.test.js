import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {loadHome,saveHome,hydrate} from '../public/home-cache.js';
import {savedRoom} from '../public/continuity.js';

const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i],get length(){return m.size}}};
test('stored home keeps only referenced photos, expires and ignores damage',()=>{
 const s=memory(),store=()=>s,home={sessions:[],v1:{rooms:[{faces:[{avatar:'ref:aaaaaaaaaaaa'}]}]}};
 assert.ok(saveHome({id:'u',avatar:null},home,new Map([['aaaaaaaaaaaa','photo'],['bbbbbbbbbbbb','other']]),store,1000));
 const row=loadHome(store,2000);
 assert.deepEqual(row.avatars,{aaaaaaaaaaaa:'photo'});
 assert.equal(hydrate(row.home,new Map(Object.entries(row.avatars))).v1.rooms[0].faces[0].avatar,'photo');
 assert.equal(hydrate({avatar:'ref:cccccccccccc'},new Map()).avatar,null);
 assert.equal(loadHome(store,1000+8*86400000),null);assert.equal(s.length,0);
 s.setItem('artisong-home-19','{broken');assert.equal(loadHome(store),null);
 assert.equal(saveHome({id:'u'},home,new Map([['aaaaaaaaaaaa','x'.repeat(700000)]]),store),false);
 assert.equal(loadHome(()=>{throw Error('disabled')}),null);
});
test('a reload finds the current room before the identity is known',()=>{
 const s=memory(),room='00000000-0000-4000-8000-000000000001',key='artisong-16:'+room+':room';
 assert.equal(savedRoom(()=>s),null);
 s.setItem(key,JSON.stringify({at:1,data:room}));
 assert.equal(savedRoom(()=>s,()=>2),room);
 s.setItem(key,JSON.stringify({at:Date.now(),data:room}));assert.equal(savedRoom(()=>s),room,'default clock');s.setItem(key,JSON.stringify({at:1,data:room}));
assert.equal(savedRoom(()=>s,()=>86400002),null);
 s.setItem(key,JSON.stringify({at:1,data:'https://other.invalid'}));assert.equal(savedRoom(()=>s,()=>2),null);
});
// Versioned files are cached for a year: one forgotten number would mix two releases.
test('every script and style reference carries the current version',()=>{
 const expected=JSON.parse(readFileSync('package.json','utf8')).version.replaceAll('.','');
 for(const f of readdirSync('public').filter(f=>/\.(js|html)$/.test(f)&&f!=='sw.js')){
  const text=readFileSync('public/'+f,'utf8');
  for(const [,v] of text.matchAll(/\?v=(\w+)/g))assert.equal(v,expected,f);
  assert.doesNotMatch(text,/from '\.\/[\w-]+\.js'/,f+' imports without a version');
 }
});
