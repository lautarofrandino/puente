type Capture = { stop():Promise<void>; pause(value:boolean):void };
type Live = Capture & { activate(paused:boolean):void; drain():Promise<boolean> };

// A replacement negotiates with its input muted. Only the active peer may
// initiate recovery. Keep draining the previous peer's final transcript.
export async function listeningCycle(options: {
  connect:(lost:()=>void,signal:AbortSignal)=>Promise<Live>;
  bridge:()=>Promise<Capture>;
  notify:(state:"renewed"|"delayed"|"bridge"|"segments"|"gap"|"lost")=>void;
  signal:AbortSignal;
  renewalMs:number;
  remainingMs:()=>number;
  online?:()=>boolean;
}) {
  let current: Capture | undefined;
  let active: Live | undefined;
  let pending: AbortController | undefined;
  let count = 0;
  let paused = false;
  let ended = false;
  let warning = false;
  let quotaDenied = false;
  let startingBridge: Promise<Capture> | undefined;
  let schedule:ReturnType<typeof setTimeout> | undefined;
  const drains = new Set<Promise<void>>();
  function drain(task:Promise<void>) {
    const safe = task.catch(()=>{warning=true; options.notify("gap");});
    drains.add(safe);
    void safe.then(()=>drains.delete(safe));
  }
  function cancel() {
    ended = true;
    clearTimeout(schedule);
    pending?.abort();
  }
  options.signal.addEventListener("abort",cancel,{once:true});
  async function replace(initial = false) {
    if (ended || pending || count >= 5 || quotaDenied) return;
    if (!initial && options.online && !options.online()) {
      schedule=setTimeout(()=>void replace(),1500);
      return;
    }
    const job = pending = new AbortController();
    count++;
    let next: Live | undefined;
    try {
      next = await options.connect(()=>{
        if (next && active === next && !ended) void recover(next);
        else if (!next) job.abort();
      },AbortSignal.any([job.signal,options.signal]));
      if (ended || job.signal.aborted) { job.abort(); return; }
      const previous = current;
      const oldPeer = active;
      previous?.pause(true);
      current = active = next;
      next.activate(paused);
      if (oldPeer) drain(oldPeer.drain().then(ok=>{
        if (!ok) { warning=true; options.notify("gap"); }
      }));
      else if (previous) drain(previous.stop());
      if (!initial) options.notify(warning ? "gap" : "renewed");
      if (count < 5 && options.remainingMs() > options.renewalMs)
        schedule = setTimeout(()=>void replace(),options.renewalMs);
    } catch (error) {
      if (initial) throw error;
      if (job.signal.aborted) return;
      if (!ended) {
        options.notify(active ? "delayed" : "segments");
        const status = (error as {status?:number})?.status;
        quotaDenied = status === 429;
        if (count < 5 && (!status || status >= 500))
          schedule = setTimeout(()=>void replace(),10000);
      }
    } finally { if (pending===job) pending=undefined; }
  }
  async function recover(previous:Live) {
    active=undefined;
    clearTimeout(schedule);
    pending?.abort();
    pending=undefined;
    current=undefined;
    previous.pause(true);
    warning=true;
    options.notify("bridge");
    drain(previous.stop());
    try {
      startingBridge = options.bridge();
      const bridge = await startingBridge;
      startingBridge = undefined;
      if (ended) return;
      current = bridge;
      bridge.pause(paused);
      if (count < 5 && !quotaDenied) schedule = setTimeout(()=>void replace(),1500);
      else options.notify("segments");
    } catch { if (!ended) options.notify("lost"); }
  }
  await replace(true);
  if (!current) throw Error("Realtime unavailable");
  return {
    pause(value:boolean) { paused=value; current?.pause(value); },
    async stop() {
      cancel();
      if (active) {
        if (!await active.drain()) options.notify("gap");
      } else {
        const bridge = current ?? await startingBridge?.catch(()=>undefined);
        await bridge?.stop();
      }
      await Promise.all(drains);
    },
  };
}
