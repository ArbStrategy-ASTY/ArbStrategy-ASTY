/* ASTY Unlockr Community Scan: independent, read-only, administrator-triggered scanner. */
const SPL = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const T22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SYSTEM = '11111111111111111111111111111111';
const WSOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const LIMIT = 10000, PAGE_LIMIT = 1000, MAX_PAGES = 80, CACHE_MS = 6*3600000, VERSION = '2.3.3', MIN_HOLDER_USD = 25;
const ALLOWED = new Set(['https://arbstrategy.net','https://www.arbstrategy.net','https://arbstrategy-asty.github.io']);
const keyRE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const uuidRE = /^[a-f0-9-]{36}$/;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const q = (env,s,...a) => env.DB.prepare(s).bind(...a);
const now = () => Date.now();
const safeText = (s,n=70)=>String(s||'').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,n);
const validPrice = n => Number.isFinite(n) && n>0;
const jobMarket = j => j.market?JSON.parse(j.market):null;
const holderFilter = j => jobMarket(j)?.holderFilter||null;
const filteredJob = j => [25,50].includes(holderFilter(j)?.minimumUsd);
async function ensureV23Schema(env){
 await env.DB.batch([
  q(env,'CREATE TABLE IF NOT EXISTS discovery_accounts (job_id TEXT NOT NULL, address TEXT NOT NULL, owner TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY(job_id,address), FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE)'),
  q(env,'CREATE INDEX IF NOT EXISTS discovery_accounts_owner ON discovery_accounts(job_id,owner)'),
  q(env,'CREATE TABLE IF NOT EXISTS wallet_cache_v23 (owner TEXT PRIMARY KEY, lamports INTEGER NOT NULL, accounts INTEGER NOT NULL, scanned_at INTEGER NOT NULL)')
 ]);
}
async function refreshedMarket(j,lookup=market){
 const previous=jobMarket(j),fresh=await lookup(j.mint);
 if(!validPrice(fresh?.tokenUsd))return previous;
 return filteredJob(j)?{...fresh,holderFilter:previous.holderFilter,discovery:previous.discovery||null}:fresh;
}
class BudgetError extends Error {}
class RpcError extends Error {
 constructor(message,kind='temporary'){super(message);this.kind=kind;}
}
function rpcFailure(method,status,code,providerMessage=''){
 const label = method==='getTokenAccounts'?'Helius DAS':method;
 const msg=String(providerMessage||'').toLowerCase();
 if(status===401||status===403||code===401||code===403||/unauthori[sz]ed|invalid api[- ]?key|forbidden|access denied/.test(msg))return new RpcError(label+' authorization/availability error ('+(status||code)+').','system');
 if(status===429||code===-32429||code===-32029||code===429||/rate limit|too many requests|request limit/.test(msg))return new RpcError(label+' rate limited. Retrying later.','temporary');
 if(status===402||code===402||/credit limit|out of credits|insufficient credits|quota exceeded|exceeded.*quota/.test(msg))return new RpcError(label+' credit limit reached.','system');
 if([400,413,422].includes(status)||[-32601,-32602,-32010,-32012].includes(code))return new RpcError(label+' unsupported/oversized wallet query ('+(status||code)+').','fallback');
 // -32000 is a generic upstream RPC error. Only inside a single-wallet read may
 // we try the existing bounded fallbacks; discovery/classification still retry globally.
 if(code===-32000&&!status)return new RpcError(label+' upstream error (-32000).','upstream');
 return new RpcError(label+' upstream error ('+(status||code||'invalid response')+').','temporary');
}
function timeoutRpc(method){return new RpcError(method+' network timeout.','timeout');}
function malformedRpc(method){
 // A malformed successful owner response can come from an oversized wallet. Use the indexed, on-chain-verified path, never on a rate limit or auth error.
 return new RpcError(method+' returned invalid JSON.',['getTokenAccountsByOwner','getTokenAccountsByOwnerV2'].includes(method)?'fallback':'malformed');
}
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
 let last=0,lastDAS=0;
 return async (method,params,cost=1,timeoutMs=12000)=>{
  if(!env.HELIUS_API_KEY)throw new RpcError('Helius not configured.','system');
  const das=method==='getTokenAccounts';
  await sleep(Math.max(0,350-(now()-last),das?650-(now()-lastDAS):0));
  await reserve(env,cost);last=now();if(das)lastDAS=last;
  let r;
  try{r=await fetch('https://mainnet.helius-rpc.com/?api-key='+encodeURIComponent(env.HELIUS_API_KEY),{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({jsonrpc:'2.0',id:crypto.randomUUID(),method,params}),signal:AbortSignal.timeout(Math.max(1000,Math.min(timeoutMs,12000)))
  });}catch{throw timeoutRpc(method);}
  if(!r.ok)throw rpcFailure(method,r.status);
  let j;try{j=await r.json();}catch(e){if(e?.name==='AbortError'||e?.name==='TimeoutError')throw timeoutRpc(method);throw malformedRpc(method);}
  if(!j||typeof j!=='object'||Array.isArray(j))throw malformedRpc(method);
  if(j.error||j.result==null)throw rpcFailure(method,0,Number(j.error?.code)||0,j.error?.message);
  return j.result;
 };
}
function decodePubkey(s){
 let n=0n;for(const c of s){const i='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'.indexOf(c);if(i<0)throw new Error('Invalid public key');n=n*58n+BigInt(i);}
 const a=new Uint8Array(32);for(let i=31;i>=0;i--){a[i]=Number(n&255n);n>>=8n;}
 if(n)throw new Error('Invalid public key');return a;
}
function equalBytes(a,b){return a.length===b.length&&a.every((v,i)=>v===b[i]);}
function bytes64(v){if(!Array.isArray(v)||v[1]!=='base64'||typeof v[0]!=='string')throw new Error('Missing binary data');return Uint8Array.from(atob(v[0]),c=>c.charCodeAt(0));}
function countBinary(items,owner,program){
 const pub=decodePubkey(owner);let lamports=0,accounts=0;const seen=new Set();
 for(const {account,pubkey} of items){
  if(!account||account.owner!==program)continue;
  if(!keyRE.test(pubkey))throw new Error('Missing token account public key');
  if(seen.has(pubkey))continue;
  seen.add(pubkey);
  const bytes=bytes64(account.data),d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(bytes.length<165)throw new Error('Truncated token account');
  if(program===SPL&&bytes.length!==165)continue;
  if(!equalBytes(bytes.subarray(32,64),pub)||d.getBigUint64(64,true)!==0n||![1,2].includes(bytes[108])||d.getUint32(109,true)!==0)continue;
  const auth=d.getUint32(129,true);if(auth!==0&&(auth!==1||!equalBytes(bytes.subarray(133,165),pub)))continue;
  // Token-2022: only classic layout or account type 2 with ImmutableOwner TLV.
  if(program===T22&&bytes.length>165){
   if(bytes[165]!==2)continue;
   let off=166,valid=true;
   while(off<bytes.length){
    if(bytes.subarray(off).every(x=>x===0))break;
    if(off+4>bytes.length){valid=false;break;}
    const type=d.getUint16(off,true),len=d.getUint16(off+2,true);off+=4;
    if(type!==7||len!==0||off+len>bytes.length){valid=false;break;}
    off+=len;
   }
   if(!valid)continue;
  }
  if(!Number.isSafeInteger(account.lamports)||account.lamports<=0)continue;
  lamports+=account.lamports;accounts++;
 }
 return {lamports,accounts};
}
async function ownerAccounts(rpc,owner,program){
 const label=program===SPL?'SPL':'Token-2022';
 try{
  const a=await rpc('getTokenAccountsByOwner',[owner,{programId:program},{encoding:'base64',commitment:'finalized'}]);
  if(!Array.isArray(a.value))throw new RpcError('Missing '+label+' token account response.','fallback');
  return countBinary(a.value,owner,program);
 }catch(e){
  if(e instanceof BudgetError)throw e;
  if(e instanceof RpcError)throw new RpcError(label+': '+e.message,e.kind);
  throw new RpcError(label+' returned incomplete binary account data.','fallback');
 }
}
// A wallet-local failure must not block other holder addresses. Neither auth, quota nor
// rate-limit problems are bypassed: those still pause/retry the entire job.
const localFailure=e=>e instanceof RpcError&&['fallback','wallet','timeout','malformed','upstream'].includes(e.kind);
async function paginatedOwner(rpc,owner,program){
 // Helius SDK's cursor-paginated RPC method; its direct and context response formats
 // both carry explicit paginationKey. Count unique verified account public keys only.
 let cursor=null,lamports=0,accounts=0;const seen=new Set(),cursors=new Set();
 for(let page=0;page<100;page++){
  const config={encoding:'base64',commitment:'finalized',limit:100,withContext:false};
  if(cursor)config.paginationKey=cursor;
  const r=await rpc('getTokenAccountsByOwnerV2',[owner,{programId:program},config],10);
  const pageData=Array.isArray(r.value)?{accounts:r.value,paginationKey:r.paginationKey}:r.value;
  if(!pageData||!Array.isArray(pageData.accounts)||!Object.hasOwn(pageData,'paginationKey')||pageData.paginationKey===undefined)throw new RpcError('Missing paginated RPC data.','fallback');
  const fresh=[];
  for(const item of pageData.accounts){if(!keyRE.test(item?.pubkey)||!item.account)throw new RpcError('Invalid paginated account data.','fallback');if(!seen.has(item.pubkey)){seen.add(item.pubkey);fresh.push(item);}}
  let result;try{result=countBinary(fresh,owner,program);}catch{throw new RpcError('Incomplete paginated account data.','fallback');}
  lamports+=result.lamports;accounts+=result.accounts;
  const next=pageData.paginationKey;
  if(next===null)return {lamports,accounts};
  if(typeof next!=='string'||!next||cursors.has(next))throw new RpcError('Pagination cursor repeated or invalid.','fallback');
  cursors.add(next);cursor=next;
 }
 throw new RpcError('Wallet exceeds paginated RPC safety limit.','wallet');
}
async function indexedWallet(rpc,owner){
 // Smaller DAS pages and smaller on-chain verification responses. Never sum indexed
 // balances as recovered SOL: still check the real account owner, data and lamports.
 const ids=new Set(),seenPages=new Set(),limit=50;
 for(let page=1;page<=100;page++){
  const a=await rpc('getTokenAccounts',{owner,page,limit,options:{showZeroBalance:true}},10);
  if(!Array.isArray(a.token_accounts))throw new RpcError('DAS returned incomplete wallet account data.','wallet');
  const sig=a.token_accounts.map(x=>x.address).join(',');
  if(a.token_accounts.length&&seenPages.has(sig))throw new RpcError('DAS returned a repeated page.','wallet');
  seenPages.add(sig);
  for(const x of a.token_accounts)if(x.owner===owner&&(x.amount===0||x.amount==='0')&&keyRE.test(x.address))ids.add(x.address);
  if(a.token_accounts.length<limit)break;
  if(page===100)throw new RpcError('Wallet exceeds indexed pagination limit.','wallet');
 }
 const keys=[...ids];let lamports=0,accounts=0;
 for(let i=0;i<keys.length;i+=30){
  const part=keys.slice(i,i+30),r=await rpc('getMultipleAccounts',[part,{encoding:'base64',commitment:'finalized'}]);
  if(!Array.isArray(r.value)||r.value.length!==part.length)throw new RpcError('Incomplete indexed account verification.','wallet');
  const rows=r.value.map((account,i)=>({account,pubkey:part[i]}));
  const a=countBinary(rows,owner,SPL),b=countBinary(rows,owner,T22);
  lamports+=a.lamports+b.lamports;accounts+=a.accounts+b.accounts;
 }
 return {lamports,accounts};
}
async function readWallet(baseRpc,owner,{deadline=now()+45000,retry=false}={}){
 const rpc=async(method,params,cost=1)=>{const left=deadline-now();if(left<1200)throw new RpcError('Wallet reached scan time limit.','wallet');return baseRpc(method,params,cost,Math.min(12000,left));};
 let firstError;
 if(!retry){
  try{const a=await ownerAccounts(rpc,owner,SPL),b=await ownerAccounts(rpc,owner,T22);return {lamports:a.lamports+b.lamports,accounts:a.accounts+b.accounts};}
  catch(e){if(!localFailure(e))throw e;firstError=e;}
 }
 try{const a=await paginatedOwner(rpc,owner,SPL),b=await paginatedOwner(rpc,owner,T22);return {lamports:a.lamports+b.lamports,accounts:a.accounts+b.accounts};}
 catch(e){if(!localFailure(e))throw e;firstError=e;}
 try{return await indexedWallet(rpc,owner);}
 catch(e){if(e instanceof BudgetError||e instanceof RpcError&&!localFailure(e))throw e;throw new RpcError('Wallet deferred: '+(e instanceof RpcError?e.message:'incomplete account verification')+(firstError?' (paged fallback attempted).':'.'),e?.kind==='upstream'?'upstream':'wallet');}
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
// Both pool orientations are valid. Ratios are normalized as quote tokens per base token.
const positiveNumber = n => validPrice(Number(n))?Number(n):null;
const poolUsd = (p,mint) => p.base===mint?p.baseUsd:p.quote===mint?p.quoteUsd:null;
const poolOther = (p,mint) => p.base===mint?p.quote:p.quote===mint?p.base:null;
const poolIdentity = (p,mint) => p.base===mint?p.baseIdentity:p.quoteIdentity;
function dexPool(p){
 if(p?.chainId!=='solana')return null;
 const ratio=positiveNumber(p.priceNative),baseUsd=positiveNumber(p.priceUsd);
 return {base:p.baseToken?.address,quote:p.quoteToken?.address,baseIdentity:p.baseToken,quoteIdentity:p.quoteToken,
  ratio,baseUsd,quoteUsd:positiveNumber(baseUsd&&ratio?baseUsd/ratio:null),
  liquidity:positiveNumber(p.liquidity?.usd),address:p.pairAddress,source:'DexScreener'};
}
function geckoPools(body){
 const tokens=new Map((body?.included||[]).filter(t=>t.type==='token').map(t=>[t.id,t.attributes]));
 return (Array.isArray(body?.data)?body.data:[]).map(p=>{
  const a=p.attributes||{},b=p.relationships?.base_token?.data?.id,q=p.relationships?.quote_token?.data?.id;
  if(!b?.startsWith('solana_')||!q?.startsWith('solana_'))return null;
  const baseUsd=positiveNumber(a.base_token_price_usd),quoteUsd=positiveNumber(a.quote_token_price_usd);
  const inverse=positiveNumber(a.quote_token_price_base_token);
  const ratio=positiveNumber(a.base_token_price_quote_token)||(inverse?positiveNumber(1/inverse):null);
  return {base:b.slice(7),quote:q.slice(7),baseIdentity:tokens.get(b),quoteIdentity:tokens.get(q),ratio,
   baseUsd:baseUsd||(quoteUsd&&ratio?positiveNumber(quoteUsd*ratio):null),quoteUsd:quoteUsd||(baseUsd&&ratio?positiveNumber(baseUsd/ratio):null),
   liquidity:positiveNumber(a.reserve_in_usd),address:a.address,source:'GeckoTerminal'};
 });
}
async function market(mint,fetcher=fetch){
 // Separate token and SOL queries avoid relying on the multi-token endpoint or the token's base orientation.
 const load=async(url,parse)=>{
  try{const r=await fetcher(url,{signal:AbortSignal.timeout(8000),headers:{Accept:'application/json'}});return r.ok?parse(await r.json()):[];}catch{return [];}
 };
 const dex=address=>load('https://api.dexscreener.com/token-pairs/v1/solana/'+address,body=>Array.isArray(body)?body.map(dexPool):[]);
 const gecko=address=>load('https://api.geckoterminal.com/api/v2/networks/solana/tokens/'+address+'/pools?include=base_token,quote_token',geckoPools);
 const rows=(await Promise.all([dex(mint),dex(WSOL),gecko(mint),gecko(WSOL)])).flat().filter(p=>p&&p.base&&p.quote&&p.base!==p.quote);
 const deep=rows.filter(p=>p.address&&p.liquidity>=1000);
 // Price SOL in USD independently, preferring liquid SOL/USDC markets and avoiding the project pair where possible.
 const solCandidates=deep.filter(p=>poolOther(p,WSOL)&&validPrice(poolUsd(p,WSOL)));
 const solRank=p=>poolOther(p,WSOL)===USDC?0:poolOther(p,WSOL)===mint?2:1;
 const solPair=solCandidates.sort((a,b)=>solRank(a)-solRank(b)||b.liquidity-a.liquidity)[0];
 const solUsd=solPair?poolUsd(solPair,WSOL):null;
 const rank=p=>poolOther(p,mint)===WSOL?0:poolOther(p,mint)===USDC?1:2;
 const quotes=deep.filter(p=>poolOther(p,mint)).map(p=>{
  const direct=poolOther(p,mint)===WSOL;
  const tokenSol=direct&&p.ratio?positiveNumber(p.base===mint?p.ratio:1/p.ratio):null;
  const usd=tokenSol&&solUsd?positiveNumber(tokenSol*solUsd):poolUsd(p,mint);
  return {p,tokenSol,usd};
 }).filter(x=>validPrice(x.usd)).sort((a,b)=>rank(a.p)-rank(b.p)||b.p.liquidity-a.p.liquidity);
 const selected=quotes[0],token=selected?.p;
 if(!token&&!solPair)return null;
 const identityPool=token||rows.find(p=>poolOther(p,mint));
 const identity=identityPool?poolIdentity(identityPool,mint):null;
 const tokenUsd=selected?.usd||null;
 const tokenSol=mint===WSOL?1:selected?.tokenSol||(tokenUsd&&solUsd?positiveNumber(tokenUsd/solUsd):null);
 return {symbol:safeText(identity?.symbol,22),name:safeText(identity?.name),tokenUsd,solUsd,tokenSol,
  tokenPair:token?.address||null,solPair:solPair?.address||null,tokenLiquidityUsd:token?.liquidity||null,
  pricingPairType:token?['SOL','USDC','other'][rank(token)]:null,quotedAt:now(),
  source:token?token.source:solPair?.source,solSource:solPair?.source||null};
}
function publicJob(j){
 const m=jobMarket(j),sol=j.lamports/1e9;
 const usd=validPrice(m?.solUsd)?sol*m.solUsd:null;
 const equivalent=validPrice(m?.tokenSol)?sol/m.tokenSol:usd!==null&&validPrice(m?.tokenUsd)?usd/m.tokenUsd:null;
 return {id:j.id,mint:j.mint,target:j.target,status:j.status,selected:j.selected,scanned:j.scanned,skipped:j.skipped,failed:j.failed,unprocessed:Math.max(0,j.selected-j.scanned-j.skipped-j.failed),positive:j.positive,accounts:j.accounts,sol,usd:Number.isFinite(usd)?usd:null,equivalent:Number.isFinite(equivalent)?equivalent:null,capHit:!!j.cap_hit,created:j.created,finished:j.finished,oldestScan:j.oldest_scan,published:!!j.published,market:m,holderFilter:m?.holderFilter||null,discovery:m?.discovery||null,
  scope:'Empty classic SPL and conservatively filtered Token-2022 accounts. Only currently existing system-owned addresses; no dust burning, no stake, no wSOL. Provider-order subset if cap reached. Address counts are not people.'};
}
function adminJob(j,serverTime=now(),queueAhead=0){
 const live=['discovering','scanning'].includes(j.status);
 const lease=Number(j.lease_until)||0;
 const leaseStart=lease>serverTime?lease-180000:0;
 // The lease is stored as the last batch-end timestamp on release (still <= now, hence unlocked).
 const lastActivity=leaseStart||lease||null;
 let phase=j.status;
 if(live){
  if(leaseStart)phase=serverTime-leaseStart<=75000?'running':'recovering';
  else if(queueAhead>0)phase='queued';
  else if(j.retry_count>0)phase='retrying';
  else phase='waiting';
 }
 return {...publicJob(j),message:j.message,activity:{phase,queueAhead,serverTime,lastActivity,leaseStart:leaseStart||null,retryCount:j.retry_count||0,nextTick:live&&!leaseStart&&queueAhead===0?Math.floor(serverTime/60000)*60000+60000:null}};
}
async function earlierJobs(env,j){
 if(!['discovering','scanning'].includes(j.status))return 0;
 const r=await q(env,"SELECT COUNT(*) AS n FROM jobs WHERE status IN ('discovering','scanning') AND (created<? OR (created=? AND id<?))",j.created,j.created,j.id).first();
 return r?.n||0;
}
// The project token balance is summed across distinct token accounts, BEFORE
// the holder cap and wallet recovery queries. Every page uses the same price snapshot.
// A missing market quote is not permission to scan unfiltered.
async function discoverQualified(env,j,rpc,lookup=market){
 let m=jobMarket(j),f=m.holderFilter;
 const minimum=f.minimumUsd; // This is fixed when the job is created, including older $50 jobs.
 if(j.page===1){
  const mint=await rpc('getAccountInfo',[j.mint,{encoding:'jsonParsed',commitment:'finalized'}]);
  const a=mint.value,decimals=a?.data?.parsed?.info?.decimals;
  if(![SPL,T22].includes(a?.owner)||a?.data?.parsed?.type!=='mint'||!Number.isInteger(decimals)||decimals<0||decimals>255){
   await q(env,"UPDATE jobs SET status='failed',finished=?,message='Address is not a supported token mint.' WHERE id=?",now(),j.id).run();return;
  }
  // Keep the first successfully persisted qualification price even if page 1 retries.
  if(!validPrice(f.tokenUsd)){
   const quote=await lookup(j.mint);
   if(!validPrice(quote?.tokenUsd))throw new RpcError('No reliable token USD price. The $'+minimum+' holder filter cannot be applied; retry when a price is available.','system');
   const minRaw=minimum/quote.tokenUsd*10**decimals;
   if(!Number.isFinite(minRaw)||minRaw<=0)throw new RpcError('Invalid token price or decimals for the $'+minimum+' holder filter.','system');
   f={minimumUsd:minimum,tokenUsd:quote.tokenUsd,decimals,quotedAt:quote.quotedAt||now(),pair:quote.tokenPair||null,source:quote.source||null,pairType:quote.pricingPairType||null};
   m={...quote,holderFilter:f};
   await q(env,'UPDATE jobs SET market=? WHERE id=?',JSON.stringify(m),j.id).run();
  }
 }
 if(!validPrice(f.tokenUsd)||!Number.isInteger(f.decimals))throw new RpcError('Missing $'+minimum+' filter price snapshot.','system');
 const minRaw=minimum/f.tokenUsd*10**f.decimals;
 if(!Number.isFinite(minRaw)||minRaw<=0)throw new RpcError('Invalid $'+minimum+' filter threshold.','system');
 const list=await rpc('getTokenAccounts',{mint:j.mint,page:j.page,limit:PAGE_LIMIT,displayOptions:{showZeroBalance:false}},10);
 if(!Array.isArray(list.token_accounts)||list.token_accounts.length>PAGE_LIMIT)throw new RpcError('Missing or oversized holder data.');
 const fresh=new Map();
 for(const a of list.token_accounts){
  const raw=typeof a.amount==='string'&&/^\d+$/.test(a.amount)?Number(a.amount):a.amount;
  if(!keyRE.test(a?.owner)||!keyRE.test(a?.address)||!Number.isFinite(raw)||!Number.isInteger(raw)||raw<0||a.mint&&a.mint!==j.mint)
   throw new RpcError('Invalid holder balance response; retry scheduled.');
  if(raw>0&&a.owner!==SYSTEM)fresh.set(a.address,{owner:a.owner,amount:raw});
 }
 const rows=[...fresh];
 // Four parameters per row; 20 rows stay below D1's 100-variable limit.
 const stmts=[];
 for(let i=0;i<rows.length;i+=20){
  const part=rows.slice(i,i+20);
  stmts.push(q(env,'INSERT OR IGNORE INTO discovery_accounts(job_id,address,owner,amount) VALUES '+part.map(()=>'(?,?,?,?)').join(','),...part.flatMap(([address,a])=>[j.id,address,a.owner,a.amount])));
 }
 if(stmts.length)await env.DB.batch(stmts);
 const stats=await q(env,'SELECT COUNT(*) AS owners,COALESCE(SUM(n),0) AS accounts,COALESCE(SUM(CASE WHEN balance>=? THEN 1 ELSE 0 END),0) AS eligible FROM (SELECT owner,COUNT(*) AS n,SUM(amount) AS balance FROM discovery_accounts WHERE job_id=? GROUP BY owner)',minRaw,j.id).first();
 const eligible=stats.eligible;
 // Helius's documented holder enumeration continues until an empty page, not merely a short page.
 const complete=list.token_accounts.length===0,done=complete||j.page>=MAX_PAGES;
 m={...m,discovery:{tokenAccounts:stats.accounts,uniqueOwners:stats.owners,qualifiedOwners:eligible,minimumUsd:minimum,complete,pages:j.page}};
 if(!done){
  await q(env,'UPDATE jobs SET page=page+1,selected=?,market=?,retry_count=0,message=NULL WHERE id=?',Math.min(eligible,j.target),JSON.stringify(m),j.id).run();return;
 }
 const selected=Math.min(eligible,j.target),limited=eligible>j.target||!complete;
 const final=[
  q(env,'INSERT OR IGNORE INTO holders(job_id,owner) SELECT ?,owner FROM discovery_accounts WHERE job_id=? GROUP BY owner HAVING SUM(amount)>=? ORDER BY MIN(rowid) LIMIT ?',j.id,j.id,minRaw,j.target),
  q(env,'UPDATE jobs SET page=page+1,selected=?,cap_hit=?,status=?,finished=?,retry_count=0,market=?,message=? WHERE id=?',selected,limited?1:0,selected?'scanning':'complete',selected?null:now(),JSON.stringify(m),selected?null:'No discovered holder address meets the $'+minimum+' token holding minimum.',j.id)
 ];
 await env.DB.batch(final);
}
async function discover(env,j,rpc){
 if(filteredJob(j))return discoverQualified(env,j,rpc);
 if(j.page===1){
  const mint=await rpc('getAccountInfo',[j.mint,{encoding:'jsonParsed',commitment:'finalized'}]);
  if(![SPL,T22].includes(mint.value?.owner)||mint.value?.data?.parsed?.type!=='mint'){
   await q(env,"UPDATE jobs SET status='failed',finished=?,message='Address is not a supported token mint.' WHERE id=?",now(),j.id).run();return;
  }
 }
 if(j.page===1){const m=await market(j.mint);if(m)await q(env,'UPDATE jobs SET market=? WHERE id=?',JSON.stringify(m),j.id).run();}
 const list=await rpc('getTokenAccounts',{mint:j.mint,page:j.page,limit:PAGE_LIMIT,options:{showZeroBalance:false}},10);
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
async function scanGroup(env,j,rpc,started=now()){
 const rows=(await q(env,"SELECT owner,status FROM holders WHERE job_id=? AND status IN ('pending','retry1','retry2') ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'retry1' THEN 1 ELSE 2 END,rowid LIMIT 8",j.id).all()).results;
 if(!rows.length){
  const m=await refreshedMarket(j);
  await q(env,"UPDATE jobs SET status=CASE WHEN scanned=0 THEN 'failed' WHEN failed>0 THEN 'partial' ELSE 'complete' END, finished=?,market=COALESCE(?,market),message=CASE WHEN scanned=0 THEN 'No eligible wallets completed.' WHEN failed>0 THEN 'Some wallets failed; only successful scans are included.' ELSE NULL END WHERE id=?",now(),m?JSON.stringify(m):null,j.id).run();
  return;
 }
 const addresses=rows.map(r=>r.owner);
 const states=await rpc('getMultipleAccounts',[addresses,{encoding:'base64',commitment:'finalized',dataSlice:{offset:0,length:0}}]);
 if(!Array.isArray(states.value)||states.value.length!==rows.length)throw new RpcError('Missing wallet classification.');
 for(let i=0;i<rows.length;i++){
  if(now()-started>40000)break;
  const {owner,status}=rows[i],info=states.value[i];
  if(!info||info.executable||info.owner!==SYSTEM){
   await env.DB.batch([q(env,"UPDATE holders SET status='skipped' WHERE job_id=? AND owner=?",j.id,owner),q(env,'UPDATE jobs SET skipped=skipped+1,retry_count=0,message=NULL WHERE id=?',j.id)]);continue;
  }
  const cache=filteredJob(j)?'wallet_cache_v23':'wallet_cache';
  let x=await q(env,'SELECT lamports,accounts,scanned_at FROM '+cache+' WHERE owner=? AND scanned_at>?',owner,now()-CACHE_MS).first();
  const changes=[];
  if(!x){
   try{
    const a=await readWallet(rpc,owner,{deadline:Math.min(started+55000,now()+35000),retry:status!=='pending'});
    x={...a,scanned_at:now()};
    changes.push(q(env,'INSERT INTO '+cache+'(owner,lamports,accounts,scanned_at) VALUES (?,?,?,?) ON CONFLICT(owner) DO UPDATE SET lamports=excluded.lamports,accounts=excluded.accounts,scanned_at=excluded.scanned_at',owner,x.lamports,x.accounts,x.scanned_at));
   }catch(e){
    // Outages pause/retry the job without throwing away already committed wallets.
    if(!localFailure(e))throw e;
    const next=status==='pending'?'retry1':status==='retry1'?'retry2':'failed';
    const upstream=e.kind==='upstream';
    await env.DB.batch([q(env,'UPDATE holders SET status=? WHERE job_id=? AND owner=?',next,j.id,owner),q(env,'UPDATE jobs SET failed=failed+?,retry_count=CASE WHEN ?=1 THEN retry_count+1 ELSE 0 END,message=? WHERE id=?',next==='failed'?1:0,upstream?1:0,(next==='failed'?'Wallet unresolved after 3 attempts. ':'Wallet deferred; other holders continue. ')+e.message,j.id)]);
    // Stop only after repeated consecutive terminal upstream errors, not for one problematic wallet.
    // Success or a non-upstream local failure resets the streak. Avoid spending the entire budget in an outage.
    if(upstream){
     const current=await q(env,'SELECT retry_count FROM jobs WHERE id=?',j.id).first();
     if(current.retry_count>=5){
      await q(env,"UPDATE jobs SET status='paused',resume_phase='scanning',message='Repeated upstream errors across wallet requests; paused to protect scan credits. Resume when Helius recovers.' WHERE id=?",j.id).run();return;
     }
    }
    continue;
   }
  }
  changes.push(q(env,"UPDATE holders SET status='done' WHERE job_id=? AND owner=?",j.id,owner));
  changes.push(q(env,'UPDATE jobs SET scanned=scanned+1,positive=positive+?,lamports=lamports+?,accounts=accounts+?,oldest_scan=CASE WHEN oldest_scan IS NULL THEN ? ELSE MIN(oldest_scan,?) END,retry_count=0,message=NULL WHERE id=?',x.lamports>0?1:0,x.lamports,x.accounts,x.scanned_at,x.scanned_at,j.id));
  await env.DB.batch(changes);
 }
}
async function run(env){
 const j=await q(env,"SELECT * FROM jobs WHERE status IN ('discovering','scanning') ORDER BY created,id LIMIT 1").first();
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
    await scanGroup(env,current,rpc,started);
   }
  }
 }catch(e){
  if(e instanceof BudgetError||(e instanceof RpcError&&e.kind==='system')){await q(env,"UPDATE jobs SET message=?,resume_phase=status,status='paused' WHERE id=?",e.message,j.id).run();}
  else{
   const n=(await q(env,'SELECT retry_count FROM jobs WHERE id=?',j.id).first()).retry_count+1;
   await q(env,"UPDATE jobs SET retry_count=?,message=?,resume_phase=status,status=CASE WHEN ?>=5 THEN 'paused' ELSE status END WHERE id=?",n,e instanceof RpcError?e.message:'Scan processing error; retry scheduled.',n,j.id).run();
  }
 }finally{await q(env,'UPDATE jobs SET lease_until=? WHERE id=?',now(),j.id).run();}
}
async function handle(req,env){
 const p=new URL(req.url).pathname.replace(/\/$/,'')||'/';
 const send=(v,s)=>response(req,v,s);
 if(req.method==='OPTIONS')return send(null,204);
 if(req.headers.get('Origin')&&!ALLOWED.has(req.headers.get('Origin')))return send({error:'Origin not allowed.'},403);
 if(req.method==='GET'&&p==='/health')return send({ok:true,version:VERSION});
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
  const serverTime=now(),active=rows.results.filter(j=>['discovering','scanning'].includes(j.status)).sort((a,b)=>a.created-b.created||a.id.localeCompare(b.id));
  return send({jobs:rows.results.map(j=>adminJob(j,serverTime,Math.max(0,active.findIndex(a=>a.id===j.id)))),credits:used?.used||0,creditCap:Math.min(900000,Math.max(1000,Number(env.MONTHLY_SCAN_CREDITS)||200000))});
 }
 if(req.method==='POST'&&p==='/admin/jobs'){
  if(Number(req.headers.get('Content-Length')||0)>4096)return send({error:'Request too large.'},413);
  const body=await req.json();const mint=String(body.mint||'').trim(),target=Number(body.limit);
  if(!keyRE.test(mint)||!Number.isInteger(target)||target<1||target>LIMIT)return send({error:'Enter a valid Solana mint and a limit of 1–10000.'},400);
  const active=await q(env,"SELECT COUNT(*) AS n FROM jobs WHERE status IN ('discovering','scanning','paused')").first();
  if(active.n>=3)return send({error:'Queue is full. Finish or cancel an existing scan.'},409);
  await ensureV23Schema(env);
  const id=crypto.randomUUID();await q(env,'INSERT INTO jobs(id,mint,target,created,market) VALUES (?,?,?,?,?)',id,mint,target,now(),JSON.stringify({holderFilter:{minimumUsd:MIN_HOLDER_USD}})).run();
  return send({id,status:'discovering'},201);
 }
 const match=p.match(/^\/admin\/jobs\/([a-f0-9-]{36})(?:\/(publish|resume|cancel|finish))?$/);
 if(!match)return send({error:'Not found.'},404);
 const [,id,action]=match,j=await q(env,'SELECT * FROM jobs WHERE id=?',id).first();
 if(!j)return send({error:'Scan not found.'},404);
 if(req.method==='GET'&&!action)return send(adminJob(j,now(),await earlierJobs(env,j)));
 if(req.method!=='POST')return send({error:'Method not allowed.'},405);
 if(action==='publish'&&['complete','partial'].includes(j.status)&&j.scanned>0){await q(env,'UPDATE jobs SET published=1 WHERE id=?',id).run();return send({ok:true,id});}
 if(action==='finish'&&j.status==='paused'&&j.scanned>0){const m=await refreshedMarket(j);await q(env,"UPDATE jobs SET status='partial',finished=?,market=?,message='Partial result; unprocessed addresses excluded.' WHERE id=? AND status='paused'",now(),m?JSON.stringify(m):null,id).run();return send({ok:true});}
 if(action==='resume'&&j.status==='paused'){await q(env,"UPDATE jobs SET status=COALESCE(resume_phase,'discovering'),retry_count=0,message=NULL,resume_phase=NULL WHERE id=?",id).run();return send({ok:true});}
 if(action==='cancel'&&['discovering','scanning','paused'].includes(j.status)){
  if(j.lease_until>now())return send({error:'Batch running. Retry shortly.'},409);
  // Cancellation is not a completed report.
  const changed=await q(env,"UPDATE jobs SET status='cancelled',finished=? WHERE id=? AND lease_until<=?",now(),id,now()).run();return changed.meta.changes?send({ok:true}):send({error:'Batch running. Retry shortly.'},409);
 }
 return send({error:'Action unavailable for this scan status.'},409);
}
export {countClosable,countBinary,decodePubkey,readWallet,scanGroup,run,rpcFailure,timeoutRpc,malformedRpc,paginatedOwner,publicJob,adminJob,discoverQualified,ensureV23Schema,refreshedMarket,market};
export default {
 async fetch(req,env){try{return await handle(req,env)}catch(e){return response(req,{error:'Request could not be completed.'},500)}},
 async scheduled(event,env,ctx){ctx.waitUntil(run(env));}
};
