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
