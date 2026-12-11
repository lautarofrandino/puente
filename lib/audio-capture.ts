export function openMicrophone(signal: AbortSignal, deviceId?: string) {
  return new Promise<MediaStream>((resolve, reject) => {
    signal.throwIfAborted();
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    void navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId && { deviceId: { exact: deviceId } }) } }).then((stream) => {
      if (signal.aborted) stream.getTracks().forEach((track) => track.stop());
      else resolve(stream);
    }, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

let currentMonitor: GainNode | undefined;

export function monitorOriginal(source: MediaStreamAudioSourceNode, context: AudioContext) {
  const monitor = context.createGain();
  monitor.gain.value = 0;
  source.connect(monitor);
  monitor.connect(context.destination);
  currentMonitor = monitor;
  return () => {
    source.disconnect(monitor);
    monitor.disconnect();
    if (currentMonitor === monitor) currentMonitor = undefined;
  };
}

export function setOriginalVolume(value: number) {
  if (currentMonitor) currentMonitor.gain.value = Math.max(0, Math.min(1, value)) * 0.25;
}
