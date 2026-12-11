import { monitorOriginal, openMicrophone } from "./audio-capture";

export async function listen(
  secret: () => Promise<string>,
  audio: HTMLAudioElement,
  update: (side: "source" | "translation", delta: string, elapsedMs?: number) => void,
  disconnected: () => void,
  signal: AbortSignal,
  options?: { context?: AudioContext; level: (level: number) => void; outputBlocked: () => void; monitor?: boolean; deviceId?: string },
) {
  const stream = await openMicrophone(signal, options?.deviceId);
  const peer = new RTCPeerConnection();
  const channel = peer.createDataChannel("oai-events");
  let closing = false;
  let drained: (() => void) | undefined;
  let meter: ReturnType<typeof setInterval> | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  let stopMonitor: (() => void) | undefined;
  let disconnectTimer: ReturnType<typeof setTimeout> | undefined;

  function close() {
    if (meter) clearInterval(meter);
    if (disconnectTimer) clearTimeout(disconnectTimer);
    channel.onclose = null;
    stopMonitor?.();
    stopMonitor = undefined;
    source?.disconnect();
    analyser?.disconnect();
    options?.level(0);
    stream.getTracks().forEach((track) => track.stop());
    peer.close();
    audio.srcObject = null;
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
      if (options.monitor) stopMonitor = monitorOriginal(source, options.context);
      meter = setInterval(() => {
        input.getFloatTimeDomainData(meterData);
        let sum = 0;
        for (const sample of meterData) sum += sample * sample;
        options.level(Math.min(1, Math.sqrt(sum / meterData.length) * 5));
      }, 100);
    }
    peer.ontrack = ({ track, streams }) => {
      if (signal.aborted) return;
      audio.srcObject = streams[0] ?? new MediaStream([track]);
      void audio.play().catch(() => options?.outputBlocked());
    };
    channel.onmessage = ({ data }) => {
      let event;
      try { event = JSON.parse(data); } catch { return; }
      if (event?.type === "session.closed") {
        if (closing) drained?.();
        else disconnected();
      }
      if (!event) return;
      if (event.type === "error" && !closing) disconnected();
      if (typeof event.delta !== "string") return;
      const elapsedMs = typeof event.elapsed_ms === "number" ? event.elapsed_ms : undefined;
      if (event.type === "session.input_transcript.delta") update("source", event.delta, elapsedMs);
      if (event.type === "session.output_transcript.delta") update("translation", event.delta, elapsedMs);
    };
    const lost = () => { if (!closing && !signal.aborted) disconnected(); };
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
    const ready = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Connection timed out.")), 15_000);
      channel.onopen = () => { clearTimeout(timeout); resolve(); };
      signal.addEventListener("abort", () => { clearTimeout(timeout); reject(signal.reason); }, { once: true });
    });
    void ready.catch(() => {});
    const response = await fetch("https://api.openai.com/v1/realtime/translations/calls", {
      method: "POST",
      headers: { Authorization: `Bearer ${clientSecret}`, "Content-Type": "application/sdp" },
      body: peer.localDescription?.sdp ?? offer.sdp,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    });
    if (!response.ok) throw new Error("Live connection unavailable. Try text mode.");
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
    };
    return {
      stop,
      pause: (paused: boolean) => {
        stream.getAudioTracks().forEach((track) => { track.enabled = !paused; });
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
