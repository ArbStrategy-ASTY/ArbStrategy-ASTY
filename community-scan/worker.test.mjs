import {test} from 'node:test';
import assert from 'node:assert/strict';
import {countClosable,publicJob} from './worker.mjs';
const a='A',spl='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',t22='TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const token=(over={},program=spl,lamports=2039280)=>({account:{owner:program,lamports,data:{parsed:{info:{owner:a,state:'initialized',tokenAmount:{amount:'0'},isNative:false,...over}}}}});
test('counts actual lamports only on eligible empty standard accounts',()=>assert.deepEqual(countClosable([token(),token({tokenAmount:{amount:'1'}}),token({closeAuthority:'B'}),token({owner:'B'}),token({isNative:true}),token({state:'frozen'}),token({state:'uninitialized'})],a,spl),{lamports:4078560,accounts:2}));
test('Token 2022 excludes accounts with transfer-fee/unknown extensions',()=>assert.deepEqual(countClosable([token({extensions:[{extension:'immutableOwner'}]},t22),token({extensions:[{extension:'transferFeeAmount',state:{withheldAmount:1}}]},t22),token({extensions:[{extension:'unknown'}]},t22)],a,t22),{lamports:2039280,accounts:1}));
test('price equivalent calculated from SOL and token USD quote; absent quote stays null',()=>{
 const j={id:'x',mint:'m',lamports:1500000000,selected:100,scanned:80,skipped:5,failed:2,market:JSON.stringify({solUsd:100,tokenUsd:0.01})};
 const r=publicJob(j);assert.equal(r.sol,1.5);assert.equal(r.usd,150);assert.equal(r.equivalent,15000);assert.equal(r.unprocessed,13);
 assert.equal(publicJob({...j,market:null}).equivalent,null);
});
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {countBinary,decodePubkey,readWallet,scanGroup,rpcFailure} from './worker.mjs';
const owner='11111111111111111111111111111112',other='11111111111111111111111111111113';
let testTokenAccountNo=0;
function binaryWallet({program=spl,who=owner,amount=0n,authority=null,native=false,extension=null}={}){
 const b=new Uint8Array(extension===null?165:170),d=new DataView(b.buffer);
 b.set(decodePubkey(who),32);d.setBigUint64(64,amount,true);b[108]=1;
 if(native)d.setUint32(109,1,true);
 if(authority){d.setUint32(129,1,true);b.set(decodePubkey(authority),133);}
 if(extension!==null){b[165]=2;d.setUint16(166,extension,true);}
 const pubkey='111111111111111111111111111111'+('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[Math.floor(testTokenAccountNo/58)%58])+('123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'[testTokenAccountNo++%58]);
 return {pubkey,account:{owner:program,lamports:2039280,data:[Buffer.from(b).toString('base64'),'base64']}};
}
test('base64 verifies ownership, zero balance, native status and close authority',()=>{
 assert.deepEqual(countBinary([binaryWallet(),binaryWallet({amount:1n}),binaryWallet({native:true}),binaryWallet({authority:other}),binaryWallet({authority:owner}),binaryWallet({who:other})],owner,spl),{lamports:4078560,accounts:2});
 assert.deepEqual(countBinary([binaryWallet({program:t22,extension:7}),binaryWallet({program:t22,extension:2}),binaryWallet({program:t22})],owner,t22),{lamports:4078560,accounts:2});
});
test('unsupported RPC uses indexed candidates verified on-chain; 429 does not use another path',async()=>{
 const calls=[];const rpc=async(method,params)=>{calls.push(method);if(method==='getTokenAccountsByOwner'||method==='getTokenAccountsByOwnerV2')throw rpcFailure(method,400);if(method==='getTokenAccounts')return {token_accounts:[{owner,address:other,amount:0}]};return {value:[binaryWallet().account]};};
 assert.deepEqual(await readWallet(rpc,owner),{lamports:2039280,accounts:1});
 assert.deepEqual(calls,['getTokenAccountsByOwner','getTokenAccountsByOwnerV2','getTokenAccounts','getMultipleAccounts']);
 let n=0;await assert.rejects(readWallet(async(m)=>{n++;throw rpcFailure(m,429);},owner),/rate limited/);assert.equal(n,1);
});
function mockDB(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
 const bind=(sql,args)=>({async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}},async all(){return {results:db.prepare(sql).all(...args)}},async first(){return db.prepare(sql).get(...args)||null}});
 return {db,env:{DB:{prepare:sql=>({bind:(...args)=>bind(sql,args)}),batch:async xs=>{db.exec('BEGIN');try{for(const x of xs)await x.run();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}}}};
}
test('successful wallet persists even if next wallet hits RPC outage, then resumes without double counting',async()=>{
 const {db,env}=mockDB();db.prepare("INSERT INTO jobs(id,mint,target,status,selected,created) VALUES('test',?,2,'scanning',2,1)").run(owner);
 const add=db.prepare("INSERT INTO holders(job_id,owner) VALUES('test',?)");add.run(owner);add.run(other);
 let outage=true,firstCalls=0;
 const rpc=async(m,p)=>{if(m==='getMultipleAccounts')return {value:p[0].map(()=>({owner:'11111111111111111111111111111111',executable:false}))};
 if(p[0]===other&&outage)throw rpcFailure(m,429);
 if(p[0]===owner)firstCalls++;
 return {value:p[1].programId===spl?[binaryWallet({who:p[0]})]:[]};};
 const job=()=>db.prepare("SELECT * FROM jobs WHERE id='test'").get();
 await assert.rejects(scanGroup(env,job(),rpc),/rate limited/);assert.equal(job().scanned,1);assert.equal(job().lamports,2039280);
 outage=false;await scanGroup(env,job(),rpc);assert.equal(job().scanned,2);assert.equal(job().lamports,4078560);assert.equal(firstCalls,2);
});
import {malformedRpc,adminJob} from './worker.mjs';
test('malformed owner response falls back to on-chain verified index; unrelated malformed response can be isolated during wallet processing',async()=>{
 const calls=[];const rpc=async(method)=>{calls.push(method);if(method==='getTokenAccountsByOwner'||method==='getTokenAccountsByOwnerV2')throw malformedRpc(method);if(method==='getTokenAccounts')return {token_accounts:[{owner,address:other,amount:'0'}]};return {value:[binaryWallet().account]};};
 assert.deepEqual(await readWallet(rpc,owner),{lamports:2039280,accounts:1});
 assert.deepEqual(calls,['getTokenAccountsByOwner','getTokenAccountsByOwnerV2','getTokenAccounts','getMultipleAccounts']);
 assert.equal(malformedRpc('getTokenAccounts').kind,'malformed');
});
test('admin status distinguishes current lease, queue, retry, stale worker, and completed job',()=>{
 const t=1000000,job={id:'j',status:'scanning',selected:191,scanned:3,skipped:3,failed:0,lease_until:0,retry_count:0,lamports:0};
 assert.equal(adminJob(job,t).activity.phase,'waiting');
 assert.equal(adminJob(job,t,1).activity.phase,'queued');
 assert.equal(adminJob({...job,lease_until:t+170000},t).activity.phase,'running');
 assert.equal(adminJob({...job,lease_until:t+100000},t).activity.phase,'recovering');
 assert.equal(adminJob({...job,lease_until:t-5000,retry_count:1},t).activity.phase,'retrying');
 assert.equal(adminJob({...job,lease_until:t-5000},t).activity.lastActivity,t-5000);
 assert.equal(adminJob({...job,status:'paused'},t).activity.phase,'paused');
 assert.equal(adminJob({...job,status:'complete'},t).activity.phase,'complete');
 assert.equal(adminJob(job,t).activity.nextTick,1020000);
 assert.equal(publicJob(job).activity,undefined);
});
import {timeoutRpc,paginatedOwner} from './worker.mjs';
test('paginated RPC reads both response shapes, deduplicates and requires explicit terminal cursor',async()=>{
 let calls=[];const rows=[{...binaryWallet(),pubkey:other},{...binaryWallet(),pubkey:'11111111111111111111111111111114'}];
 const rpc=async(m,p,c)=>{calls.push({m,p,c});return p[2].paginationKey?{value:{accounts:rows,paginationKey:null}}:{value:[rows[0]],paginationKey:'next-page'};};
 assert.deepEqual(await paginatedOwner(rpc,owner,spl),{lamports:4078560,accounts:2});
 assert.equal(calls.length,2);assert.equal(calls[0].p[2].limit,100);assert.equal(calls[1].p[2].paginationKey,'next-page');
 await assert.rejects(paginatedOwner(async()=>({value:[]}),owner,spl),/Missing paginated/);
 await assert.rejects(paginatedOwner(async()=>({value:[],paginationKey:'repeat'}),owner,spl),/cursor repeated/);
});
test('the exact reported failure (invalid owner JSON then DAS timeout) defers one holder while subsequent holder scans and is not counted twice',async()=>{
 const {db,env}=mockDB();db.prepare("INSERT INTO jobs(id,mint,target,status,selected,created) VALUES('test',?,2,'scanning',2,1)").run(owner);
 const add=db.prepare("INSERT INTO holders(job_id,owner) VALUES('test',?)");add.run(owner);add.run(other);
 const calls=[];const rpc=async(m,p)=>{calls.push(m);if(m==='getMultipleAccounts')return {value:p[0].map(()=>({owner:'11111111111111111111111111111111',executable:false}))};
 if(m==='getTokenAccountsByOwner'&&p[0]===owner)throw malformedRpc(m);
 if(m==='getTokenAccountsByOwnerV2')throw rpcFailure(m,400);
 if(m==='getTokenAccounts'){assert.equal(p.limit,50);throw timeoutRpc(m);}
 return {value:p[1].programId===spl?[binaryWallet({who:p[0]})]:[]};};
 const job=()=>db.prepare("SELECT * FROM jobs WHERE id='test'").get(),status=o=>db.prepare("SELECT status FROM holders WHERE job_id='test' AND owner=?").get(o).status;
 await scanGroup(env,job(),rpc);assert.equal(status(owner),'retry1');assert.equal(status(other),'done');assert.equal(job().scanned,1);assert.equal(job().lamports,2039280);assert.equal(job().failed,0);
 await scanGroup(env,job(),rpc);assert.equal(status(owner),'retry2');
 await scanGroup(env,job(),rpc);assert.equal(status(owner),'failed');assert.equal(job().scanned,1);assert.equal(job().failed,1);assert.equal(job().lamports,2039280);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM wallet_cache').get().n,1);
});

import {discoverQualified,ensureV23Schema,refreshedMarket} from './worker.mjs';
test('standard owner query counts each account public key only once',async()=>{
 const row=binaryWallet();
 const rpc=async(m,p)=>({value:p[1].programId===spl?[row,row,row]:[]});
 assert.deepEqual(await readWallet(rpc,owner),{lamports:2039280,accounts:1});
});
test('new schema is additive and idempotent',async()=>{
 const {env,db}=mockDB();await ensureV23Schema(env);await ensureV23Schema(env);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('discovery_accounts','wallet_cache_v23')").get().n,2);
});
test('$50 filter sums distinct main-token accounts across pages, honors decimals and excludes dust before the cap',async()=>{
 const {env,db}=mockDB();
 const mint='11111111111111111111111111111115',c='11111111111111111111111111111116',d='11111111111111111111111111111117';
 db.prepare("INSERT INTO jobs(id,mint,target,status,created,market) VALUES('test',?,2,'discovering',1,?)").run(mint,JSON.stringify({holderFilter:{minimumUsd:50}}));
 const job=()=>db.prepare("SELECT * FROM jobs WHERE id='test'").get();
 const a1='11111111111111111111111111111121',a2='11111111111111111111111111111122',a3='11111111111111111111111111111123',a4='11111111111111111111111111111124';
 const t=(address,owner,amount)=>({address,owner,amount,mint});
 // 6 decimals, $2/token => qualification threshold 25,000,000 base units.
 const dust=t(a3,c,24999999),exact=t(a4,d,25000000),one=t(a1,owner,12000000),two=t(a2,owner,'13000000');
 const first=[one,dust]; // A short nonempty page must not terminate discovery.
 const rpc=async(m,p)=>m==='getAccountInfo'?{value:{owner:spl,data:{parsed:{type:'mint',info:{decimals:6}}}}}:{token_accounts:p.page===1?first:p.page===2?[one,two,exact]:[]};
 let quoteCalls=0;const quote=async()=>{quoteCalls++;return {name:'Test',tokenUsd:2,quotedAt:100,tokenPair:'p'};};
 await discoverQualified(env,job(),rpc,quote);assert.equal(job().status,'discovering');assert.equal(job().selected,0);
 await discoverQualified(env,job(),rpc,quote);assert.equal(job().status,'discovering');assert.equal(job().selected,2);
 await discoverQualified(env,job(),rpc,quote);assert.equal(job().status,'scanning');assert.equal(job().selected,2);assert.equal(quoteCalls,1);
 assert.deepEqual(db.prepare('SELECT owner FROM holders ORDER BY owner').all().map(x=>x.owner),[owner,d].sort());
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM discovery_accounts').get().n,4);
 assert.equal(publicJob(job()).holderFilter.minimumUsd,50);
 assert.deepEqual(publicJob(job()).discovery,{tokenAccounts:4,uniqueOwners:3,qualifiedOwners:2,minimumUsd:50,complete:true,pages:3});
 const latest=await refreshedMarket(job(),async()=>({tokenUsd:3,quotedAt:200}));assert.equal(latest.tokenUsd,3);assert.equal(latest.holderFilter.tokenUsd,2);assert.equal(latest.discovery.uniqueOwners,3);
});
test('missing quote pauses rather than scanning unfiltered and does not discover holders',async()=>{
 const {env,db}=mockDB();db.prepare("INSERT INTO jobs(id,mint,target,status,created,market) VALUES('test',?,10,'discovering',1,?)").run(owner,JSON.stringify({holderFilter:{minimumUsd:50}}));
 const job=db.prepare("SELECT * FROM jobs WHERE id='test'").get();let calls=0;
 const rpc=async()=>{calls++;return {value:{owner:spl,data:{parsed:{type:'mint',info:{decimals:9}}}}};};
 await assert.rejects(discoverQualified(env,job,rpc,async()=>null),e=>e.kind==='system'&&/\$50/.test(e.message));assert.equal(calls,1);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM holders').get().n,0);
});
test('filtered job never reuses legacy wallet recovery cache',async()=>{
 const {env,db}=mockDB();const filter=JSON.stringify({holderFilter:{minimumUsd:50,tokenUsd:1,decimals:6}});
 db.prepare("INSERT INTO jobs(id,mint,target,status,selected,created,market) VALUES('test',?,1,'scanning',1,1,?)").run(owner,filter);
 db.prepare("INSERT INTO holders(job_id,owner) VALUES('test',?)").run(owner);
 db.prepare('INSERT INTO wallet_cache VALUES (?,?,?,?)').run(owner,111000000000,59004,Date.now());
 const rpc=async(m,p)=>m==='getMultipleAccounts'?{value:[{owner:'11111111111111111111111111111111',executable:false}]}:{value:p[1].programId===spl?[binaryWallet()]:[]};
 await scanGroup(env,db.prepare("SELECT * FROM jobs WHERE id='test'").get(),rpc);
 assert.equal(db.prepare("SELECT lamports FROM jobs WHERE id='test'").get().lamports,2039280);assert.equal(db.prepare('SELECT accounts FROM wallet_cache_v23').get().accounts,1);
});

import {market} from './worker.mjs';
const wsol='So11111111111111111111111111111111111111112',usdc='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',project='ASTYqeaoK83Zs1pTFEXZUB6BM8cG8YLTsN852NUkt7ZR';
const pair=(base,quote,priceUsd,priceNative,liquidity,pairAddress)=>({chainId:'solana',baseToken:{address:base,symbol:base===project?'ASTY':base===wsol?'SOL':'USDC'},quoteToken:{address:quote,symbol:quote===project?'ASTY':quote===wsol?'SOL':'USDC'},priceUsd,priceNative,liquidity:{usd:liquidity},pairAddress});
const providers=(dex,gecko)=>async url=>({ok:!url.includes('dexscreener')||dex!==null,json:async()=>url.includes('dexscreener')?dex:gecko||{data:[]}});
test('prefers deepest liquid direct SOL pool, including reversed base/quote orientation',async()=>{
 const rows=[pair(project,usdc,0.02,0.02,100000,'usdc'),pair(project,wsol,0.02,0.0002,10000,'shallow'),pair(wsol,project,100,10000,50000,'reverse'),pair(project,wsol,500,5,999,'tiny'),pair(wsol,usdc,100,100,1000000,'sol-usdc')];
 const q=await market(project,providers(rows));
 assert.equal(q.tokenPair,'reverse');assert.equal(q.tokenSol,0.0001);assert.equal(q.tokenUsd,0.01);assert.equal(q.solUsd,100);assert.equal(q.symbol,'ASTY');assert.equal(q.pricingPairType,'SOL');
 const r=publicJob({lamports:1500000000,market:JSON.stringify(q)});assert.equal(r.equivalent,15000);
});
test('uses correct quote-side USD price when direct SOL pool is not eligible',async()=>{
 const q=await market(project,providers([pair(project,wsol,0.01,0.0001,999,'tiny'),pair(usdc,project,1,100,10000,'reverse-usdc'),pair(wsol,usdc,100,100,100000,'sol')]));
 assert.equal(q.tokenUsd,0.01);assert.equal(q.tokenPair,'reverse-usdc');assert.equal(q.pricingPairType,'USDC');
});
test('GeckoTerminal fallback reads project token as quote side and SOL ratio when DexScreener fails',async()=>{
 const pool=(base,quote,attrs)=>({attributes:attrs,relationships:{base_token:{data:{id:'solana_'+base}},quote_token:{data:{id:'solana_'+quote}}}});
 const data=[pool(wsol,project,{address:'gt-asty',reserve_in_usd:'8000',base_token_price_usd:'100',quote_token_price_usd:'0.01',base_token_price_quote_token:'10000'}),pool(wsol,usdc,{address:'gt-sol',reserve_in_usd:'1000000',base_token_price_usd:'100',quote_token_price_usd:'1',base_token_price_quote_token:'100'})];
 const q=await market(project,providers(null,{data,included:[{type:'token',id:'solana_'+project,attributes:{symbol:'ASTY',name:'ArbStrategy'}}]}));
 assert.equal(q.tokenPair,'gt-asty');assert.equal(q.tokenUsd,0.01);assert.equal(q.tokenSol,0.0001);assert.equal(q.source,'GeckoTerminal');assert.equal(q.name,'ArbStrategy');
});
test('no eligible pool yields no usable project price and no fabricated token equivalent',async()=>{
 const q=await market(project,providers([pair(project,wsol,0,0,5000,'invalid'),pair(wsol,usdc,100,100,100000,'sol')]));
 assert.equal(q.tokenUsd,null);assert.equal(q.tokenSol,null);assert.equal(publicJob({lamports:1000000000,market:JSON.stringify(q)}).equivalent,null);
 assert.equal(await market(project,providers(null)),null);
});

test('$25 filter counts accounts separately from deduplicated holders, selects qualified owners before cap',async()=>{
 const {env,db}=mockDB(),mint='11111111111111111111111111111115',c='11111111111111111111111111111116',d='11111111111111111111111111111117';
 db.prepare("INSERT INTO jobs(id,mint,target,status,created,market) VALUES('test',?,1,'discovering',1,?)").run(mint,JSON.stringify({holderFilter:{minimumUsd:25}}));
 const job=()=>db.prepare("SELECT * FROM jobs WHERE id='test'").get();
 const a1='11111111111111111111111111111121',a2='11111111111111111111111111111122',a3='11111111111111111111111111111123',a4='11111111111111111111111111111124';
 const t=(address,owner,amount)=>({address,owner,amount,mint});
 const rpc=async(method,p)=>method==='getAccountInfo'?{value:{owner:spl,data:{parsed:{type:'mint',info:{decimals:6}}}}}:{token_accounts:p.page===1?[t(a1,owner,7000000),t(a2,owner,5500000),t(a3,c,12499999),t(a4,d,12500000)]:[]};
 const quote=async()=>({tokenUsd:2,quotedAt:100});
 await discoverQualified(env,job(),rpc,quote);assert.equal(job().status,'discovering');assert.equal(publicJob(job()).discovery.complete,false);
 await discoverQualified(env,job(),rpc,quote);
 assert.equal(job().status,'scanning');assert.equal(job().selected,1);assert.equal(job().cap_hit,1);
 assert.deepEqual(publicJob(job()).discovery,{tokenAccounts:4,uniqueOwners:3,qualifiedOwners:2,minimumUsd:25,complete:true,pages:2});
 assert.equal(publicJob(job()).holderFilter.minimumUsd,25);
});

test('reported -32000 on an owner RPC falls back to paginated RPC and keeps a verified result',async()=>{
 const calls=[];const rpc=async(m,p)=>{
  calls.push(m);
  if(m==='getTokenAccountsByOwner')throw rpcFailure(m,0,-32000);
  if(m==='getTokenAccountsByOwnerV2')return {value:p[1].programId===spl?[binaryWallet()]:[],paginationKey:null};
  throw new Error('unexpected method');
 };
 assert.deepEqual(await readWallet(rpc,owner),{lamports:2039280,accounts:1});
 assert.deepEqual(calls,['getTokenAccountsByOwner','getTokenAccountsByOwnerV2','getTokenAccountsByOwnerV2']);
});
test('persistent -32000 defers only the affected wallet, scans others and never counts missing data as zero',async()=>{
 const {db,env}=mockDB();db.prepare("INSERT INTO jobs(id,mint,target,status,selected,created) VALUES('test',?,2,'scanning',2,1)").run(owner);
 const add=db.prepare("INSERT INTO holders(job_id,owner) VALUES('test',?)");add.run(owner);add.run(other);
 const rpc=async(m,p)=>{
  if(m==='getMultipleAccounts')return {value:p[0].map(()=>({owner:'11111111111111111111111111111111',executable:false}))};
  if(m==='getTokenAccounts'||p[0]===owner)throw rpcFailure(m,0,-32000);
  return {value:p[1].programId===spl?[binaryWallet({who:p[0]})]:[]};
 };
 const job=()=>db.prepare("SELECT * FROM jobs WHERE id='test'").get(),status=o=>db.prepare("SELECT status FROM holders WHERE job_id='test' AND owner=?").get(o).status;
 await scanGroup(env,job(),rpc);
 assert.equal(status(owner),'retry1');assert.equal(status(other),'done');assert.equal(job().scanned,1);assert.equal(job().lamports,2039280);assert.equal(job().retry_count,0);
 await scanGroup(env,job(),rpc);assert.equal(status(owner),'retry2');
 await scanGroup(env,job(),rpc);assert.equal(status(owner),'failed');assert.equal(job().failed,1);assert.equal(job().scanned,1);assert.equal(job().lamports,2039280);
});
test('rate/credit/auth hints in ambiguous upstream errors remain global and never use fallbacks',async()=>{
 for(const [msg,kind] of [['rate limit exceeded','temporary'],['out of credits','system'],['invalid API key','system']]){
  let calls=0;
  await assert.rejects(readWallet(async m=>{calls++;throw rpcFailure(m,0,-32000,msg)},owner),e=>e.kind===kind);
  assert.equal(calls,1);
 }
});
test('repeated terminal upstream errors pause rather than exhaust credits for all remaining wallets',async()=>{
 const {db,env}=mockDB();db.prepare("INSERT INTO jobs(id,mint,target,status,selected,created) VALUES('test',?,6,'scanning',6,1)").run(owner);
 const add=db.prepare("INSERT INTO holders(job_id,owner) VALUES('test',?)");for(const ch of ['2','3','4','5','6','7'])add.run('1'.repeat(31)+ch);
 const rpc=async(m,p)=>{if(m==='getMultipleAccounts')return {value:p[0].map(()=>({owner:'11111111111111111111111111111111',executable:false}))};throw rpcFailure(m,0,-32000);};
 const job=()=>db.prepare("SELECT * FROM jobs WHERE id='test'").get();
 await scanGroup(env,job(),rpc);
 assert.equal(job().status,'paused');assert.equal(job().retry_count,5);assert.equal(job().resume_phase,'scanning');assert.equal(job().failed,0);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM holders WHERE status='pending'").get().n,1);
});
