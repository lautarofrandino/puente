import { monitorOriginal, openMicrophone } from "./audio-capture";
import { realtimeTranscriptEvents } from "./realtime-events";

export class RealtimeConnectionError extends Error {
  readonly status: number;

  constructor(status: number) {
    super("Realtime SDP negotiation failed.");
    this.status = status;
  }
}

export async function listen(
  secret: () => Promise<string>,
  audio: HTMLAudioElement,
  update: (side: "source" | "translation", delta: string, elapsedMs?: number) => void,
  disconnected: () => void,
  signal: AbortSignal,
  options?: { standby?: boolean; inputStream?: MediaStream; context?: AudioContext; level: (level: number) => void; outputBlocked: () => void; firstAudio?: () => void; audioActivity?: (audible: boolean) => void; monitor?: boolean; deviceId?: string },
) {
  const peer = new RTCPeerConnection();
  let channel: RTCDataChannel;
  let stream: MediaStream;
  try {
    channel = peer.createDataChannel("oai-events");
    stream = options?.inputStream?.clone() ?? await openMicrophone(signal, options?.deviceId);
    if (options?.standby) stream.getAudioTracks().forEach(track=>{track.enabled=false;});
  } catch (error) {
    peer.close();
    throw error;
  }
  const transcript = realtimeTranscriptEvents();
  let activated = !options?.standby;
  let incoming: MediaStream | undefined;
  function attach() {
    if (!activated || !incoming || closed) return;
    audio.srcObject = incoming;
    void audio.play().catch(() => options?.outputBlocked());
  }
  let closed = false;
  let closing = false;
  let drained: (() => void) | undefined;
  let confirmed = false;
  let meter: ReturnType<typeof setInterval> | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  let remoteSource: MediaStreamAudioSourceNode | undefined;
  let remoteMeter: ReturnType<typeof setInterval> | undefined;
  let firstAudioSeen = false;
  let stopMonitor: (() => void) | undefined;
  let disconnectTimer: ReturnType<typeof setTimeout> | undefined;

  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", close);
    peer.onconnectionstatechange = null;
    if (meter) clearInterval(meter);
    if (remoteMeter) clearInterval(remoteMeter);
    remoteSource?.disconnect();
    if (disconnectTimer) clearTimeout(disconnectTimer);
    channel.onclose = null;
    stopMonitor?.();
    stopMonitor = undefined;
    source?.disconnect();
    analyser?.disconnect();
    options?.level(0);
    stream.getTracks().forEach((track) => track.stop());
    peer.close();
    if (audio.srcObject === incoming) audio.srcObject = null;
  }

  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", close, { once: true });
    peer.addTrack(stream.getAudioTracks()[0], stream);
    if (options?.context) {
      source = options.context.createMediaStreamSource(stream);
      const input = analyser = options.context.createAnalyser();
      input.fftSize = 256;
      const meterData = new Float32Array(input.fftSize);
      source.connect(input);
      if (activated && options.monitor) stopMonitor = monitorOriginal(source, options.context);
      meter = setInterval(() => {
        input.getFloatTimeDomainData(meterData);
        let sum = 0;
        for (const sample of meterData) sum += sample * sample;
        if (activated) options.level(Math.min(1, Math.sqrt(sum / meterData.length) * 5));
      }, 100);
    }
    peer.ontrack = ({ track, streams }) => {
      if (signal.aborted || closed) return;
      const received = streams[0] ?? new MediaStream([track]);
      incoming = received;
      if (options?.context && (options.audioActivity || (options.firstAudio && !firstAudioSeen))) {
        if (remoteMeter) clearInterval(remoteMeter);
        remoteSource?.disconnect();
        const outputMeter = options.context.createAnalyser();
        outputMeter.fftSize = 256;
        remoteSource = options.context.createMediaStreamSource(received);
        remoteSource.connect(outputMeter);
        const samples = new Float32Array(outputMeter.fftSize);
        let audible = false;
        let lastSignal = 0;
        remoteMeter = setInterval(() => {
          if (audio.muted || audio.paused || !audio.volume) {
            if (audible) { audible = false; options.audioActivity?.(false); }
            return;
          }
          outputMeter.getFloatTimeDomainData(samples);
          let power = 0;
          for (const sample of samples) power += sample * sample;
          if (power / samples.length >= .000064) {
            lastSignal = performance.now();
            if (!audible) { audible = true; options.audioActivity?.(true); }
            if (!firstAudioSeen) {
              firstAudioSeen = true;
              options.firstAudio?.();
              if (!options.audioActivity) { clearInterval(remoteMeter); remoteSource?.disconnect(); }
            }
          } else if (audible && performance.now() - lastSignal > 220) {
            audible = false;
            options.audioActivity?.(false);
          }
        }, 50);
      }
      attach();
    };
    channel.onmessage = ({ data }) => {
      if (closed || signal.aborted) return;
      let event;
      try { event = JSON.parse(data); } catch { return; }
      if (event?.type === "session.closed") {
        if (closing) { confirmed = true; drained?.(); }
        else disconnected();
      }
      if (!event) return;
      if (event.type === "error" && !closing) disconnected();
      const chunk = transcript(event);
      if (chunk) update(chunk.side, chunk.delta, chunk.elapsedMs);
    };
    const lost = () => { if (!closed && !closing && !signal.aborted) disconnected(); };
    channel.onclose = lost;
    peer.onconnectionstatechange = () => {
      if (disconnectTimer) clearTimeout(disconnectTimer);
      if (peer.connectionState === "failed") lost();
      if (peer.connectionState === "disconnected") disconnectTimer = setTimeout(lost, 4000);
    };
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const clientSecret = await secret();
    signal.throwIfAborted();
    const readySignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
    const ready = new Promise<void>((resolve, reject) => {
      const cancelled = () => reject(readySignal.reason);
      if (readySignal.aborted) { cancelled(); return; }
      readySignal.addEventListener("abort", cancelled, { once: true });
      channel.onopen = () => { readySignal.removeEventListener("abort", cancelled); resolve(); };
    });
    void ready.catch(() => {});
    const response = await fetch("https://api.openai.com/v1/realtime/translations/calls", {
      method: "POST",
      headers: { Authorization: `Bearer ${clientSecret}`, "Content-Type": "application/sdp" },
      body: peer.localDescription?.sdp ?? offer.sdp,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!response.ok) throw new RealtimeConnectionError(response.status);
    await peer.setRemoteDescription({ type: "answer", sdp: await response.text() });
    await ready;

    const stop = async () => {
      closing = true;
      stream.getTracks().forEach((track) => track.stop());
      try {
        if (channel.readyState === "open") {
          await new Promise<void>((resolve) => {
            const timeout = setTimeout(resolve, 3000);
            drained = () => { clearTimeout(timeout); resolve(); };
            try { channel.send(JSON.stringify({ type: "session.close" })); }
            catch { drained(); }
          });
        }
      } finally {
        close();
      }
      return confirmed;
    };
    return {
      stop: async () => { await stop(); },
      drain: stop,
      activate: (paused: boolean) => {
        if (!activated && options?.monitor && source && options.context) stopMonitor = monitorOriginal(source,options.context);
        activated = true;
        stream.getAudioTracks().forEach(track=>{track.enabled=!paused;});
        attach();
      },
      pause: (paused: boolean) => {
        stream.getAudioTracks().forEach((track) => { track.enabled = !paused; });
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
