import assert from "node:assert/strict";
import { test } from "node:test";
import { invitationCode, roomErrorCode } from "../lib/remote-room.ts";

test("extracts the private invitation from a link or a raw code", () => {
  const code = "00000000-0000-4000-8000-000000000001";
  assert.equal(invitationCode(` ${code} `), code);
  assert.equal(invitationCode(`https://puente.invalid/connect?connect=${code}&mode=messages`), code);
  assert.equal(invitationCode(`https://puente.invalid/connect?room=${code}`), null);
  assert.equal(invitationCode("does not parse://foo"), null);
});

test("room diagnostics accept SQLSTATE and PostgREST codes and discard arbitrary provider text", () => {
  assert.equal(roomErrorCode({ code: "42703" }), "42703");
  assert.equal(roomErrorCode({ code: "PGRST202" }), "PGRST202");
  assert.equal(roomErrorCode({ code: "invalid data" }), undefined);
});

import { peerFromPresence, takeTranslatedTurns } from "../lib/remote-room.ts";
import { isLanguage } from "../lib/languages.ts";
import { playbackQueue } from "../lib/playback-queue.ts";
import { cachedRoomTranslations } from "../lib/room-translation-cache.ts";

test("presence separates identities, radio state and spoken and target language", () => {
  const alice = { id: "a", name: "Lautaro", source: "es", language: "es", muted: false, speaking: true };
  const bob = { id: "b", name: " Alex ", source: "en", language: "es", muted: true, speaking: true };
  const peers = { a: [alice], b: [bob] };
  assert.deepEqual(peerFromPresence(peers, "a", isLanguage), { ...bob, name: "Alex", speaking: false });
  assert.deepEqual(peerFromPresence(peers, "b", isLanguage), alice);
  assert.equal(peerFromPresence({a:[alice]}, "a", isLanguage), undefined);
  assert.equal(peerFromPresence({b:[alice]}, "a", isLanguage), undefined);
  assert.equal(peerFromPresence({b:[bob, {...bob, name:"Ana"}]}, "a", isLanguage).name, "Ana");
});

test("out-of-order translations wait for capture, preserve order and do not replay", () => {
  const ids = new Set(["first", "second"]);
  const text = { first: "Uno", second: "Dos", history: "Ayer" };
  assert.deepEqual(takeTranslatedTurns(ids, { second: "Dos" }, false), []);
  assert.deepEqual(takeTranslatedTurns(ids, text, true), []);
  assert.deepEqual(takeTranslatedTurns(ids, text, false), ["Uno", "Dos"]);
  assert.deepEqual(takeTranslatedTurns(ids, text, false), []);
});

test("controlled two-way room translation cache feeds independent playback queues once", async () => {
  const played = { en: [], es: [] };
  const fixture = { Hola: "Hello", Goodbye: "Adiós" };
  await Promise.all(["en","es"].map(async language => {
    const queue = playbackQueue(async text => { played[language].push(text); }, 8);
    const message = { id: language, body: language === "en" ? "Hola" : "Goodbye" };
    const pending = new Set([message.id]);
    const response = await cachedRoomTranslations("controlled", language, [message],
      async rows => rows.map(({id,body}) => ({ id, text: fixture[body] })));
    for (let replay = 0; replay < 2; replay++) {
      const texts = Object.fromEntries(response.map(({id,text}) => [id,text]));
      for (const text of takeTranslatedTurns(pending, texts, false)) queue.enqueue(text);
    }
  }));
  assert.deepEqual(played,{ en:["Hello"], es:["Adiós"] });
});

import { roomSubscription, retryDelay, mergeRoomFeed } from "../lib/remote-room.ts";

test("Strict Mode cleanup cancels a pending join and waits for the old topic to leave", async () => {
  const client = {};
  const events = [];
  const leaving = Promise.withResolvers();
  const subscribe = () => roomSubscription(client, "room", () => {
    events.push("join");
    return () => { events.push("leave"); return leaving.promise; };
  });
  const probe = subscribe();
  probe();
  const first = subscribe();
  await Promise.resolve();
  assert.deepEqual(events, ["join"]);
  first();
  first();
  const transient = subscribe();
  transient();
  const next = subscribe();
  await Promise.resolve();
  assert.deepEqual(events, ["join","leave"]);
  leaving.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ["join","leave","join"]);
  next();
});

test("independent clients recover after a failed unsubscribe without blocking another topic", async () => {
  const a = {}, b = {};
  const events = [];
  const join = (client, topic, name) => roomSubscription(client, topic, () => {
    events.push(name);
    return async () => { throw new Error("connection lost"); };
  });
  const first = join(a,"room","first");
  await Promise.resolve();
  first();
  const stops = [join(a,"room","retry"),join(b,"room","other"),join(a,"presence","presence")];
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ["first","other","presence","retry"]);
  stops.forEach(stop => stop());
  assert.deepEqual([0,1,2,3,25].map(retryDelay),[4000,8000,16000,30000,30000]);
});

test("persisted refresh fills delivery gaps and preserves newer live messages across duplicate events", () => {
  const rows = Array.from({length: 52}, (_,i) => ({id: String(i).padStart(2,"0"), created_at:new Date(i * 1000).toISOString()}));
  const result = mergeRoomFeed([rows[0], rows[51]], rows.slice(1,51).reverse());
  assert.deepEqual(result, rows.slice(2));
  assert.equal(mergeRoomFeed(result, [rows[51],rows[28]]), result);
  const tied = [{id:"b",created_at:"today"}, {id:"a",created_at:"today"}];
  assert.deepEqual(mergeRoomFeed([],tied).map(row => row.id),["a","b"]);
});

test("a failed join reports the failure and a remount can retry", async () => {
  let failures = 0;
  const client = {};
  const dispose = roomSubscription(client, "room", () => { throw new Error("join failed"); }, () => failures++);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(failures, 1);
  dispose();
  let live = false;
  const close = roomSubscription(client, "room", () => {
    live = true;
    return async () => { live = false; };
  });
  await Promise.resolve();
  assert.ok(live);
  close();
  assert.equal(live, false);
});

import { membershipMonitor } from "../lib/remote-room.ts";
test("failed transport never masquerades as revoked membership or success",async()=>{
  const states=[];
  const reads=[()=>Promise.reject(Error("offline")),()=>({data:false,error:"timeout"}),()=>({data:null}),()=>({data:true}),()=>({data:false})];
  const monitor=membershipMonitor(()=>reads.shift()(),state=>states.push(state));
  for(let i=0;i<6;i++) await monitor.check();
  assert.deepEqual(states,["unknown","unknown","unknown","allowed","denied"]);
});
test("resume bursts share one in-flight membership request and at most one follow-up",async()=>{
  let finish;
  let count=0;
  const states=[];
  const monitor=membershipMonitor(()=>++count===1 ? new Promise(resolve=>finish=resolve):Promise.resolve({data:false}),state=>states.push(state));
  const first=monitor.check();
  await Promise.all([monitor.check(),monitor.check(),monitor.check()]);
  assert.equal(count,1);
  finish({data:true});
  await first;
  assert.equal(count,2);
  assert.deepEqual(states,["allowed","denied"]);
});
test("a late membership result from a closed room cannot close a new room",async()=>{
  let finish;
  const states=[];
  const monitor=membershipMonitor(()=>new Promise(resolve=>finish=resolve),state=>states.push(state));
  const task=monitor.check();
  monitor.dispose();
  finish({data:false});
  await task;
  assert.deepEqual(states,[]);
});
