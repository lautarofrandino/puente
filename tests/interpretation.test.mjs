import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {sameSpeech,shouldSpeak,matchingTrack,listeningTimings,clockLabel} from "../lib/interpretation.ts";
import {selectEvidence,citationsFor} from "../lib/evidence.ts";

test("ES, EN, JA and PT routing allows translated text and rejects redundant playback",()=>{
  for(const [a,b,x,y] of [["es","en","Hola","Hello"],["en","es","Tomorrow","Mañana"],
    ["ja","es","東京","Tokio"],["pt","en","Bom dia","Good morning"]]){
    assert.equal(shouldSpeak(x,y,a,b),true);
    assert.equal(shouldSpeak(x,y,a,a),false);
    assert.equal(shouldSpeak(x,x,null,b),false);
  }
  assert.ok(sameSpeech(" ¡Hola, mundo!","HOLA MUNDO"));
  assert.ok(matchingTrack("Hoy vamos a hablar sobre física","Hoy vamos a hablar sobre"));
  assert.ok(!matchingTrack("Hoy vamos a hablar sobre física","Today we are going to discuss physics"));
  assert.ok(!matchingTrack("2026","2026"));
});

test("latencies require real signal, one response per onset, compute p50 and p95",()=>{
  const meter=listeningTimings();
  meter.level(0,0);meter.response("audio",5);
  for(let n=1;n<=20;n++){
    meter.level(.2,n*3000);
    meter.response("source",n*3000+n);
    meter.response("source",n*3000+n+1);
  }
  assert.deepEqual(meter.report()[0],{key:"source",n:20,p50:10,p95:19});
  assert.equal(meter.report()[2].n,0);
  assert.equal(clockLabel(10800),"3:00:00");
});

test("retrieval spans the whole session and maps only existing references",()=>{
  const track=Array.from({length:720},(_,i)=>({position:i,sessionId:"s",startMs:i*15000,text:i===390?"modelo de computación":"actividad"}));
  const chosen=selectEvidence(track,"computacion",1100);
  assert.ok(chosen.some(x=>x.position===390));
  assert.equal(chosen.at(-1).position,719);
  assert.equal(citationsFor(chosen,[1,1,-1,999]).length,1);
});

function load(file,fixture={},transform=x=>x) {
  const url=new URL(file,import.meta.url),req=createRequire(url),out={};
  const js=ts.transpileModule(transform(readFileSync(url,"utf8")),{fileName:url.pathname,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  new Function("exports","require","process",js)(out,name=>{
    if(name in fixture) return fixture[name];
    if(name.startsWith(".")){
      if(name.endsWith(".json")) return req(name);
      try{return req(name+".ts");} catch{return {};}
    }
    return req(name);
  },{env:{NEXT_PUBLIC_SUPABASE_URL:"fixture",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture"}});
  return out;
}

test("Spanish listening setup and active view render without technical switches",()=>{
  for(const active of [false,true]){
    const App=load("../app/puente-app.tsx",{"./area-nav":load("../app/area-nav.tsx"),"@supabase/supabase-js":{createClient:()=>({})}},s=>s
      .replace("useState<AuthSession | null>(null)",'useState({user:{id:"self",is_anonymous:true}})')
      .replace("[exploreOpen, setExploreOpen] = useState(false)","[exploreOpen, setExploreOpen] = useState(true)")
      .replace('>("idle");\n  const [busy',active?'>("listening");\n  const [busy':'>("idle");\n  const [busy')
      .replace(' | "finishing">("idle")',active?' | "finishing">("listening")':' | "finishing">("idle")')).default;
    const html=renderToStaticMarkup(createElement(App,{initialView:"live",initialLocale:"es"}));
    assert.doesNotMatch(html,/Start segment|Use Realtime|Monitoreo original|Start listening|Live session|Play AI/);
    if(active){
      for(const label of ["Pausar","Destacar","Finalizar","Mis notas","Subtítulos","Traducción"]) assert.ok(html.includes(label),label);
      assert.ok(!html.includes("Ajustes de sesión"));
    } else {
      assert.match(html,/Comenzar a escuchar/);
      assert.match(html,/Todos aceptan enviar audio/);
      assert.match(html,/disabled=""[^>]*><svg[^>]*[\s\S]*Comenzar a escuchar/);
      assert.doesNotMatch(html,/Mis notas/);
    }
  }
});

test("segment fallback flushes speech at a pause and continues capturing while the upload is pending",async()=>{
  const {recordSegments}=load("../lib/segment-capture.ts");
  const node={connect(){},disconnect(){}};
  const processor={...node}, track={enabled:true,stop(){}};
  const context={sampleRate:16000,resume:async()=>{},createScriptProcessor:()=>processor,
    createMediaStreamSource:()=>node,createGain:()=>({...node,gain:{}})};
  const stream={clone(){return this;},getTracks:()=>[track],getAudioTracks:()=>[track]};
  const calls=[];
  let release;
  const waiting=new Promise(r=>{release=r;});
  const capture=await recordSegments(async(_,start,duration)=>{
    calls.push({start,duration});await waiting;
  },e=>{throw e;},new AbortController().signal,{inputStream:stream,context,adaptive:true,skipSilence:true,level(){}});
  const frame=v=>processor.onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(1600).fill(v)}});
  for(let i=0;i<30;i++) frame(.15);
  for(let i=0;i<6;i++) frame(0);
  await Promise.resolve();
  assert.ok(calls[0].duration<4000);
  assert.equal(track.enabled,true);
  for(let i=0;i<9;i++) frame(.18);
  release();await capture.stop();
  assert.equal(calls.length,2);
  assert.equal(calls[1].start,calls[0].duration);
});

test("signed-in Spanish shell renders every area with the real navigation and landing components",()=>{
  const App=load("../app/puente-app.tsx",{
    "./area-nav":load("../app/area-nav.tsx"),
    "./connected-world":load("../app/connected-world.tsx"),
    "./build-room":load("../app/build-room.tsx"),
    "./explore-home":load("../app/explore-home.tsx"),
    "@supabase/supabase-js":{createClient:()=>({})},
  },s=>s.replace("useState<AuthSession | null>(null)",'useState({user:{id:"self",is_anonymous:false}})')).default;
  const pages={home:"El mundo habla tu idioma.",connect:"En persona",build:"Crear espacio",live:"Comenzar a escuchar",memory:"Memoria personal",assistant:"Preguntale al asistente"};
  for(const [initialView,text] of Object.entries(pages)){
    const html=renderToStaticMarkup(createElement(App,{initialView,initialLocale:"es"}));
    assert.ok(html.includes(text),initialView);
    assert.equal(html.includes("Áreas principales"),initialView!=="home");
    assert.equal((html.match(/aria-current="page"/g)??[]).length,["home","assistant"].includes(initialView)?0:1);
    assert.doesNotMatch(html,/undefined|>null</);
  }
});

test("anonymous users see Build actions and optional account controls",()=>{
 const App=load("../app/puente-app.tsx",{
    "./area-nav":load("../app/area-nav.tsx"),
    "./build-room":load("../app/build-room.tsx"),
    "@supabase/supabase-js":{createClient:()=>({})},
  },s=>s.replace("useState<AuthSession | null>(null)",'useState({user:{id:"guest",is_anonymous:true}})')).default;
 const html=renderToStaticMarkup(createElement(App,{initialView:"build",initialLocale:"es"}));
 for(const label of ["Crear espacio","Unirme","24 horas"])assert.ok(html.includes(label));
 assert.doesNotMatch(html,/cuenta verificada/);
 const Account=load("../app/connection-account.tsx").default;
 const account=renderToStaticMarkup(createElement(Account,{db:{},user:{id:"guest",is_anonymous:true},t:(_,es)=>es}));
 for(const label of ["Continuar con Google","Continuar como invitado","Crear cuenta","Vincular Google","Olvidaste","Cargando perfil","Aviso de privacidad","Condiciones del servicio"])assert.ok(account.includes(label),label);
});

test("profile writes require a successful read and a failed load offers retry", () => {
  for (const state of ["loading", "error", "ready"]) {
    const Account = load("../app/connection-account.tsx", {}, source =>
      source.replace('useState<"loading" | "ready" | "error">("loading")', 'useState("' + state + '")')
    ).default;
    const html = renderToStaticMarkup(createElement(Account, {
      db: {}, user: {id: "account", is_anonymous: false}, t: (_, es) => es
    }));
    assert.equal(html.includes("Foto privada"), state === "ready");
    assert.equal(html.includes("Guardar perfil y preferencias"), state === "ready");
    assert.equal(html.includes("Reintentar"), state === "error");
    assert.equal(html.includes("Cargando perfil"), state === "loading");
  }
});
