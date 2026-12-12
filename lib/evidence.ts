import type { Session } from "./languages";

export type Fragment = { text:string; position:number; startMs:number; sessionId:string; title?:string };
export type Citation = Omit<Fragment,"text"> & { excerpt?:string };

export function sessionEvidence(session:Session):Fragment[] {
  const meta=session.notes?.explore;
  if(meta?.listening?.pending) return [];
  const title=(session.notes?.title || meta?.event.name || session.created_at).slice(0,160);
  const track=meta?.listening?.segments;
  if(track?.length) return track.map((s,position)=>({
    sessionId:session.id,position,startMs:s.start_ms,text:s.source.trim() ? s.source : s.translation,title,
  }));
  // Untimed transcripts can exceed a whole retrieval budget. Keep the tail searchable.
  const text=session.source.trim() || session.translation;
  return (text.match(/[\s\S]{1,3000}/gu)??[]).map((part,position)=>({
    sessionId:session.id,position,startMs:0,text:part,title,
  }));
}

// Prioritize question terms, then sample across time rather than cutting off the end.
export function selectEvidence(items:Fragment[],question:string,budget:number) {
  const normalize=(s:string)=>s.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase();
  const words=[...new Set(normalize(question).match(/[\p{L}\p{N}]{2,}/gu)??[])].slice(0,24);
  const choices=items.map((item,i)=>{
    const text=normalize(item.text);
    const score=words.reduce((n,w)=>n+(text.includes(w)?1:0),0);
    return {i,score,chars:JSON.stringify(item).length+1};
  });
  if(choices.reduce((sum,x)=>sum+x.chars,2)<=budget) return items;
  const selected=new Set<number>();
  let remaining=budget-2;
  function pick({i,chars}:typeof choices[number]){
    if(chars>remaining || selected.has(i)) return;
    remaining-=chars;
    selected.add(i);
  }
  for(const entry of [...choices].sort((a,b)=>b.score-a.score)){
    if(!entry.score || remaining<budget*.3) break;
    pick(entry);
  }
  if(choices.length) pick(choices.at(-1)!);
  for(let step=2**Math.floor(Math.log2(choices.length||1));step>=1;step/=2)
    for(let i=0;i<choices.length;i+=step) pick(choices[i]);
  return [...selected].sort((a,b)=>a-b).map(i=>items[i]);
}

export function citationsFor(items:Fragment[],indexes:number[]):Citation[]{
  return [...new Set(indexes)].filter(i=>Number.isSafeInteger(i)&&i>=0&&i<items.length).slice(0,8).map(i=>{
    const {text,...ref}=items[i];
    return {...ref,excerpt:text.slice(0,220)};
  });
}
