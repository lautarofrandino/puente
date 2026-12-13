import type { SupabaseClient } from "@supabase/supabase-js";
import { listeningRow, type ExploreDraft } from "./explore";

// Serialize finalization behind the current checkpoint. A retry after a lost
// acknowledgement uses exactly the same revision and never forks the session.
export function listeningStore(db: SupabaseClient, owner: string, initial?: string) {
  let revision = initial;
  let outstanding: ReturnType<typeof listeningRow> | undefined;
  let tail = Promise.resolve();
  let sealed = false;
  const path = "notes->explore->listening->>revision";
  async function commit(row: ReturnType<typeof listeningRow>) {
    const next = row.notes.explore.listening!;
    const table = db.from("puente_sessions");
    const change = revision
      ? table.update(row).eq("id",row.id).eq("owner_id",owner).eq("kind","event").eq(path,revision)
      : table.insert({...row,owner_id:owner});
    const result = await change.select("id").maybeSingle();
    if (!result.data || result.error) {
      const check = await db.from("puente_sessions").select("id").eq("owner_id",owner)
        .eq("id",row.id).eq(path,next.revision).maybeSingle();
      if (check.error || !check.data) throw Error("Checkpoint conflict or unavailable");
    }
    revision = next.revision;
    sealed = !next.pending;
    outstanding = undefined;
  }
  return {
    revision: () => revision,
    drain: () => tail,
    write(draft: ExploreDraft, final = false) {
      const task = tail.then(async () => {
        if (outstanding) await commit(outstanding);
        if (sealed) return;
        outstanding = listeningRow(draft,crypto.randomUUID(),!final);
        await commit(outstanding);
      });
      tail = task.catch(()=>{});
      return task;
    },
  };
}

// Never attach a late result to the next recording. The closed track is still
// populated by the original transport until its final messages have drained.
export function detachRecording(
  tracks:{current: Map<number,ExploreDraft["segments"][number]>},
  stop:()=>Promise<void>,
){
  const closed = tracks.current;
  tracks.current = new Map();
  const drain = stop();
  return {
    drain,
    transcript(){
      const segments=[...closed.values()].sort((a,b)=>a.start_ms-b.start_ms);
      return {segments,source:segments.map(row=>row.source).join(""),translation:segments.map(row=>row.translation).join("")};
    }
  };
}
