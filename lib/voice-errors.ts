const voiceMessages = {
  voice_config: ["Voice is not configured on the server.", "La voz no está configurada en el servidor."],
  voice_session: ["Reload Puente to reconnect your session, then try again.", "Recargá PUENTE para restablecer tu sesión y volvé a probar."],
  voice_auth_unavailable: ["Supabase could not verify your session. Check the server connection.", "Supabase no pudo verificar tu sesión. Revisá la conexión del servidor."],
  voice_invalid_request: ["This language, voice, or text is invalid for synthesis.", "El idioma, la voz o el texto no son válidos para la síntesis."],
  voice_quota_migration: ["The Supabase voice quota migration is missing (20261211170000_puente_voice_diagnostics.sql).", "Falta la migración de cuota de voz en Supabase (20261211170000_puente_voice_diagnostics.sql)."],
  voice_quota_unavailable: ["Supabase could not check the voice quota.", "Supabase no pudo comprobar la cuota de voz."],
  voice_quota_exhausted: ["Puente's voice limit was reached. Try again later.", "Alcanzaste el límite de voz de PUENTE. Volvé a intentar más tarde."],
  voice_provider_auth: ["OpenAI rejected the server credential or project access.", "OpenAI rechazó la credencial del servidor o el acceso del proyecto."],
  voice_provider_billing: ["The OpenAI project has no available API quota. Check billing and project limits.", "El proyecto de OpenAI se quedó sin cuota de API. Revisá la facturación y los límites del proyecto."],
  voice_provider_busy: ["OpenAI is rate limiting voice requests. Try again shortly.", "OpenAI está limitando temporalmente las solicitudes de voz. Volvé a intentar en unos segundos."],
  voice_provider_model: ["The current OpenAI project cannot use the configured speech model or voice.", "El proyecto actual de OpenAI no tiene acceso al modelo o la voz configurados."],
  voice_provider_unavailable: ["OpenAI could not synthesize this voice. Check the server diagnostics.", "OpenAI no pudo sintetizar la voz. Revisá el diagnóstico del servidor."],
  voice_provider_timeout: ["OpenAI took too long to return audio. Try again.", "OpenAI tardó demasiado en devolver el audio. Volvé a intentar."],
  voice_provider_network: ["The server could not reach OpenAI. Check its network and DNS.", "El servidor no pudo conectarse a OpenAI. Revisá su red y DNS."],
  voice_network: ["The browser could not reach the voice endpoint. Check your connection.", "El navegador no pudo conectarse al endpoint de voz. Revisá tu conexión."],
  voice_invalid_audio: ["The voice endpoint returned missing, silent, or invalid WAV audio.", "El endpoint devolvió audio WAV ausente, silencioso o inválido."],
  voice_browser_unavailable: ["No local browser voice is available for this language.", "El navegador no tiene una voz local disponible para este idioma."],
  voice_decode: ["The browser could not decode the synthesized WAV. Try another browser.", "El navegador no pudo decodificar el WAV sintetizado. Probá con otro navegador."],
  voice_autoplay: ["The browser blocked playback. Tap the voice button again while this tab is active.", "El navegador bloqueó la reproducción. Tocá otra vez el botón de voz con esta pestaña activa."],
  voice_output_device: ["The selected audio output is unavailable. Choose the system default in Settings.", "La salida de audio seleccionada no está disponible. Elegí la salida del sistema en Ajustes."],
  voice_muted: ["Translated voice is muted. Raise its volume in Settings.", "La voz traducida está silenciada. Subí el volumen en Ajustes."],
  voice_interrupted: ["Audio output was interrupted. Tap play again when this tab is active.", "La salida de audio se interrumpió. Volvé a tocar reproducir con esta pestaña activa."],
  voice_queue_full: ["Too many clips are waiting. Stop playback or try again shortly.", "Hay demasiados audios en espera. Detené la reproducción o volvé a intentar en unos segundos."],
} as const;

export type VoiceCode = keyof typeof voiceMessages;

export class VoiceError extends Error {
  readonly code: VoiceCode;

  constructor(code: VoiceCode) {
    super(code);
    this.code = code;
  }
}

export function isVoiceCode(code: unknown): code is VoiceCode {
  return typeof code === "string" && Object.hasOwn(voiceMessages, code);
}

export function describeVoiceError(code: VoiceCode, t: (english: string, spanish: string) => string) {
  const [english, spanish] = voiceMessages[code];
  return t(english, spanish);
}

export function providerVoiceCode(status: number, code?: string, param?: string): VoiceCode {
  if (code === "insufficient_quota" || code === "billing_hard_limit_reached") return "voice_provider_billing";
  if (code === "model_not_found" || param === "voice" || param === "model" || status === 404) return "voice_provider_model";
  if (status === 401 || status === 403) return "voice_provider_auth";
  if (status === 429) return "voice_provider_busy";
  return "voice_provider_unavailable";
}

export function describeBrowserVoice(code: VoiceCode | undefined, t: (english: string, spanish: string) => string) {
  const label = t("Playing a local browser voice.", "Reproduciendo una voz local del navegador.");
  return code ? `${label} ${describeVoiceError(code, t)}` : label;
}
