import { test } from "node:test";
import assert from "node:assert/strict";
import { isVoiceCode, providerVoiceCode } from "../lib/voice-errors.ts";
import { inspectVoiceWav } from "../lib/voice-wav.ts";

function wave(samples, streamedSize = false) {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(24000, 24);
  file.writeUInt32LE(48000, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(streamedSize ? 0xffffffff : samples.length * 2, 40);
  samples.forEach((sample, i) => file.writeInt16LE(sample, 44 + i * 2));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
}

test("validates PCM signal and tolerates the streaming WAV length marker", () => {
  const samples = [0, 12000, -5400, 0];
  assert.equal(inspectVoiceWav(wave(samples)).peak, 12000);
  assert.deepEqual(inspectVoiceWav(wave(samples, true)), inspectVoiceWav(wave(samples)));
  assert.equal(inspectVoiceWav(wave([0, 0, 0])).peak, 0);
});

test("rejects JSON bodies, non-PCM files and truncated WAV headers", () => {
  assert.equal(inspectVoiceWav(new TextEncoder().encode(JSON.stringify({ error: "Unavailable" })).buffer), null);
  const file = wave([300, 400, 500]);
  assert.equal(inspectVoiceWav(file.slice(0, -1)), null);
  new DataView(file).setUint16(20, 3, true);
  assert.equal(inspectVoiceWav(file), null);
});

test("separates OpenAI billing, rate limits, model access and credentials", () => {
  assert.equal(providerVoiceCode(429, "insufficient_quota"), "voice_provider_billing");
  assert.equal(providerVoiceCode(429, "rate_limit_exceeded"), "voice_provider_busy");
  assert.equal(providerVoiceCode(401), "voice_provider_auth");
  assert.equal(providerVoiceCode(400, undefined, "voice"), "voice_provider_model");
  assert.equal(providerVoiceCode(404, "model_not_found"), "voice_provider_model");
  assert.equal(isVoiceCode("__proto__"), false);
  assert.equal(isVoiceCode("voice_quota_migration"), true);
});
