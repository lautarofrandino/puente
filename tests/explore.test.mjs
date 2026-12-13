import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { groupEvents, highlights, importText, draftKey, readDraft } from "../lib/explore.ts";
import { isLanguage } from "../lib/languages.ts";
import { viewFromPath, viewPaths } from "../lib/views.ts";

const encode = text => new TextEncoder().encode(text).buffer;
const event = {name:"Builder Day",date:"2026-12-11"};
const segments = [{start_ms:0, source:"Hello",translation:"Hola"},{start_ms:10000,source:"Why?",translation:""}];
const id = "00000000-0000-4000-8000-000000000001";

test("Explore retains legacy Learn links", () => {
  assert.equal(viewPaths.live,"/explore");
  for (const path of ["/learn", "/learn/", "/explore"]) assert.equal(viewFromPath(path),"live");
});

test("imports bounded UTF-8 text and Markdown without cutting or executing markup", () => {
  assert.equal(importText("talk.MD",encode("# 日本語\r\nHola")),"# 日本語\nHola");
  assert.equal(importText("clase.txt",encode("a".repeat(6000))).length,6000);
  for (const [name,data] of [["a.pdf",encode("PDF")],["a.txt",encode("a".repeat(6001))],
    ["a.txt",encode(" ")],["a.txt",encode("binary\0")],["a.md",new Uint8Array([255]).buffer]])
    assert.throws(() => importText(name,data));
});

test("event and date group talks without including team or conversation memory", () => {
  const row = (id, event, kind = "event") => ({id,kind,notes:{explore:{event}}});
  const groups = groupEvents([row(1,event),row(2,{...event,name:" builder day "}),row(3,{...event,date:"2026-12-12"}),
    row(4,event,"team"),row(5,event,"conversation"),{kind:"event",notes:null}]);
  assert.deepEqual(groups.map(g => g.sessions.map(s => s.id)),[[1,2],[3]]);
});

test("marks refer to the preceding segment and fall back to original speech", () => {
  assert.deepEqual(highlights([0,9999,10000],segments).map(h=>h.excerpt),["Hola","Hola","Why?"]);
  assert.deepEqual(highlights([100],[]),[{ms:100,excerpt:""}]);
});

test("draft recovery retains one identity's timeline, language and notes, rejecting invalid data", () => {
  assert.notEqual(draftKey("a"),draftKey("b"));
  const snapshot = {id,event,segments,personal:"Mi nota",moments:[100],elapsed:12,source:"Hello",translation:"Hola",language:"es"};
  assert.deepEqual(readDraft(JSON.stringify(snapshot),isLanguage),snapshot);
  for (const raw of [null, "{", JSON.stringify({...snapshot,id:"-".repeat(36)}), JSON.stringify({...snapshot,moments:[-1]}), JSON.stringify({...snapshot,language:"unknown"}), JSON.stringify({...snapshot,segments:[null]})])
    assert.equal(readDraft(raw,isLanguage),null);
});

function loadModule(path, replacements, env = {}) {
  const file = new URL(path,import.meta.url);
  const {outputText} = ts.transpileModule(readFileSync(file,"utf8"),{fileName:file.pathname,
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}});
  const result = {};
  const load = createRequire(file);
  new Function("exports","require","process",outputText)(result,name => replacements[name] ?? load(name.endsWith("/private-api") ? name+".ts" : name),{env});
  return result;
}

test("Spanish Explore renders a primary action, library and draft recovery", () => {
  const Home = loadModule("../app/explore-home.tsx",{"../lib/explore":createRequire(import.meta.url)("../lib/explore.ts")}).default;
  const html = renderToStaticMarkup(createElement(Home,{sessions:[],t:(_,es)=>es,recover:()=>{}}));
  for (const label of ["Comenzar a escuchar","Eventos","Importar","Mis sesiones","Aprendizajes","Revisar borrador"]) assert.ok(html.includes(label));
  assert.doesNotMatch(html,/Aprender|Start listening/);
});

test("controlled summary request preserves event metadata, excludes private notes from AI and reuses the summary", async () => {
  const explore = {event,personal:"personal only",origin:"mic",highlights:[]};
  const session = {id,language:"es",source:"Hello",translation:"Hola",notes:{explore}};
  let requests = 0;
  const db = {
    auth:{getUser:async()=>({data:{user:{id:"owner"}}})},
    rpc:async()=>({data:true}),
    from(table) {
      assert.equal(table,"puente_sessions");
      let patch, owner;
      return {
        select(){return this;}, eq(key,value){if(key==="owner_id") owner=value; return this;},
        is(key,value){assert.equal(key,"notes->>summary");assert.equal(value,null);return this;},
        update(data){patch=data;return this;},
        async maybeSingle(){assert.equal(owner,"owner"); Object.assign(session,patch);return {data:session};}
      };
    }
  };
  class Provider {
    async text(_,input) {
      requests++;
      assert.equal(input.transcript,"Hello");
      assert.ok(!JSON.stringify(input).includes(explore.personal));
      return JSON.stringify({title:"Saludo",summary:"Hola",keyPoints:[]});
    }
  }
  const {POST} = loadModule("../app/api/puente/route.ts",{
    "@supabase/supabase-js":{createClient:()=>db}, "../../../lib/room-translation-cache":{},
    "../../../lib/communication-provider":{CommunicationProvider:Provider},
    "../../../lib/evidence":createRequire(import.meta.url)("../lib/evidence.ts"), "../../../lib/explore":createRequire(import.meta.url)("../lib/explore.ts"),
    "../../../lib/languages":createRequire(import.meta.url)("../lib/languages.ts")
  },{NEXT_PUBLIC_SUPABASE_URL:"fixture",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",OPENAI_API_KEY:"fixture"});
  for(let i=0;i<2;i++){
    const res = await POST(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer fixture"},body:JSON.stringify({operation:"summarize",id})}));
    assert.equal(res.status,200);
    const {notes} = await res.json();
    assert.deepEqual(notes.explore,explore);
    assert.equal(notes.summary,"Hola");
  }
  assert.equal(requests,1);
});

test("three-hour event remains complete beyond the base columns, through cloud recovery and finalization",async()=>{
  const helpers = createRequire(import.meta.url)("../lib/explore.ts");
  const {listeningStore} = loadModule("../lib/listening-store.ts",{"./explore":helpers});
  const track = Array.from({length:720},(_,i)=>({start_ms:i*15000,source:"a".repeat(150)+i,translation:"b".repeat(150)+i}));
  const draft = {id,event,segments:track,elapsed:10800,source:track.map(s=>s.source).join(""),
    translation:track.map(s=>s.translation).join(""),personal:"revisar",moments:[10785000],language:"es"};
  assert.equal(readDraft(JSON.stringify(draft),isLanguage).moments[0],10785000);
  let row, inserts=0, dropped=true;
  const db={from(name){
    assert.equal(name,"puente_sessions");
    let change, filters={},insert=false;
    return {
      insert(v){insert=true;change=v;inserts++;return this;},update(v){change=v;return this;},
      select(){return this;},eq(k,v){filters[k]=v;return this;},
      async maybeSingle(){
        if(insert && row) return {error:{code:"23505"}};
        if(!insert){
          assert.equal(filters.owner_id,"owner");
          assert.equal(filters.id,id);
          if (filters["notes->explore->listening->>revision"]!==row.notes.explore.listening.revision) return {data:null};
        }
        if(change) row={...row,...change};
        if(dropped){dropped=false;return {error:{}};}
        return {data:{id}};
      }
    };
  }};
  const writer=listeningStore(db,"owner");
  await writer.write(draft);
  assert.equal(row.source.length,90000);
  const recovered=helpers.cloudDraft(row);
  assert.equal(recovered.source,draft.source);
  assert.equal(recovered.translation,draft.translation);
  assert.deepEqual(recovered.moments,draft.moments);
  const stale=listeningStore(db,"owner",recovered.revision);
  await Promise.all([writer.write(draft),writer.write(draft,true),writer.write(draft)]);
  await assert.rejects(stale.write(draft));
  assert.equal(inserts,1);
  assert.equal(helpers.cloudDraft(row),null);
  assert.equal(helpers.expandListening(row).source,draft.source);
});

test("analysis includes the final intervention beyond two hours and 90k characters without sending personal notes",async()=>{
  const track=Array.from({length:720},(_,i)=>({start_ms:i*15000,source:"a".repeat(150)+i,translation:"Hola"}));
  const session={id,language:"es",source:"short",translation:"",notes:{explore:{personal:"private",listening:{segments:track,pending:true}}}};
  let spent=0;
  const db={auth:{getUser:async()=>({data:{user:{id:"owner"}}})},rpc:async()=>{spent++;return {data:true};},
    from(){let patch;return {select(){return this;},eq(){return this;},is(){return this;},update(v){patch=v;return this;},
      maybeSingle:async()=>({data:Object.assign(session,patch)})};}};
  class Provider {async text(_,input){
    const evidence=input.transcript??input.evidence;
    assert.equal(evidence.length,720);
    assert.ok(evidence.at(-1).text.endsWith("719"));
    assert.ok(!JSON.stringify(input).includes("private"));
    return JSON.stringify(input.question?{answer:"Sí",positions:[719,721]}:{title:"Clase larga",classification:"",summary:"Resumen"});
  }}
  const {POST}=loadModule("../app/api/puente/route.ts",{
    "@supabase/supabase-js":{createClient:()=>db},"../../../lib/room-translation-cache":{},
    "../../../lib/communication-provider":{CommunicationProvider:Provider},
    "../../../lib/evidence":createRequire(import.meta.url)("../lib/evidence.ts"), "../../../lib/explore":createRequire(import.meta.url)("../lib/explore.ts"),
    "../../../lib/languages":createRequire(import.meta.url)("../lib/languages.ts")
  },{NEXT_PUBLIC_SUPABASE_URL:"fixture",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",OPENAI_API_KEY:"fixture"});
  const call=operation=>POST(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer fixture"},
    body:JSON.stringify({operation,id,question:"¿Final?"})}));
  assert.equal((await call("summarize")).status,409);
  session.notes.explore.listening.pending=false;
  assert.equal((await call("summarize")).status,200);
  assert.deepEqual((await (await call("ask")).json()).citations,[{sessionId:id,position:719,startMs:10785000}]);
  track[0].source="x".repeat(500001);
  assert.equal((await call("ask")).status,413);
  assert.equal(spent,2);
});

test("event and library answers use owned, finalized Explore evidence and real source indexes",async()=>{
  const session={id,language:"es",owner_id:"self",created_at:"2026-12-11",kind:"event",source:"first",translation:"",
    notes:{title:"First",explore:{event,personal:"PRIVATE"}}};
  const rows=[session,{...session,id:"b",source:"second"},{...session,id:"c",source:"other",notes:{title:"Other",explore:{event:{name:"other",date:""}}}},
    {...session,id:"d",source:"FOREIGN",owner_id:"different"},
    {...session,id:"e",source:"DRAFT",notes:{explore:{event,listening:{pending:true}}}},
    {...session,id:"f",source:"TEAM",kind:"team"}];
  const db={auth:{getUser:async()=>({data:{user:{id:"self"}}})},rpc:async()=>({data:true}),
    from(){const filters={};return {select(){return this;},eq(k,v){filters[k]=v;return this;},order(){return this;},
      maybeSingle:async()=>({data:session}),range:async()=>{
        assert.deepEqual(filters,{owner_id:"self",kind:"event"});
        return {data:rows};
      }};}};
  const prompts=[];
  class Provider {async text(_,input){prompts.push(input.evidence.map(x=>x.text));return JSON.stringify({answer:"Con fuentes",indexes:[1,1,99]});}}
  const {POST}=loadModule("../app/api/puente/route.ts",{
    "@supabase/supabase-js":{createClient:()=>db},"../../../lib/room-translation-cache":{},
    "../../../lib/communication-provider":{CommunicationProvider:Provider},
    "../../../lib/evidence":createRequire(import.meta.url)("../lib/evidence.ts"),
    "../../../lib/explore":createRequire(import.meta.url)("../lib/explore.ts"),
    "../../../lib/languages":createRequire(import.meta.url)("../lib/languages.ts")
  },{NEXT_PUBLIC_SUPABASE_URL:"fixture",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",OPENAI_API_KEY:"fixture"});
  for(const scope of ["event","library","live"]){
    const body=scope==="live"?{operation:"ask_live",language:"es",question:"Qué",fragments:[
      {text:"uno",position:2,startMs:45000},{text:"dos",position:3,startMs:60000}
    ]}:{operation:"ask",scope,id,question:"Qué"};
    const res=await POST(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer fixture"},body:JSON.stringify(body)}));
    assert.equal(res.status,200);
    const data=await res.json();
    assert.equal(data.citations.length,1);
    assert.equal(data.citations[0].sessionId,scope==="live"?"live":"b");
    if(scope==="live") assert.equal(data.citations[0].startMs,60000);
  }
  assert.deepEqual(prompts,[["first","second"],["first","second","other"],["uno","dos"]]);
});

test("personal and project scope include only owned finalized snapshots and exclude other projects",async()=>{
 const current={id,language:"es",owner_id:"self",created_at:"2026-12-11",kind:"team",source:"Design",translation:"",notes:{project:{id,name:"Planning"}}};
 const rows=[current,{...current,id:"another",source:"Other project",notes:{project:{id:"different"}}},
   {...current,id:"foreign",source:"Private",owner_id:"other"},
   {...current,id:"pending",source:"Draft",notes:{explore:{listening:{pending:true}}}},
   {...current,id:"chat",kind:"conversation",source:"Authorized chat",notes:null}];
 const prompts=[];
 class Provider{async text(_,input){prompts.push(input.evidence.map(x=>x.text));return JSON.stringify({answer:"OK",indexes:[0]});}}
 const db={auth:{getUser:async()=>({data:{user:{id:"self"}}})},rpc:async()=>({data:true}),
 from(){return {select(){return this},eq(){return this},order(){return this},maybeSingle:async()=>({data:current}),range:async()=>({data:rows})}}};
 const {POST}=loadModule("../app/api/puente/route.ts",{
   "@supabase/supabase-js":{createClient:()=>db},"../../../lib/room-translation-cache":{},
   "../../../lib/communication-provider":{CommunicationProvider:Provider},
   "../../../lib/evidence":createRequire(import.meta.url)("../lib/evidence.ts"),
   "../../../lib/explore":createRequire(import.meta.url)("../lib/explore.ts"),
   "../../../lib/languages":createRequire(import.meta.url)("../lib/languages.ts")
 },{NEXT_PUBLIC_SUPABASE_URL:"fixture",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",OPENAI_API_KEY:"fixture"});
 for(const scope of ["personal","project"]){
   const res=await POST(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer fixture"},body:JSON.stringify({operation:"ask",scope,id,question:"Qué"})}));
   assert.equal(res.status,200);
   assert.equal((await res.json()).citations[0].sessionId,id);
 }
 assert.deepEqual(prompts,[["Design","Other project","Authorized chat"],["Design"]]);
});

test("finish releases the active track immediately while late captions go only to the closed session",async()=>{
  const {detachRecording}=loadModule("../lib/listening-store.ts",{"./explore":createRequire(import.meta.url)("../lib/explore.ts")});
  let release;
  const first=new Map([[0,{start_ms:0,source:"a",translation:"A"}]]);
  const ref={current:first};
  const closed=detachRecording(ref,()=>new Promise(resolve=>{release=resolve}));
  assert.equal(ref.current.size,0);
  ref.current.set(0,{start_ms:0,source:"second",translation:"Segunda"});
  assert.equal(closed.transcript().source,"a");
  first.set(5,{start_ms:5,source:"b",translation:"B"});
  release();
  await closed.drain;
  assert.equal(closed.transcript().translation,"AB");
  assert.equal(ref.current.get(0).source,"second");
});
