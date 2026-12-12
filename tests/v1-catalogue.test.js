import test from 'node:test';
import assert from 'node:assert/strict';
import {bestTrack,matchScore} from '../lib/music-match.js';

test('Playground Love matches GordonTracks and Gordon Tracks without substituting a demo or other guest',()=>{
 const rows=[
  {kind:'song',trackId:1,trackName:'Playground Love (Vibraphone Version)',artistName:'Air'},
  {kind:'song',trackId:2,trackName:'Playground Love (with Gordon Tracks)',artistName:'Air',artworkUrl100:'https://is1-ssl.mzstatic.com/image/example.jpg'},
  {kind:'song',trackId:3,trackName:'Playground Love (feat. Another Singer)',artistName:'Air'}
 ];
 assert.equal(bestTrack(rows,'Playground Love (with GordonTracks)','Air')?.trackId,2);
 assert.equal(matchScore('Playground Love (with GordonTracks)','Air',rows[2].trackName,'Air'),-1);
});

test('a loose free-text miss retries by song title then by artist',async()=>{
 const {searchCatalogue}=await import('../lib/music-match.js');
 const julio={kind:'song',trackId:1,trackName:'Italia',artistName:'Julio Iglesias'},jul={kind:'song',trackId:2,trackName:'Italia',artistName:'JuL'};
 const seen=[];
 const hit=await searchCatalogue('italia','Jul',async u=>{seen.push(u.searchParams.get('attribute'));return {results:u.searchParams.get('attribute')==='songTerm'?[julio,jul]:[julio]}});
 assert.equal(hit?.trackId,2);
 assert.deepEqual(seen,[null,'songTerm']);
 const tried=[];
 assert.equal(await searchCatalogue('Destin','Ninho',async u=>{tried.push(u.searchParams.get('term')+'|'+u.searchParams.get('attribute'));return {results:[]}}),null);
 assert.deepEqual(tried,['Destin Ninho|null','Destin|songTerm','Ninho|artistTerm']);
});
