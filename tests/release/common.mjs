import pg from 'pg';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const host=process.env.PGHOST;
assert.equal(host,'127.0.0.1');
assert.match(process.env.PGPASSWORD||'',/^[a-f0-9-]{36}$/);
export const sql=name=>readFile(new URL('../../database/'+name+'.sql',import.meta.url),'utf8');
export function pool(database){
 assert.ok(['exercise','recovery'].includes(database));
 return new pg.Pool({host,database,user:'artisong_test',port:Number(process.env.PGPORT),max:24,statement_timeout:10000,connectionTimeoutMillis:10000});
}
export async function tx(pool,id,fn){
 const client=await pool.connect();
 try{
  await client.query('begin');
  await client.query(id?'set local role authenticated':'set local role anon');
  if(id)await client.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);
  const result=await fn(client);
  await client.query('commit');
  return result;
 }catch(error){await client.query('rollback');throw error}
 finally{client.release()}
}
export const game=async(client,cmd,room,payload={})=>(await client.query(
 'select public.artisong_game_v1($1,$2,$3) as data',[cmd,room,payload])).rows[0].data;
