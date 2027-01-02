// ASTY dashboard data: scheduled, shared GeckoTerminal snapshot; no live upstream requests from visitors.
const MINT = "ASTYqeaoK83Zs1pTFEXZUB6BM8cG8YLTsN852NUkt7ZR";
const DASHBOARD = "https://raw.githubusercontent.com/ArbStrategy-ASTY/ArbStrategy-ASTY/main/Dashboard.html";
const SCANNER = "https://asty-scanner-web.mail-timothy.workers.dev/api/feed?type=ALL";
const KEY = "dashboard_snapshot_v1";
const BATCH = 25;
const BOOTSTRAP = ["3UvhqPrMyf13qgRodARDi5oGJGoxHYb2ykZdCaa1TV8i","HeuivHLqCEmsgKhYhX1M6MGthEbtHrGmZdXQSCBVkstP","CSD1NpGwhnohByefBp73Jyk6u6ZCkwwDFDVqvmkDrfxE","DxMFG4kn8pxuf7AoKD1ffXjUhPpj4a8WAdgw87gyM2mj","HRGvwSDrybriojobfncKpDixHLGoTUsnkPHyHS4GDG8k","CoD6KLgnW2wKe2UtnNjSQk4RSS6fMU4P2vwKqsUxK9Bf","82dkYXk81td4A55KYX1QLs1XZqv4h2Sy1sPhZqdsjYia","7T6HixJyUfzSR88dhWC9tAjasXcdFyDrKmDtuzrXgt9j","B6fq1uNpMkyGANAQo5D9GJfMCkcaNewc6q8sWZAfWZ4M","8aXv2DDRG3k5N3ADTw37Di4ytHGJ3ZaS2tPp1f2EW5ZD","AysNR39xoqUzpEH8x6S5Atz56VgMeLzBBwJi4DDJTyAr","CRGcFA8f577F2BEZSmgohd4cuBTVsBpLjwqfVHrG8krE","3UapB8rB3T88Kac7CG3F44SKCa5xSBsKaJndbx8YrxWG","92RKFRJSctMAuw8Tym7cZgd2yjMcHeZ5hDUMdnZd54zV","Gec7ENkk9irtsmmwpwLHk1i4VntB4vFGRAe1ET3LeT3J","zXVT4QyzK4Eg8uofWPkpRBtxPi1p8KTWKXVxrdWumpA","iZXTZMMS51US5erGnviWfc8CNGx5QDDzp6DERH25EtW","YyQqyprEP7Ubs1euTGnM6mnLP4pLgkzurqAXG23EAza","7VY9PV9YPwzXbX8difVGbEBXPWKocDWpYbQzvgkfSAes","29eKi5ipMR9fLgkYpM91Xrab2LVBnUU75SYG8kCt1nis","HSXUmqyWwvUzfRxA1ukvaBZADJtS9PT5DLcP8aCzMpyi","CSiAzSiCMNGjLwYKRdhDUjNwz4obf3Q5ZnMQECnmxshV","2uNbRDLDeMizdJNEqKaapzAGJWVwa3uuJ3w4trVud4ZW","GyVyv2H2SB4fYaC7C6raWNSQqNhShdzNuSqQwG9uUUcE","RYztJXyPCmwUmfi7punwCf7q6FbxoJbRtBEodZ7j7GH","DfJsn7Ui6YBUC25kM5FoqrCYrqfRVCoSxpTeyEzWv4vT","DB2y2qb6tqxFU5ta6jLN95Q5A9FZtZQLKfLiKgUcs23E","2LMNrq1tUifKzsMDwqdjEXmqK98MvMPGaiBHuFnoLP2r","BMYhdJ1YFB6YVx1fBLDoU7ybudCj3JdxDeqJ9gv2YBfW","2ufiEWc5wF8gJB1a9YiPkFuLwrFn4Zgyma1kdQRakoAr","7tbbdGzFZpjrPmM7jQderyyv1x8Ebz1vhwqNhEW97osb","HAieGroddWr3NZpSZYqqm39w2aTUuknWNXxfF6vWNpaR","BBVxTUtaagQgG5AgmNSYS9Pqwidc7yAbRF6avt48iF2u","CFcyQpye4K4pyhVPoSAgj3BAqNoWpZCvHpNncXssy7qH","tDqqTi8tJds88AkxFvhjZTQK5iDtV5ZG9ZkNYxh23MG","7vokBhCtjrCCN9qgKB3WBgEKsHwTdjQ1wxniwjH1nwLd","3HhGsPNMtSg1dNV9SVSfzGCQLx3Zp5giAvYJdQuuNqU9","5zCsWjFoEQ7jGNaHNwBRvZq7RMqVh6vQhmiYv4NWkDZK","BqdoyTYoXpnAzRafoBQPrY4ubVSzYE42rxJzNJwoxmZP","BWFDr72tjXJsRdUyAfqghv6sGXgQr2zJ78KdeV3c74q1","ovoAqPXuN2bntfB3vTqsot62Gz7qx7FX3pPUr3sQazF","7Fr58kHKW85XiFgZ8WibumE7P5CLZFo4A8qsQxKNEWaE","4TgvcTKzq9zZR5znyak2y3tvaXg4q6hvKWEZgxesQqkx","5wpSZwUmdXy5kB96n7U24iFzvbSNEvFd4BvERhhqYjQY","2aWCx2qrYmjen1N8UW3eLBzNu7fCPqxjL9NKXqHGXPHc","2WRrdtnKKr2eq67o4ZK2VQv7dXu4Pm8iz6TMN8UXvhbV","4iHVvcWHNYFDPFySosAx1qGZoFsDN7gXHxKqUFnGq6oJ","4kWT67c13svR9EfxM4TGn8inNqFsXeuAWQhn8KBVajBs","7azMH8T3wt5JkvuSyGbbVTu4aZJoZC15xzewadjagCgj","5fEodJwZNUTwXbiTRKU2KPCc4Xr15fPKVmxbAph7yX7v","61HTuoKeWhEfscoBcd5zSNvmAyGpxdaUNMriLNnyyREz","8fBYS2Kq9f4Lm1SYdt4sdHRL27Ni8UcRMPtFNLdEcnAH","hPUFaUekbnWqmAaHDefho24jzVJhTVzdw7mTrcM1tbU","DdK87cRD7uzoUWc9JZNRNxPoLHXeAcGkfU2b49YTZrm3","DwZZHyqnzWEqNP4VuczHHwfJsni6xqo57TBm7SoeJ62u","BUwgt8sU1wXVqidrRgFLpPvBbtjPDh5RjXxiLerKu25Y","HvmNZyopYSwHRUXCUti4D6YANpfWscVLSQVv9nw2XYhx","9RwhwmPTJ2XUVBAsXmbaBvSBkBVuHocb5MMLRkibX4cZ","8Wga1KHZgpsPkQaqiRx5Yp2nV1u4mV1d4FBzbuVNN8Gh","m1e9swvUoggDm2zLXzrzKRrbVwmGEP8aQy7BQigFZgK","3PVPMEseLJxE6yyB5eBJ3qzRCzCGN6L9qa85stcZH4FM","BM9W33kccA1GCdbkuGoNDvJLTQW5xKbKwXht8sCXayc3","AiazXNe6ShtCbQHZbmpnkuuswVHFKh5rLZKeudzWU3aq","DitqC25rriaMeZyiQPeXLNgfxqRTZL2qxFHp3MHrxM6t","mwsmVXehTt2aFonhJDyZWbwgpxDVM9MMfo7GUYrYL7K","39dM3NfQuPiGwC3M93BUsXKrRdXTAZWPX6VxianCSevn","Fmna4bQBthaFT51VRtKR6QfgHisjxzcrzCWmPCP9dMNy","AwmLBQ3keEicdD93gTr22avcJqsXwDTGMaLt25Jvyexo","4UPuDZPPkrC5YHdpFnfv4RX7dfHYnjz8BYZaTCewSn5v","9dvPJ67AEzZZD9ThHAEJzkzVwxiVQrvC2Virv8KyGgZb","Dz8AuKtEJLrVeuAvhBg4gbTkBeNqC89wfLt3fJKZKk8v","28yNWBwCvNLaC8h2Lf8AFcZqzfRpKMQMynwjjMibRwRU","7wCaiBEGFHPhB5iDTCERsNXbzsc7bZyamqQsHNxuhdYU","Ax38rDrpRMturM59zKBEGsNn2HjE96rC9Jz3WbAgXtYw","444uxc7K8jDZhtRUiuDAM822Pe93RYkHytzWuLKNyxVs","EDrT8LWDRuYE7v75Dkc9gUjLk7MvDYdezvDcnoHGqwuq","ArKpj5vcNtHJTLhUKeADCmvuBpn1ZZoGNHZZYQ1QXq5n","DGuvY79xbLuJRb3CzwQL59z5zoit7KLnFwyL2t6EQCcj","5rwRQ4KprvvM1Z7h3QQ5WtUPUG5NMYEw1JtehSAxWeh3","2Gk1FWW4vKJ23pR42WnAfg7RG4UtMfEpKUKTsYMNCfax","9cXtSR11UfZAj5qMUq7HNkEkt2JktEmkB9t29sTnUqHz","CghjfgQqqvuWEcFmoJiCcegEo1DjtgCX9yCEG2wUWE6N","5jvpFfjgqGa3M6YmYcozbmYz4ek8MGVWFBYUyRzCCPXs","9zrdaC8tHges3JLTfsRVuibQ2xhXivZx3keymkZV2PAa","8iZpfeSLmwGhenpAAjs5H5oot8bjhAsUGwW7Cta4m1PE"];
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const number = x => x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x)) ? Number(x) : null;

export function parsePoolIds(html) {
  const block = html.match(/const\s+POOLS\s*=\s*\[([\s\S]*?)\n\s*\];/);
  if (!block) throw Error("Pool list not found");
  const ids = [...block[1].matchAll(/\[\s*["']([1-9A-HJ-NP-Za-km-z]{32,44})["']\s*,\s*["'][^"'\n]+["']\s*,\s*\d+(?:\.\d+)?\s*\]/g)].map(m=>m[1]);
  if (!ids.length || ids.length > 200 || new Set(ids).size !== ids.length) throw Error("Invalid pool list");
  return ids;
}
async function request(url, get = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), 12000);
  try {
    const response = await get(url,{signal:controller.signal,headers:{Accept:url===DASHBOARD?"text/plain":"application/json"}});
    if (!response.ok) {
      const error = Error("HTTP "+response.status);
      error.status=response.status;
      error.retryAfter=response.headers.get("retry-after");
      throw error;
    }
    return url===DASHBOARD ? await response.text() : await response.json();
  } finally {clearTimeout(timer);}
}
export function latestTokenVolume(payload) {
  let best = null;
  for (const t of Array.isArray(payload?.transactions)?payload.transactions:[]) {
    const m=t?.details?.market, v=number(m?.volume24hUsd), at=Date.parse(m?.observedAt||"");
    if (v===null||v<0||!Number.isFinite(at)||at>Date.now()+60000) continue;
    if (!best||at>best.observedAt) best={value:v,observedAt:at,source:"Jupiter · ASTY Live Scanner"};
  }
  return best;
}
function poolItem(item, id) {
  const a=item?.attributes, r=item?.relationships;
  if (!a || a.address!==id || !r) return null;
  const mints = [r?.base_token?.data?.id,r?.quote_token?.data?.id];
  if (!mints.includes("solana_"+MINT)) return null;
  // Preserve exactly the fields required by the current dashboard calculations.
  return {attributes:{address:id,base_token_price_usd:a.base_token_price_usd,quote_token_price_usd:a.quote_token_price_usd,
    reserve_in_usd:a.reserve_in_usd,volume_usd:a.volume_usd,price_change_percentage:a.price_change_percentage,dex_name:a.dex_name},
    relationships:{base_token:r.base_token,quote_token:r.quote_token,dex:r.dex}};
}
function dexItem(pair,id,symbols) {
  if(pair?.chainId!=="solana"||pair.pairAddress!==id||![pair.baseToken?.address,pair.quoteToken?.address].includes(MINT))return null;
  const base=pair.baseToken,quote=pair.quoteToken;
  if(!BASE58.test(base?.address||"")||!BASE58.test(quote?.address||""))return null;
  const baseUsd=number(pair.priceUsd), native=number(pair.priceNative);
  if(number(pair.liquidity?.usd)===null||number(pair.volume?.h24)===null)return null;
  for(const token of [base,quote])if(typeof token.symbol==="string")symbols["solana_"+token.address]=token.symbol;
  // Exact same normalized fields; no changes to configured fee math or ASTY orientation.
  return {attributes:{address:id,base_token_price_usd:baseUsd,quote_token_price_usd:baseUsd!==null&&native>0?baseUsd/native:null,
    reserve_in_usd:number(pair.liquidity?.usd),volume_usd:{h1:number(pair.volume?.h1),h24:number(pair.volume?.h24)},price_change_percentage:{h24:number(pair.priceChange?.h24)}},
    relationships:{base_token:{data:{id:"solana_"+base.address}},quote_token:{data:{id:"solana_"+quote.address}},dex:{data:{id:pair.dexId||"Unknown"}}}};
}
function pauseUntil(error,now) {
  const numeric=Number(error?.retryAfter);
  const duration=error?.retryAfter&&Number.isFinite(numeric)?numeric*1000:Date.parse(error?.retryAfter||"")-now;
  return now+Math.max(15*60000,Number.isFinite(duration)?duration:0);
}
export async function buildSnapshot(previous=null, get=fetch, pause=sleep, clock=Date.now) {
  let ids=Array.isArray(previous?.poolIds)&&previous.poolIds.length?previous.poolIds:BOOTSTRAP;
  let configError=null,configFetchedAt=previous?.configFetchedAt||null;
  // Dashboard.html stays the source of truth for pool additions. A transient GitHub error preserves the last list.
  if (!configFetchedAt||clock()-configFetchedAt>=600000) {
    try {ids=parsePoolIds(await request(DASHBOARD,get));configFetchedAt=clock();}
    catch(e){configError=String(e?.message||e);}
  }
  ids=ids.filter(id=>typeof id==="string"&&BASE58.test(id));
  const records = {};
  const old=previous?.records||{};
  const symbols={...(previous?.symbols||{})};
  const startedAt=clock();
  const errors=[];
  let geckoRetryAt=previous?.geckoRetryAt||((previous?.errors||[]).some(e=>!e.provider&&e.error==="HTTP 429")?(previous.generatedAt||0)+15*60000:0);
  let dexRetryAt=previous?.dexRetryAt||0;
  for(let i=0;i<ids.length;i+=BATCH) {
    const chunk=ids.slice(i,i+BATCH);
    if(i) await pause(1500);
    const url="https://api.geckoterminal.com/api/v2/networks/solana/pools/multi/"+encodeURIComponent(chunk.join(","))+"?include=base_token,quote_token&include_volume_breakdown=false&include_composition=false";
    try {
      if(clock()<geckoRetryAt) continue;
      const p=await request(url,get);
      if(!Array.isArray(p?.data)) throw Error("Invalid pool payload");
      const map=new Map(p.data.map(x=>[x?.attributes?.address,x]));
      const observedAt=clock();
      for(const token of p.included||[]) {
        if(typeof token?.id==="string"&&typeof token?.attributes?.symbol==="string") symbols[token.id]=token.attributes.symbol;
      }
      for(const id of chunk){
        const item=poolItem(map.get(id),id);
        if(item)records[id]={item,observedAt,stale:false,source:"GeckoTerminal"};
        else if(old[id]?.item)records[id]={...old[id],stale:true};
      }
    } catch(e) {
      errors.push({batch:Math.floor(i/BATCH)+1,error:String(e?.message||e).slice(0,120)});
      for(const id of chunk) if(old[id]?.item)records[id]={...old[id],stale:true};
      // A rate limit should not cause four more immediate calls.
      if(e?.status===429){
        geckoRetryAt=pauseUntil(e,clock());
        break;
      }
    }
  }
  // Independent provider fallback, only for pools without a fresh Gecko reading.
  // Never send additional Gecko requests during a 429 cooldown.
  const missing=ids.filter(id=>!records[id]||records[id].stale);
  if(clock()>=dexRetryAt)for(let i=0;i<missing.length;i+=BATCH) {
    if(i)await pause(1500);
    const chunk=missing.slice(i,i+BATCH);
    const url="https://api.dexscreener.com/latest/dex/pairs/solana/"+encodeURIComponent(chunk.join(","));
    try {
      const p=await request(url,get);
      if(!Array.isArray(p?.pairs))throw Error("Invalid DexScreener pool payload");
      const byId=new Map(p.pairs.map(pair=>[pair.pairAddress,pair]));
      for(const id of chunk){
        const item=dexItem(byId.get(id),id,symbols);
        if(item)records[id]={item,observedAt:clock(),stale:false,source:"DexScreener"};
      }
    }catch(e){
      errors.push({provider:"DexScreener",batch:Math.floor(i/BATCH)+1,error:String(e?.message||e).slice(0,120)});
      if(e?.status===429){dexRetryAt=pauseUntil(e,clock());break;}
    }
  }
  for(const id of ids)if(!records[id]&&old[id]?.item)records[id]={...old[id],stale:true};
  const usedSymbols=new Set(Object.values(records).flatMap(rec=>[rec.item.relationships.base_token?.data?.id,rec.item.relationships.quote_token?.data?.id]));
  const included=Object.entries(symbols).filter(([id])=>usedSymbols.has(id)).map(([id,symbol])=>({id,attributes:{symbol}}));
  let tokenVolume=previous?.tokenVolume||null;
  let tokenVolumeError=null;
  try {
    const volume=latestTokenVolume(await request(SCANNER,get));
    if(volume&&(!tokenVolume||volume.observedAt>=tokenVolume.observedAt))tokenVolume=volume;
    if(!volume)tokenVolumeError="Scanner has no market snapshot";
  }catch(e){tokenVolumeError=String(e?.message||e).slice(0,120);}
  return {version:1,startedAt,generatedAt:clock(),configFetchedAt,configError,poolIds:ids,
    records,symbols:Object.fromEntries(included.map(x=>[x.id,x.attributes.symbol])),included,tokenVolume,tokenVolumeError,
    errors,geckoRetryAt,dexRetryAt,coverage:{configured:ids.length,loaded:Object.keys(records).length,fresh:Object.values(records).filter(x=>!x.stale).length,gecko:Object.values(records).filter(x=>x.source==="GeckoTerminal").length,dexscreener:Object.values(records).filter(x=>x.source==="DexScreener").length}};
}
const headers={"content-type":"application/json; charset=utf-8","access-control-allow-origin":"*","access-control-allow-methods":"GET, OPTIONS","cache-control":"public, max-age=15","x-content-type-options":"nosniff"};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers});}
export default {
  async scheduled(_event,env,ctx){
    ctx.waitUntil((async()=>{
      const previous=await env.DASHBOARD_CACHE.get(KEY,"json");
      // Service binding calls only the existing public read-only feed route, no scanner modifications.
      const get=(url,options)=>url===SCANNER&&env.SCANNER_FEED?env.SCANNER_FEED.fetch(url,options):fetch(url,options);
      const snapshot=await buildSnapshot(previous,get);
      await env.DASHBOARD_CACHE.put(KEY,JSON.stringify(snapshot));
      console.log("dashboard-snapshot",JSON.stringify(snapshot.coverage),JSON.stringify(snapshot.errors));
    })());
  },
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
    if(request.method!=="GET")return json({ok:false,error:"Method not allowed"},405);
    if(path!=="/api/pools"&&path!=="/status"&&path!=="/")return json({ok:false,error:"Not found"},404);
    const snapshot=await env.DASHBOARD_CACHE.get(KEY,"json");
    if(!snapshot)return json({ok:false,error:"Waiting for first scheduled snapshot"},503);
    if(path==="/status"||path==="/")return json({ok:true,service:"ASTY Dashboard Data",version:1,generatedAt:snapshot.generatedAt,coverage:snapshot.coverage,configError:snapshot.configError,errors:snapshot.errors,geckoRetryAt:snapshot.geckoRetryAt,dexRetryAt:snapshot.dexRetryAt,tokenVolume:snapshot.tokenVolume,tokenVolumeError:snapshot.tokenVolumeError});
    return json({ok:true,version:snapshot.version,generatedAt:snapshot.generatedAt,poolIds:snapshot.poolIds,records:snapshot.records,included:snapshot.included,coverage:snapshot.coverage,tokenVolume:snapshot.tokenVolume});
  }
};
