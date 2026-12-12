import test from 'node:test';
import assert from 'node:assert/strict';
import {latestFinished,rankTracks,summariseResult} from '../public/v1-home.js';

const a={id:'a',user_id:'u1',revision:2}, b={id:'b',user_id:'u2',revision:1}, c={id:'c',user_id:'u3',revision:1};
const v=(voter_id,t,rank,track_revision=t.revision)=>({voter_id,track_id:t.id,rank,track_revision});
test('recent result excludes interrupted or unrelated rounds',()=>{
 const sessions=[{id:'early',phase:'closed',closed_at:'2026-03-01'},{id:'valid',phase:'closed',closed_at:'2026-05-01'},{id:'foreign',phase:'closed',closed_at:'2026-12-01'},{id:'interrupted',phase:'closed',interrupted:true,closed_at:'2026-11-01'},{id:'playing',phase:'submission',created_at:'2026-11-30'}];
 assert.equal(latestFinished(sessions,['early','valid','interrupted','playing'].map(session_id=>({session_id}))).id,'valid');
 assert.equal(latestFinished(sessions,[]),null);
});
test('revised or incomplete ballots do not count in a live round',()=>{
 const votes=[v('u1',c,1),v('u1',b,2),v('u2',a,1,1),v('u2',c,2),v('u3',a,1)];
 assert.deepEqual(rankTracks([a,b,c],votes,true).map(x=>[x.t.id,x.score]),[['c',2],['b',1],['a',0]]);
});
test('recap preserves ties and never invents a winner without votes',()=>{
 const session={id:'room',live_voting:true};
 const details={current:'room',people:[{id:'u1',name:'Ana'},{id:'u2',name:'Léo'}],tracks:[a,b],votes:[v('u1',b,1),v('u2',a,1)]};
 assert.deepEqual(summariseResult(session,details).names,['Ana','Léo']);
 assert.equal(summariseResult(session,{...details,votes:[]}),null);
 assert.equal(summariseResult(session,{...details,current:'other'}),null);
});
