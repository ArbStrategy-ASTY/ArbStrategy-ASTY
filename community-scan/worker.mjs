/* ASTY Unlockr Community Scan: independent, read-only, administrator-triggered scanner. */
const SPL = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const T22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM = '11111111111111111111111111111111';
const WSOL = 'So11111111111111111111111111111111111111112';
const LIMIT = 10000, PAGE_LIMIT = 1000, MAX_PAGES = 80, CACHE_MS = 6*3600000;
const ALLOWED = new Set(['https://arbstrategy.net','https://www.arbstrategy.net','https://arbstrategy-asty.github.io']);
const keyRE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const uuidRE = /^[a-f0-9-]{36}$/;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const q = (env,s,...a) => env.DB.prepare(s).bind(...a);
const now = () => Date.now();
const safeText = (s,n=70)=>String(s||'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,n);
const validPrice = n => Number.isFinite(n) && n>0;
class BudgetError extends Error {}
class RpcError extends Error {}
function response(request,data,status=200){
 const origin=request.headers.get('Origin');
 const h={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
 if(ALLOWED.has(origin)){h['Access-Control-Allow-Origin']=origin;h['Access-Control-Allow-Methods']='GET, POST, OPTIONS';h['Access-Control-Allow-Headers']='Authorization, Content-Type';}
 return new Response(status===204?null:JSON.stringify(data),{status,headers:h});
}
async function auth(req,env){
 if(!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length<24) return false;
 const supplied=req.headers.get('Authorization')||'';
 const a=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(supplied)));
 const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('Bearer '+env.ADMIN_TOKEN)));
 let diff=0; for(let i=0;i<a.length;i++)diff|=a[i]^b[i]; return diff===0;
}
async function reserve(env,cost){
 const cap=Math.min(900000,Math.max(1000,Number(env.MONTHLY_SCAN_CREDITS)||200000));
 const month=new Date().toISOString().slice(0,7);
 await q(env,'INSERT OR IGNORE INTO credit_meter(month,used) VALUES (?,0)',month).run();
 const r=await q(env,'UPDATE credit_meter SET used=used+? WHERE month=? AND used+?<=?',cost,month,cost,cap).run();
 if(!r.meta.changes) throw new BudgetError('Community Scan monthly budget reached. Existing reports remain available.');
}
function rpcClient(env){
 let last=0;
 return async (method,params,cost=1)=>{
  if(!env.HELIUS_API_KEY)throw new RpcError('Helius not configured.');
  await sleep(Math.max(0,250-(now()-last))); // Max 4 RPS from this isolated scanner.
  await reserve(env,cost);last=now();
  let r;
  try{r=await fetch('https://mainnet.helius-rpc.com/?api-key='+encodeURIComponent(env.HELIUS_API_KEY),{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',id:crypto.randomUUID(),method,params}),signal:AbortSignal.timeout(12000)
  });}catch{throw new RpcError('RPC timed out or unavailable.');}
  if(!r.ok)throw new RpcError('RPC returned HTTP '+r.status+'.');
  const j=await r.json();if(j.error||j.result==null)throw new RpcError('RPC returned an incomplete result.');
  return j.result;
 };
}
function countClosable(items,owner,program){
 let lamports=0,accounts=0;
 for(const {account} of items){
  const i=account?.data?.parsed?.info;
  if(account?.owner!==program||!i||i.owner!==owner||i.tokenAmount?.amount!=='0'||i.isNative!==false)continue;
  if(i.state!=='initialized'&&i.state!=='frozen')continue;
  if(i.closeAuthority&&i.closeAuthority!==owner)continue;
  // Conservative Token-2022 handling: skip unknown/restricted extensions entirely.
  if(program===T22&&(!Array.isArray(i.extensions)&&i.extensions!=null||Array.isArray(i.extensions)&&i.extensions.some(e=>e.extension!=='immutableOwner')))continue;
  const n=account.lamports;
  if(!Number.isSafeInteger(n)||n<=0)continue;
  lamports+=n;accounts++;
 }
 return {lamports,accounts};
}
async function market(mint){
 try{
  const res=await fetch('https://api.dexscreener.com/tokens/v1/solana/'+mint+','+WSOL,{signal:AbortSignal.timeout(8000)});
  if(!res.ok)return null;
  const pairs=await res.json();if(!Array.isArray(pairs))return null;
  const best=address=>pairs.filter(p=>p.chainId==='solana'&&p.baseToken?.address===address&&validPrice(Number(p.priceUsd))&&Number(p.liquidity?.usd)>=1000).sort((a,b)=>Number(b.liquidity.usd)-Number(a.liquidity.usd))[0];
  const token=best(mint),sol=best(WSOL);
  const identity=token||pairs.find(p=>p.chainId==='solana'&&p.baseToken?.address===mint);
  return {symbol:safeText(identity?.baseToken?.symbol,22),name:safeText(identity?.baseToken?.name),tokenUsd:token?Number(token.priceUsd):null,solUsd:sol?Number(sol.priceUsd):null,tokenPair:token?.pairAddress||null,solPair:sol?.pairAddress||null,quotedAt:now(),source:'DexScreener / highest-liquidity eligible base-token pair'};
 }catch{return null;}
}
function publicJob(j){
 const m=j.market?JSON.parse(j.market):null,sol=j.lamports/1e9;
 const usd=validPrice(m?.solUsd)?sol*m.solUsd:null;
 const equivalent=usd!==null&&validPrice(m?.tokenUsd)?usd/m.tokenUsd:null;
 return {id:j.id,mint:j.mint,target:j.target,status:j.status,selected:j.selected,scanned:j.scanned,skipped:j.skipped,failed:j.failed,unprocessed:Math.max(0,j.selected-j.scanned-j.skipped-j.failed),positive:j.positive,accounts:j.accounts,sol,usd:Number.isFinite(usd)?usd:null,equivalent:Number.isFinite(equivalent)?equivalent:null,capHit:!!j.cap_hit,created:j.created,finished:j.finished,oldestScan:j.oldest_scan,published:!!j.published,market:m,
  scope:'Empty classic SPL and conservatively filtered Token-2022 accounts. Only currently existing system-owned addresses; no dust burning, no stake, no wSOL. Provider-order subset if cap reached. Address counts are not people.'};
}
async function discover(env,j,rpc){
 if(j.page===1){
  const mint=await rpc('getAccountInfo',[j.mint,{encoding:'jsonParsed',commitment:'finalized'}]);
  if(![SPL,T22].includes(mint.value?.owner)||mint.value?.data?.parsed?.type!=='mint'){
   await q(env,"UPDATE jobs SET status='failed',finished=?,message='Address is not a supported token mint.' WHERE id=?",now(),j.id).run();return;
  }
 }
 const list=await rpc('getTokenAccounts',{mint:j.mint,page:j.page,limit:PAGE_LIMIT,displayOptions:{showZeroBalance:false}},10);
 if(!Array.isArray(list.token_accounts))throw new RpcError('Missing holder data.');
 const uniq=[...new Set(list.token_accounts.filter(a=>keyRE.test(a.owner)&&Number(a.amount)>0).map(a=>a.owner))].filter(o=>o!==SYSTEM);
 const statements=[];
 for(let i=0;i<uniq.length;i+=40){const part=uniq.slice(i,i+40);statements.push(q(env,'INSERT OR IGNORE INTO holders(job_id,owner) VALUES '+part.map(()=>'(?,?)').join(','),...part.flatMap(o=>[j.id,o])));}
 if(statements.length)await env.DB.batch(statements);
 await q(env,'DELETE FROM holders WHERE rowid IN (SELECT rowid FROM holders WHERE job_id=? ORDER BY rowid LIMIT -1 OFFSET ?)',j.id,j.target).run();
 const count=(await q(env,'SELECT COUNT(*) AS n FROM holders WHERE job_id=?',j.id).first()).n;
 const limited=count>=j.target||j.page>=MAX_PAGES;
 const done=limited||list.token_accounts.length<PAGE_LIMIT;
 await q(env,'UPDATE jobs SET page=page+1,selected=?,cap_hit=?,status=?,retry_count=0,message=NULL WHERE id=?',count,limited?1:0,done?'scanning':'discovering',j.id).run();
}
async function scanGroup(env,j,rpc){
 const rows=(await q(env,"SELECT owner FROM holders WHERE job_id=? AND status='pending' ORDER BY rowid LIMIT 16",j.id).all()).results;
 if(!rows.length){
  const m=await market(j.mint);
  await q(env,"UPDATE jobs SET status=CASE WHEN scanned=0 THEN 'failed' WHEN failed>0 THEN 'partial' ELSE 'complete' END, finished=?,market=?,message=CASE WHEN scanned=0 THEN 'No eligible wallets completed.' WHEN failed>0 THEN 'Some wallets failed; only successful scans are included.' ELSE NULL END WHERE id=?",now(),m?JSON.stringify(m):null,j.id).run();
  return;
 }
 const addresses=rows.map(r=>r.owner);
 const states=await rpc('getMultipleAccounts',[addresses,{encoding:'base64',commitment:'finalized',dataSlice:{offset:0,length:0}}]);
 if(!Array.isArray(states.value)||states.value.length!==rows.length)throw new RpcError('Missing wallet classification.');
 const changes=[];let scanned=0,skipped=0,failed=0,positive=0,accounts=0,lamports=0,oldest=Infinity;
 for(let i=0;i<rows.length;i++){
  const owner=rows[i].owner,info=states.value[i];
  if(!info||info.executable||info.owner!==SYSTEM){skipped++;changes.push(q(env,"UPDATE holders SET status='skipped' WHERE job_id=? AND owner=?",j.id,owner));continue;}
  let x=await q(env,'SELECT lamports,accounts,scanned_at FROM wallet_cache WHERE owner=? AND scanned_at>?',owner,now()-CACHE_MS).first();
  if(!x){
   try{
    const a=await rpc('getTokenAccountsByOwner',[owner,{programId:SPL},{encoding:'jsonParsed',commitment:'finalized'}]);
    const b=await rpc('getTokenAccountsByOwner',[owner,{programId:T22},{encoding:'jsonParsed',commitment:'finalized'}]);
    if(!Array.isArray(a.value)||!Array.isArray(b.value))throw new RpcError('Missing token account data.');
    const l=countClosable(a.value,owner,SPL),r=countClosable(b.value,owner,T22);
    x={lamports:l.lamports+r.lamports,accounts:l.accounts+r.accounts,scanned_at:now()};
    changes.push(q(env,'INSERT INTO wallet_cache(owner,lamports,accounts,scanned_at) VALUES (?,?,?,?) ON CONFLICT(owner) DO UPDATE SET lamports=excluded.lamports,accounts=excluded.accounts,scanned_at=excluded.scanned_at',owner,x.lamports,x.accounts,x.scanned_at));
   }catch(e){if(e instanceof BudgetError)throw e; // Retry the group on provider outage instead of recording a false zero.
    throw new RpcError('Wallet RPC incomplete; batch will retry.');
   }
  }
  scanned++;positive+=x.lamports>0?1:0;lamports+=x.lamports;accounts+=x.accounts;oldest=Math.min(oldest,x.scanned_at);
  changes.push(q(env,"UPDATE holders SET status='done' WHERE job_id=? AND owner=?",j.id,owner));
 }
 changes.push(q(env,'UPDATE jobs SET scanned=scanned+?,skipped=skipped+?,failed=failed+?,positive=positive+?,lamports=lamports+?,accounts=accounts+?,oldest_scan=CASE WHEN ? IS NULL THEN oldest_scan WHEN oldest_scan IS NULL THEN ? ELSE MIN(oldest_scan,?) END,retry_count=0,message=NULL WHERE id=?',scanned,skipped,failed,positive,lamports,accounts,oldest===Infinity?null:oldest,oldest===Infinity?null:oldest,oldest===Infinity?null:oldest,j.id));
 await env.DB.batch(changes);
}
async function run(env){
 const j=await q(env,"SELECT * FROM jobs WHERE status IN ('discovering','scanning') ORDER BY created LIMIT 1").first();
 if(!j||j.lease_until>now())return;
 const lock=await q(env,'UPDATE jobs SET lease_until=? WHERE id=? AND lease_until<=?',now()+180000,j.id,now()).run();
 if(!lock.meta.changes)return;
 const rpc=rpcClient(env),started=now();
 try{
  // One bounded unit per scheduled invocation. No dependency on an open browser.
  if(j.status==='discovering')await discover(env,j,rpc);
  else {
   for(let i=0;i<4&&now()-started<35000;i++){
    const current=await q(env,'SELECT * FROM jobs WHERE id=?',j.id).first();if(current.status!=='scanning')break;
    await scanGroup(env,current,rpc);
   }
  }
 }catch(e){
  if(e instanceof BudgetError){await q(env,"UPDATE jobs SET message=?,resume_phase=status,status='paused' WHERE id=?",e.message,j.id).run();}
  else{
   const n=(await q(env,'SELECT retry_count FROM jobs WHERE id=?',j.id).first()).retry_count+1;
   await q(env,"UPDATE jobs SET retry_count=?,message=?,resume_phase=status,status=CASE WHEN ?>=5 THEN 'paused' ELSE status END WHERE id=?",n,e instanceof RpcError?e.message:'Scan processing error; retry scheduled.',n,j.id).run();
  }
 }finally{await q(env,'UPDATE jobs SET lease_until=0 WHERE id=?',j.id).run();}
}
async function handle(req,env){
 const p=new URL(req.url).pathname.replace(/\/$/,'')||'/';
 const send=(v,s)=>response(req,v,s);
 if(req.method==='OPTIONS')return send(null,204);
 if(req.headers.get('Origin')&&!ALLOWED.has(req.headers.get('Origin')))return send({error:'Origin not allowed.'},403);
 if(req.method==='GET'&&p==='/health')return send({ok:true});
 if(req.method==='GET'&&p==='/reports'){
  const r=await q(env,"SELECT * FROM jobs WHERE published=1 AND status IN ('complete','partial') ORDER BY finished DESC LIMIT 50").all();return send({reports:r.results.map(publicJob)});
 }
 if(req.method==='GET'&&p.startsWith('/reports/')){
  const id=p.split('/')[2];if(!uuidRE.test(id))return send({error:'Invalid report.'},400);
  const j=await q(env,"SELECT * FROM jobs WHERE id=? AND published=1 AND status IN ('complete','partial')",id).first();return j?send(publicJob(j)):send({error:'Report not published.'},404);
 }
 if(!p.startsWith('/admin/'))return send({error:'Not found.'},404);
 if(!await auth(req,env))return send({error:'Team access required.'},401);
 if(req.method==='GET'&&p==='/admin/jobs'){
  const rows=await q(env,'SELECT * FROM jobs ORDER BY created DESC LIMIT 50').all();
  const used=await q(env,'SELECT used FROM credit_meter WHERE month=?',new Date().toISOString().slice(0,7)).first();
  return send({jobs:rows.results.map(j=>({...publicJob(j),message:j.message})),credits:used?.used||0,creditCap:Math.min(900000,Math.max(1000,Number(env.MONTHLY_SCAN_CREDITS)||200000))});
 }
 if(req.method==='POST'&&p==='/admin/jobs'){
  if(Number(req.headers.get('Content-Length')||0)>4096)return send({error:'Request too large.'},413);
  const body=await req.json();const mint=String(body.mint||'').trim(),target=Number(body.limit);
  if(!keyRE.test(mint)||!Number.isInteger(target)||target<1||target>LIMIT)return send({error:'Enter a valid Solana mint and a limit of 1–10000.'},400);
  const active=await q(env,"SELECT COUNT(*) AS n FROM jobs WHERE status IN ('discovering','scanning','paused')").first();
  if(active.n>=3)return send({error:'Queue is full. Finish or cancel an existing scan.'},409);
  const id=crypto.randomUUID();await q(env,'INSERT INTO jobs(id,mint,target,created) VALUES (?,?,?,?)',id,mint,target,now()).run();
  return send({id,status:'discovering'},201);
 }
 const match=p.match(/^\/admin\/jobs\/([a-f0-9-]{36})(?:\/(publish|resume|cancel|finish))?$/);
 if(!match)return send({error:'Not found.'},404);
 const [,id,action]=match,j=await q(env,'SELECT * FROM jobs WHERE id=?',id).first();
 if(!j)return send({error:'Scan not found.'},404);
 if(req.method==='GET'&&!action)return send({...publicJob(j),message:j.message});
 if(req.method!=='POST')return send({error:'Method not allowed.'},405);
 if(action==='publish'&&['complete','partial'].includes(j.status)&&j.scanned>0){await q(env,'UPDATE jobs SET published=1 WHERE id=?',id).run();return send({ok:true,id});}
 if(action==='finish'&&j.status==='paused'&&j.scanned>0){const m=await market(j.mint);await q(env,"UPDATE jobs SET status='partial',finished=?,market=?,message='Partial result; unprocessed addresses excluded.' WHERE id=? AND status='paused'",now(),m?JSON.stringify(m):null,id).run();return send({ok:true});}
 if(action==='resume'&&j.status==='paused'){await q(env,"UPDATE jobs SET status=COALESCE(resume_phase,'discovering'),retry_count=0,message=NULL,resume_phase=NULL WHERE id=?",id).run();return send({ok:true});}
 if(action==='cancel'&&['discovering','scanning','paused'].includes(j.status)){
  if(j.lease_until>now())return send({error:'Batch running. Retry shortly.'},409);
  // Cancellation is not a completed report.
  const changed=await q(env,"UPDATE jobs SET status='cancelled',finished=? WHERE id=? AND lease_until<=?",now(),id,now()).run();return changed.meta.changes?send({ok:true}):send({error:'Batch running. Retry shortly.'},409);
 }
 return send({error:'Action unavailable for this scan status.'},409);
}
export {countClosable,publicJob};
export default {
 async fetch(req,env){try{return await handle(req,env)}catch(e){return response(req,{error:'Request could not be completed.'},500)}},
 async scheduled(event,env,ctx){ctx.waitUntil(run(env));}
};
