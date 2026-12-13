export function sameSpeech(original:string, translated:string) {
  const normalize = (s:string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
  const input=normalize(original);
  return !!input && input===normalize(translated);
}

export function shouldSpeak(original:string, translated:string, source:string | null | undefined, target:string) {
  return !!translated.trim() && source?.split("-")[0]!==target && !sameSpeech(original,translated);
}

// Measure the first response after a new burst, ignoring repeated deltas.
// These are local signal timings, not a judgment about semantic quality.
export function listeningTimings() {
  type Key="source"|"translation"|"audio";
  type Stage="connect"|"capture"|"queue";
  const values:Record<Key|Stage,number[]>={source:[],translation:[],audio:[],connect:[],capture:[],queue:[]};
  let onset=-1, voice=-Infinity;
  const seen=new Set<Key>();
  return {
    stage(key:Stage,ms:number){if(Number.isFinite(ms)&&ms>=0)values[key].push(Math.round(ms));},
    level(level:number,now=performance.now()){
      if(level<.055) return;
      if(now-voice>=1800){ onset=now; seen.clear(); }
      voice=now;
    },
    response(key:Key,now=performance.now()){
      if(onset<0 || seen.has(key) || now<onset || now-onset>30000) return;
      seen.add(key);
      values[key].push(Math.round(now-onset));
    },
    report(){
      return (["source","translation","audio","connect","capture","queue"] as const).map(key=>{
        const sorted=[...values[key]].sort((a,b)=>a-b);
        const percentile=(p:number)=>sorted[Math.ceil(sorted.length*p)-1]??null;
        return {key,n:sorted.length,p50:percentile(.5),p95:percentile(.95)};
      });
    }
  };
}

export function clockLabel(seconds:number) {
  const two=(n:number)=>String(Math.floor(n)).padStart(2,"0");
  return (seconds>=3600 ? Math.floor(seconds/3600)+":" : "")+two(seconds/60%60)+":"+two(seconds%60);
}

// Use only a detector already installed in the browser. No model downloads.
type Detector = {detect(text:string):Promise<{detectedLanguage:string;confidence:number}[]>;destroy():void};
export function localLanguage(signal:AbortSignal, update:(code:string)=>void) {
  const api=(globalThis as unknown as {LanguageDetector?:{
    availability():Promise<string>;create():Promise<Detector>
  }}).LanguageDetector;
  let detector:Detector|undefined;
  let pending=false,last=-Infinity;
  if(api) void api.availability().then(async status=>{
    if(status!=="available" || signal.aborted) return;
    detector=await api.create();
    if(signal.aborted) detector.destroy();
    else signal.addEventListener("abort",()=>detector?.destroy(),{once:true});
  }).catch(()=>{});
  return (text:string)=>{
    if(!detector || signal.aborted || text.length<24 || pending || performance.now()-last<1600) return;
    pending=true;
    last=performance.now();
    void detector.detect(text.slice(-120)).then(([result])=>{
      if(!signal.aborted && result?.confidence>=.86) update(result.detectedLanguage.split("-")[0]);
    }).catch(()=>{}).finally(()=>{pending=false;});
  };
}

// Text equality is only a playback guard. It does not identify a language.
export function matchingTrack(source:string, translation:string) {
  const words = (s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
  const a=words(source),b=words(translation);
  return Math.min(a.length,b.length)>=18 && (a.startsWith(b) || b.startsWith(a));
}
