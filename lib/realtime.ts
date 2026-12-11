export function openMicrophone(signal: AbortSignal) {
  return new Promise<MediaStream>((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    void navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then((stream) => {
      if (signal.aborted) stream.getTracks().forEach((track) => track.stop());
      else resolve(stream);
    }, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

export async function listen(
  secret: () => Promise<string>,
  audio: HTMLAudioElement,
  update: (side: "source" | "translation", delta: string, elapsedMs?: number) => void,
  disconnected: () => void,
  signal: AbortSignal,
  options?: { context?: AudioContext; level: (level: number) => void; outputBlocked: () => void },
) {
  const stream = await openMicrophone(signal);
  const peer = new RTCPeerConnection();
  const channel = peer.createDataChannel("oai-events");
  let closing = false;
  let drained: (() => void) | undefined;
  let meter: ReturnType<typeof setInterval> | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;

  function close() {
    if (meter) clearInterval(meter);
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
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed" && !closing) disconnected();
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
