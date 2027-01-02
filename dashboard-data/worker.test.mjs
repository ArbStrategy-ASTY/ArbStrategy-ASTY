import test from "node:test";
import assert from "node:assert/strict";
import worker,{parsePoolIds,latestTokenVolume,buildSnapshot} from "./worker.mjs";
const MINT="ASTYqeaoK83Zs1pTFEXZUB6BM8cG8YLTsN852NUkt7ZR";
const ids=["3UvhqPrMyf13qgRodARDi5oGJGoxHYb2ykZdCaa1TV8i","HeuivHLqCEmsgKhYhX1M6MGthEbtHrGmZdXQSCBVkstP","CSD1NpGwhnohByefBp73Jyk6u6ZCkwwDFDVqvmkDrfxE","DxMFG4kn8pxuf7AoKD1ffXjUhPpj4a8WAdgw87gyM2mj","HRGvwSDrybriojobfncKpDixHLGoTUsnkPHyHS4GDG8k","CoD6KLgnW2wKe2UtnNjSQk4RSS6fMU4P2vwKqsUxK9Bf","82dkYXk81td4A55KYX1QLs1XZqv4h2Sy1sPhZqdsjYia","7T6HixJyUfzSR88dhWC9tAjasXcdFyDrKmDtuzrXgt9j","B6fq1uNpMkyGANAQo5D9GJfMCkcaNewc6q8sWZAfWZ4M","8aXv2DDRG3k5N3ADTw37Di4ytHGJ3ZaS2tPp1f2EW5ZD","AysNR39xoqUzpEH8x6S5Atz56VgMeLzBBwJi4DDJTyAr","CRGcFA8f577F2BEZSmgohd4cuBTVsBpLjwqfVHrG8krE","3UapB8rB3T88Kac7CG3F44SKCa5xSBsKaJndbx8YrxWG","92RKFRJSctMAuw8Tym7cZgd2yjMcHeZ5hDUMdnZd54zV","Gec7ENkk9irtsmmwpwLHk1i4VntB4vFGRAe1ET3LeT3J","zXVT4QyzK4Eg8uofWPkpRBtxPi1p8KTWKXVxrdWumpA","iZXTZMMS51US5erGnviWfc8CNGx5QDDzp6DERH25EtW","YyQqyprEP7Ubs1euTGnM6mnLP4pLgkzurqAXG23EAza","7VY9PV9YPwzXbX8difVGbEBXPWKocDWpYbQzvgkfSAes","29eKi5ipMR9fLgkYpM91Xrab2LVBnUU75SYG8kCt1nis","HSXUmqyWwvUzfRxA1ukvaBZADJtS9PT5DLcP8aCzMpyi","CSiAzSiCMNGjLwYKRdhDUjNwz4obf3Q5ZnMQECnmxshV","2uNbRDLDeMizdJNEqKaapzAGJWVwa3uuJ3w4trVud4ZW","GyVyv2H2SB4fYaC7C6raWNSQqNhShdzNuSqQwG9uUUcE","RYztJXyPCmwUmfi7punwCf7q6FbxoJbRtBEodZ7j7GH","DfJsn7Ui6YBUC25kM5FoqrCYrqfRVCoSxpTeyEzWv4vT","DB2y2qb6tqxFU5ta6jLN95Q5A9FZtZQLKfLiKgUcs23E"];
const html="const POOLS = [\n"+ids.map(id=>JSON.stringify([id,"ASTY/X",0.25])).join(",\n")+"\n];";
const now=Date.now();
const noSleep=async()=>{};
const item=id=>({attributes:{address:id,reserve_in_usd:"100",volume_usd:{h1:"1",h24:"20"},base_token_price_usd:"0.02",quote_token_price_usd:"1",price_change_percentage:{h24:"2"}},relationships:{base_token:{data:{id:"solana_"+MINT}},quote_token:{data:{id:"solana_"+ids[0]}},dex:{data:{id:"meteora"}}}});
function feed(value=1234){return {transactions:[{details:{market:{volume24hUsd:value,observedAt:new Date(now).toISOString()}}},{details:{market:{volume24hUsd:50,observedAt:new Date(now-60000).toISOString()}}}]};}
const res=x=>Response.json(x);
function mock({failSecond=false,rateLimit=false,omit=false,failConfig=false,failFeed=false}={}){let n=0;const calls=[];return {calls,fetch:async url=>{
 calls.push(url);
 if(url.includes("raw.githubusercontent"))return failConfig?new Response("",{status:500}):new Response(html);
 if(url.includes("scanner-web"))return failFeed?new Response("",{status:500}):res(feed());
 const ix=++n;
 if((failSecond&&ix===2)||rateLimit)return new Response("",{status:rateLimit?429:500});
 const chunk=decodeURIComponent(url.split("/multi/")[1].split("?")[0]).split(",");
 return res({data:chunk.filter((_,i)=>!(omit&&i===0)).map(item),included:[{id:"solana_"+ids[0],attributes:{symbol:"X"}}]});
}};}
test("pool config parsing, duplicate rejection and exact source",()=>{assert.deepEqual(parsePoolIds(html),ids);assert.throws(()=>parsePoolIds(html.replace(ids[1],ids[0])));assert.throws(()=>parsePoolIds("unrelated"));});
test("latest scanner market snapshot is token-wide and timestamped",()=>{assert.equal(latestTokenVolume(feed()).value,1234);assert.equal(latestTokenVolume({transactions:[]}),null);});
test("batches are sequential, data preserved, previous pool survives failed or omitted response",async()=>{const m=mock();const first=await buildSnapshot(null,m.fetch,noSleep,()=>now);assert.equal(first.coverage.loaded,27);assert.equal(first.coverage.fresh,27);assert.equal(first.records[ids[0]].item.attributes.volume_usd.h24,"20");assert.equal(first.tokenVolume.value,1234);assert.equal(m.calls.filter(x=>x.includes("geckoterminal")).length,2);
const second=await buildSnapshot(first,mock({failSecond:true,omit:true,failFeed:true}).fetch,noSleep,()=>now+180000);assert.equal(second.coverage.loaded,27);assert.equal(second.records[ids[0]].stale,true);assert.equal(second.records[ids[26]].observedAt,now);assert.equal(second.records[ids[26]].stale,true);assert.equal(second.tokenVolume.value,1234);});
test("429 stops remaining Gecko requests and retains data",async()=>{const first=await buildSnapshot(null,mock().fetch,noSleep,()=>now);const m=mock({rateLimit:true});const next=await buildSnapshot(first,m.fetch,noSleep,()=>now+180000);assert.equal(next.coverage.loaded,27);assert.equal(next.coverage.fresh,0);assert.equal(m.calls.filter(x=>x.includes("geckoterminal")).length,1);});
test("public endpoint never calls upstream; missing cache clearly reported",async()=>{const env={DASHBOARD_CACHE:{get:async()=>null}};assert.equal((await worker.fetch(new Request("https://x/api/pools"),env)).status,503);assert.equal((await worker.fetch(new Request("https://x/api/pools",{method:"POST"}),env)).status,405);assert.equal((await worker.fetch(new Request("https://x/api/pools",{method:"OPTIONS"}),env)).headers.get("access-control-allow-origin"),"*");let snap=await buildSnapshot(null,mock().fetch,noSleep,()=>now);env.DASHBOARD_CACHE.get=async()=>snap;const data=await (await worker.fetch(new Request("https://x/api/pools"),env)).json();assert.equal(data.coverage.loaded,27);assert.equal(data.tokenVolume.value,1234);});
