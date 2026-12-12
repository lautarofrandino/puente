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
  new Function("exports","require","process",outputText)(result,name => replacements[name] ?? load(name),{env});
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
