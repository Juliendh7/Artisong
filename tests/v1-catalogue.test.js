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


test('Deezer gives the cover and link first; MusicLink starts from the Deezer track',async t=>{
 const {resolveMetadata}=await import('../lib/music-resolver.js');
 const seen=[];
 t.mock.method(globalThis,'fetch',async u=>{
  u=new URL(u);seen.push(u.host+u.pathname);
  const body=u.host==='api.deezer.com'&&u.pathname==='/search'?{data:[{type:'track',id:42,title:'Italia',title_short:'Italia',link:'https://www.deezer.com/track/42',artist:{name:'JuL'},album:{id:7,cover_medium:'https://cdn-images.dzcdn.net/images/cover/x/250x250.jpg'}}]}
   :u.pathname==='/album/7'?{genres:{data:[{name:'Rap/Hip Hop'}]}}
   :{success:true,data:[{type:'track',title:'Italia',artist:'JuL',platforms:{spotify:'https://open.spotify.com/track/abc'}}]};
  assert.equal(u.host==='api.musiclink.one'?u.searchParams.get('platform')+':'+u.searchParams.get('q'):'deezer:42','deezer:42');
  return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}});
 });
 const load=()=>resolveMetadata('italia','Jul','key');
 const [r,other]=await Promise.all([load(),load()]);
 assert.deepEqual(other,r);assert.deepEqual(await load(),r);
 assert.equal(seen.filter(x=>x.startsWith('api.musiclink.one')).length,1);
 assert.deepEqual(r,{links:{spotify:'https://open.spotify.com/track/abc',deezer:'https://www.deezer.com/track/42'},cover:'https://cdn-images.dzcdn.net/images/cover/x/250x250.jpg',genre:'Rap/Hip Hop'});
 assert.ok(!seen.some(x=>x.startsWith('itunes')));
});
