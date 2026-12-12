import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreV1Round,validateV1Ballot} from '../lib/v1-scoring.js';
const tracks=['a','b','c','d','e'].map((id,i)=>({id,user_id:id.toUpperCase(),revision:i+1}));
const ranking=['b','c','d','e'], guesses={b:'B',c:'C',d:'E',e:'D'}, revisions={b:2,c:3,d:4,e:5};
const ballot={ranking,guesses,revisions};
test('classic awards 3/2/1/0 even with more than four players',()=>{
 const scores=scoreV1Round('classic',tracks,new Map([['A',{ranking,revisions}]])).scores;
 assert.deepEqual(Object.fromEntries(scores.map(x=>[x.userId,x.total])),{B:3,C:2,D:1,A:0,E:0});
 assert.equal(scores.find(x=>x.userId==='E').rank,4);
});
test('mystery counts only correct guesses for the guessing player',()=>{
 const result=scoreV1Round('mystery',tracks,new Map([['A',{guesses,revisions}]]));
 assert.equal(result.scores[0].userId,'A');assert.equal(result.scores[0].total,2);
 assert.deepEqual(result.discoveries.get('b'),['A']);assert.deepEqual(result.discoveries.get('d'),[]);
});
test('mixed combines music and guesses without weighting',()=>{
 const {scores}=scoreV1Round('mixed',tracks,new Map([['A',ballot]]));
 assert.deepEqual(scores.find(x=>x.userId==='A'),{userId:'A',music:0,mystery:2,total:2,rank:2});
 assert.equal(scores.find(x=>x.userId==='B').total,3);
});
test('rejects duplicate attribution, own name, incomplete or stale votes',()=>{
 for(const bad of [{...ballot,guesses:{...guesses,e:'C'}},{...ballot,guesses:{...guesses,e:'A'}},{...ballot,ranking:['a','c','d','e']},{...ballot,revisions:{...revisions,b:1}},{...ballot,ranking:['b','c','d']}])assert.equal(validateV1Ballot('mixed','A',tracks,bad),false);
 assert.equal(validateV1Ballot('mixed','A',tracks,ballot),true);
 assert.equal(validateV1Ballot('mixed','Z',tracks,ballot),false);
});
