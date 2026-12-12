/** Validate the actual PCM container and signal independently of the HTTP headers. */
export function inspectVoiceWav(buffer: ArrayBuffer) {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) return null;

  let channels = 0;
  let sampleRate = 0;
  for (let offset = 12; offset + 8 <= buffer.byteLength;) {
    const kind = view.getUint32(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (kind === 0x666d7420 && size >= 16 && start + 16 <= buffer.byteLength) {
      if (view.getUint16(start, true) !== 1 || view.getUint16(start + 14, true) !== 16) return null;
      channels = view.getUint16(start + 2, true);
      sampleRate = view.getUint32(start + 4, true);
    }
    if (kind === 0x64617461) {
      const length = size === 0xffffffff ? buffer.byteLength - start : size;
      if (!channels || !sampleRate || !length || length % (channels * 2) || start + length > buffer.byteLength) return null;
      let peak = 0;
      for (let i = start; i < start + length; i += 2) peak = Math.max(peak, Math.abs(view.getInt16(i, true)));
      return { peak, durationMs: length * 1000 / (sampleRate * channels * 2) };
    }
    offset = start + size + size % 2;
  }
  return null;
}
