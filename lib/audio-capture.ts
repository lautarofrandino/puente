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
