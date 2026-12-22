import test from 'node:test';
import assert from 'node:assert/strict';
import {memory,reconcile,pollDelay} from '../public/continuity.js';

test('room and draft are scoped to one player, expire and clear on exit',()=>{
 const map=new Map();
 let user='a',time=0;
 const store=memory(()=>user,()=>({getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}),()=>time);
 assert.ok(store.save('room','one'));
 store.save('vote:one:1',{rank:['a']});
 user='b';assert.equal(store.load('room'),null);
 user='a';assert.equal(store.load('room'),'one');
 store.clear('room');assert.equal(store.load('room'),null);
 time=86400000;
 assert.equal(store.load('vote:one:1'),null);
 assert.equal(map.size,0);
});
test('blocked storage does not prevent a game',()=>{
 const store=memory(()=>1,()=>{throw Error('disabled')});
 assert.equal(store.save('room','test'),false);
 assert.equal(store.load('room'),null);
 store.clear('room');
});
test('ranking retains order without duplicate songs or guesses after a departure',()=>{
 const input={rank:['b','a','a','removed'],guesses:{b:'x',a:'x',c:'removed'}};
 const rows=arr=>arr.map(id=>({id}));
 assert.deepEqual(reconcile(input,rows(['a','b','c']),rows(['x','y'])),{rank:['b','a','c'],guesses:{b:'x'}});
});
test('polling slows while idle, respects Retry-After and accelerates on changes',()=>{
 assert.equal(pollDelay(6000,false),6000);
 assert.equal(pollDelay(2000,null,{retryAfter:43}),43000);
 assert.equal(pollDelay(43000,null,{}),60000);
 assert.equal(pollDelay(60000,true),2000);
});
