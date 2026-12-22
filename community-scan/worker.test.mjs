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
