import {test} from "node:test";
import assert from "node:assert/strict";
import {listeningCycle} from "../lib/listening-cycle.ts";
import {renewalMs,listeningLimit} from "../lib/explore.ts";
const flush = () => new Promise(resolve=>setImmediate(resolve));

function fixture(t){
  t.mock.timers.enable({apis:["setTimeout","Date"],now:0});
  const calls=[],events=[],peers=[];
  const controller=new AbortController();
  const options={signal:controller.signal,renewalMs,remainingMs:()=>listeningLimit*1000-Date.now(),
    notify:(status)=>events.push(status),
    async connect(lost){
      const index=peers.length;
      const peer={lost,activate:paused=>calls.push(["start",index,paused]),pause:value=>calls.push(["pause",index,value]),
        stop:async()=>calls.push(["stop",index]),drain:async()=>{calls.push(["drain",index]);return true;}};
      peers.push(peer);return peer;
    },async bridge(){calls.push(["bridge"]);return {pause:()=>{},stop:async()=>calls.push(["flush"])};}};
  return {options,calls,events,peers,controller};
}

test("three logical hours switch four peers without double capture, carrying pause and draining each peer",async t=>{
  const {options,calls,peers}=fixture(t);
  const session=await listeningCycle(options);
  session.pause(true);
  for(let i=0;i<3;i++){t.mock.timers.tick(renewalMs);await flush();}
  t.mock.timers.tick(10800000-3*renewalMs);
  await session.stop();
  assert.equal(peers.length,4);
  assert.deepEqual(calls.filter(([action])=>action==="start").map(c=>c[2]),[false,true,true,true]);
  assert.equal(calls.filter(([action])=>action==="drain").length,4);
  assert.deepEqual(calls.slice(2,5),[["pause",0,true],["start",1,true],["drain",0]]);
});

test("repeated disconnects start one segment buffer, drain it and ignore stale peers",async t=>{
  const {options,calls,peers}=fixture(t);
  const session=await listeningCycle(options);
  peers[0].lost();peers[0].lost();await flush();
  t.mock.timers.tick(1500);await flush();
  peers[0].lost();await flush();
  assert.equal(peers.length,2);
  assert.equal(calls.filter(x=>x[0]==="bridge").length,1);
  assert.equal(calls.filter(x=>x[0]==="flush").length,1);
  await session.stop();t.mock.timers.tick(renewalMs);await flush();
  assert.equal(peers.length,2);
});

test("quota refusal keeps the existing call alive without a retry storm",async t=>{
  const {options,events,calls}=fixture(t);
  const session=await listeningCycle(options);
  let attempts=0;
  options.connect=async()=>{attempts++;throw {status:429};};
  t.mock.timers.tick(renewalMs);await flush();
  t.mock.timers.tick(renewalMs);await flush();
  assert.equal(attempts,1);
  assert.deepEqual(events,["delayed"]);
  assert.equal(calls.length,1);
  await session.stop();
});

test("offline bridge waits for a network without spending attempts",async t=>{
  const {options,peers}=fixture(t);
  let online=true;
  options.online=()=>online;
  const session=await listeningCycle(options);
  online=false;
  peers[0].lost();await flush();
  t.mock.timers.tick(30000);await flush();
  assert.equal(peers.length,1);
  online=true;
  t.mock.timers.tick(1500);await flush();
  assert.equal(peers.length,2);
  await session.stop();
});

test("finishing while the segment bridge initializes waits for its last flush",async t=>{
  const {options,peers}=fixture(t);
  let release,flushed=false;
  options.bridge=()=>new Promise(resolve=>{release=resolve;});
  const session=await listeningCycle(options);
  peers[0].lost();
  const finished=session.stop();
  release({pause(){},async stop(){flushed=true;}});
  await finished;
  assert.equal(flushed,true);
  t.mock.timers.tick(renewalMs);await flush();
  assert.equal(peers.length,1);
});

test("consecutive interruptions respect a maximum of five connection attempts",async t=>{
  const {options,peers,events}=fixture(t);
  const session=await listeningCycle(options);
  for(let i=0;i<5;i++){
    peers[i].lost();await flush();
    t.mock.timers.tick(1500);await flush();
  }
  assert.equal(peers.length,5);
  assert.equal(events.at(-1),"segments");
  await session.stop();
});
