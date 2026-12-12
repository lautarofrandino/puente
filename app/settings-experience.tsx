"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Eye, Info, Languages, Shield, UserRound } from "lucide-react";
import { openMicrophone } from "../lib/audio-capture";
import { languages, type Language } from "../lib/languages";
import { supportedVoices, type Preferences } from "../lib/preferences";
import { voicePreview } from "../lib/voice-preview";
import { describeVoiceError, type VoiceCode } from "../lib/voice-errors";
import { enqueueVoice, stopPlayback, supportsOutputSelection, unlockPlayback } from "../lib/playback";
import type { TokenProvider } from "../lib/communication-client";

const sections = [
  ["account", "Account", "Cuenta", UserRound],
  ["language", "Language", "Idioma", Languages],
  ["audio", "Voice and audio", "Voz y audio", AudioLines],
  ["appearance", "Appearance", "Apariencia", Eye],
  ["privacy", "Privacy and memory", "Privacidad y memoria", Shield],
  ["about", "About", "Información", Info],
] as const;
export type SettingsSection = typeof sections[number][0];
type T = (en: string, es: string) => string;


export default function SettingsExperience({ value, change, t, account, section, select, token, saveAccount,
  exportData, deleteData, onOutputChange, version, diagnostics }: {
  value: Preferences; change: (patch: Partial<Preferences>) => void; t: T; account: ReactNode;
  section: SettingsSection; select: (next: SettingsSection) => void; token: TokenProvider;
  saveAccount?: () => Promise<void>; exportData?: () => Promise<void>; deleteData?: () => Promise<void>;
  onOutputChange: (id: string) => Promise<void>; version: string; diagnostics?: boolean;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [supportsOutput, setSupportsOutput] = useState(false);
  const [permission, setPermission] = useState<PermissionState | "unknown">("unknown");
  const [mic, setMic] = useState<"idle" | "opening" | "testing">("idle");
  const [outputStatus, setOutputStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<"idle" | "loading" | "playing" | "done" | "error">("idle");
  const [voiceError, setVoiceError] = useState<VoiceCode | null>(null);
  const [actionStatus, setActionStatus] = useState("");
  const meter = useRef<HTMLMeterElement>(null);
  const monitor = useRef<AbortController | null>(null);
  const voiceAttempt = useRef(0);

  async function refreshDevices() {
    try { setDevices((await navigator.mediaDevices?.enumerateDevices()) ?? []); } catch { setDevices([]); }
  }

  useEffect(() => {
    if (section !== "audio") return;
    let mounted = true;
    let watched: PermissionStatus | undefined;
    const onPermission = () => { if (mounted && watched) setPermission(watched.state); };
    const onDevice = () => { void refreshDevices(); };
    setSupportsOutput(supportsOutputSelection());
    void refreshDevices();
    navigator.mediaDevices?.addEventListener?.("devicechange", onDevice);
    void navigator.permissions?.query({ name: "microphone" as PermissionName }).then((status) => {
      if (!mounted) return;
      watched = status;
      onPermission();
      status.addEventListener("change", onPermission);
    }).catch(() => {});
    return () => {
      mounted = false;
      watched?.removeEventListener("change", onPermission);
      navigator.mediaDevices?.removeEventListener?.("devicechange", onDevice);
      monitor.current?.abort();
      voiceAttempt.current++;
      stopPlayback();
    };
  }, [section]);

  async function testMicrophone() {
    if (monitor.current && !monitor.current.signal.aborted) {
      monitor.current.abort();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      setOutputStatus(t("Microphone unavailable in this browser.", "El micrófono no está disponible en este navegador."));
      return;
    }
    const controller = new AbortController();
    monitor.current = controller;
    const context = new AudioContext();
    let stream: MediaStream | undefined;
    let frame = 0;
    const clean = () => {
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      void context.close().catch(() => {});
      if (meter.current) meter.current.value = 0;
      setMic("idle");
    };
    controller.signal.addEventListener("abort", clean, { once: true });
    setMic("opening");
    setOutputStatus("");
    try {
      void context.resume().catch(() => {});
      stream = await openMicrophone(controller.signal, value.microphoneId || undefined);
      if (controller.signal.aborted) return;
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      const tick = () => {
        if (controller.signal.aborted) return;
        analyser.getFloatTimeDomainData(data);
        let energy = 0;
        for (const sample of data) energy += sample * sample;
        if (meter.current) meter.current.value = Math.min(1, Math.sqrt(energy / data.length) * 6);
        frame = requestAnimationFrame(tick);
      };
      setPermission("granted");
      setMic("testing");
      tick();
      void refreshDevices();
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof DOMException && error.name === "NotAllowedError") setPermission("denied");
        setOutputStatus(t("Could not open the microphone.", "No se pudo abrir el micrófono."));
        controller.abort();
      }
    }
  }

  function testVoice() {
    const attempt = ++voiceAttempt.current;
    stopPlayback();
    setVoiceStatus("loading");
    setVoiceError(null);
    void unlockPlayback().catch(() => {});
    enqueueVoice({ text: voicePreview[value.language], language: value.language, voice: value.voice, rate: value.rate, token,
      allowBrowserFallback: false,
      onPlaying: (playing) => {
        if (attempt !== voiceAttempt.current) return;
        setVoiceStatus((current) => playing ? "playing" : current === "playing" ? "done" : current);
      },
      onError: (code) => { if (attempt === voiceAttempt.current) { setVoiceError(code); setVoiceStatus("error"); } },
    });
  }

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setActionStatus("");
    try { await action(); setActionStatus(done); }
    catch { setActionStatus(t("Could not complete this action.", "No se pudo completar esta acción.")); }
    finally { setBusy(false); }
  }

  const output = devices.filter((device) => device.kind === "audiooutput" && device.deviceId && device.deviceId !== "default");
  const inputs = devices.filter((device) => device.kind === "audioinput" && device.deviceId && device.deviceId !== "default");
  return <section className="settings-page stack">
    <h1>{t("Settings", "Ajustes")}</h1>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label={t("Settings sections", "Secciones de ajustes")}>
        {sections.map(([id, en, es, Icon]) => <button key={id} aria-current={section === id ? "page" : undefined}
          onClick={() => { setMic("idle"); setVoiceStatus("idle"); select(id); }}><Icon size={17} />{t(en, es)}</button>)}
      </nav>
      <div className="surface stack settings-content">
        {section === "account" && account}
        {section === "language" && <>
          <h2>{t("Language", "Idioma")}</h2>
          <label>{t("Interface language", "Idioma de interfaz")}<select value={value.locale} onChange={(event) => change({ locale: event.target.value as Preferences["locale"] })}>
            <option value="en">English</option><option value="es">Español</option></select></label>
          <label>{t("Receive translations in", "Recibir traducciones en")}<select value={value.language} onChange={(event) => change({ language: event.target.value as Language })}>{Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
          <label>{t("Original language", "Idioma de origen")}<select value={value.source} onChange={(event) => change({ source: event.target.value as Preferences["source"] })}>
            <option value="auto">{t("Detect automatically", "Detectar automáticamente")}</option>
            {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select></label>
          <label className="check"><input type="checkbox" checked={value.captions} onChange={(event) => change({ captions: event.target.checked })} />{t("Show voice captions", "Mostrar subtítulos de voz")}</label>
        </>}
        {section === "audio" && <>
          <h2>{t("Voice and audio", "Voz y audio")}</h2>
          <label>{t("OpenAI voice", "Voz de OpenAI")}<select value={value.voice} onChange={(event) => {
            voiceAttempt.current++;
            stopPlayback();
            setVoiceStatus("idle");
            change({ voice: event.target.value as Preferences["voice"] });
          }}>
            {supportedVoices.map((voice) => <option key={voice} value={`openai:${voice}`}>{voice} · {voice === "coral" ? t("soft", "suave") : voice === "alloy" ? t("even", "equilibrada") : voice === "marin" ? t("clear", "clara") : t("full", "plena")}</option>)}
          </select></label>
          <p className="muted">{t("The preview uses the selected voice and your reception language. Audio is AI-generated.", "La prueba usa la voz seleccionada y tu idioma de recepción. El audio se genera con IA.")}</p>
          <div className="actions"><button className="primary" disabled={value.translatedVolume === 0 || voiceStatus === "loading" || voiceStatus === "playing"} onClick={testVoice}>{t("Test voice", "Probar voz")}</button>
            {(voiceStatus === "loading" || voiceStatus === "playing") && <button onClick={() => { voiceAttempt.current++; stopPlayback(); setVoiceStatus("idle"); }}>{t("Stop preview", "Detener prueba")}</button>}
          </div>
          {value.translatedVolume === 0 && <small>{t("Raise translated voice volume to hear the preview.", "Subí el volumen de voz traducida para escuchar la prueba.")}</small>}
          {voiceStatus !== "idle" && <p role="status" className={voiceStatus === "error" ? "error-text" : ""}>{voiceStatus === "error" ? describeVoiceError(voiceError ?? "voice_interrupted", t)
            : voiceStatus === "loading" ? t("Preparing voice…", "Preparando voz…") : voiceStatus === "playing"
              ? t("Playing preview…", "Reproduciendo prueba…") : t("Preview finished.", "Prueba finalizada.")}</p>}
          <label>{t("Translated voice volume", "Volumen de voz traducida")} · {Math.round(value.translatedVolume * 100)}%<input type="range" min="0" max="1" step=".05" value={value.translatedVolume} onChange={(event) => change({ translatedVolume: +event.target.value })} /></label>
          <label>{t("Original monitor volume · headphones only", "Volumen de monitoreo original · solo auriculares")} · {Math.round(value.originalVolume * 100)}%<input type="range" min="0" max="1" step=".05" value={value.originalVolume} onChange={(event) => change({ originalVolume: +event.target.value })} /></label>
          <label>{t("Synthesized speech speed", "Velocidad de voz sintetizada")} · {value.rate.toFixed(1)}×<input type="range" min=".7" max="1.4" step=".1" value={value.rate} onChange={(event) => change({ rate: +event.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={value.autoplay} onChange={(event) => change({ autoplay: event.target.checked })} />{t("Play translations automatically", "Reproducir traducciones automáticamente")}</label>
          <hr />
          <label>{t("Microphone", "Micrófono")}<select disabled={mic !== "idle"} value={value.microphoneId} onChange={(event) => change({ microphoneId: event.target.value })}>
            <option value="">{t("System default", "Predeterminado del sistema")}</option>
            {inputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t("Microphone", "Micrófono")} ${index + 1}`}</option>)}</select></label>
          <p className="muted">{t("Microphone permission", "Permiso de micrófono")} · {permission === "granted" ? t("Granted", "Concedido") : permission === "denied" ? t("Denied", "Denegado") : permission === "prompt" ? t("Not yet requested", "Pendiente") : t("Unknown", "Sin verificar")}</p>
          <div className="actions"><button onClick={() => void testMicrophone()}>{mic === "idle" ? t("Test microphone", "Probar micrófono") : t("Stop microphone", "Detener micrófono")}</button>
            <meter ref={meter} min={0} max={1} value={0} aria-label={t("Microphone input level", "Nivel de entrada")} /></div>
          <p className="muted">{t("The microphone test measures input locally.", "La prueba del micrófono mide la entrada en este dispositivo.")}</p>
          {supportsOutput && <label>{t("Speaker output", "Salida de audio")}<select value={value.outputId} onChange={(event) => {
            const id = event.target.value;
            const apply = id ? unlockPlayback().then(() => onOutputChange(id)) : onOutputChange("");
            void apply.then(() => { change({ outputId: id }); setOutputStatus(""); }).catch(() =>
              setOutputStatus(t("This browser denied access to that output.", "El navegador denegó acceso a esa salida.")));
          }}><option value="">{t("System default", "Predeterminado del sistema")}</option>
            {output.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t("Output", "Salida")} ${index + 1}`}</option>)}</select></label>}
          {!supportsOutput && <p className="muted">{t("Output follows your system settings in this browser.", "En este navegador, la salida sigue la configuración del sistema.")}</p>}
          {outputStatus && <p role="status" className="error-text">{outputStatus}</p>}
        </>}
        {section === "appearance" && <>
          <h2>{t("Appearance and accessibility", "Apariencia y accesibilidad")}</h2>
          <p>{t("Obsidian theme", "Tema obsidiana")}</p>
          <label>{t("Text size", "Tamaño de texto")}<select value={value.textScale} onChange={(event) => change({ textScale: event.target.value as Preferences["textScale"] })}>
            <option value="regular">{t("Regular", "Normal")}</option><option value="large">{t("Large", "Grande")}</option>
          </select></label>
          <label className="check"><input type="checkbox" checked={value.reducedMotion} onChange={(event) => change({ reducedMotion: event.target.checked })} />{t("Reduce motion", "Reducir movimiento")}</label>
          <p className="muted">{t("Puente also respects your system's reduced-motion setting. Controls are reachable by keyboard.", "Puente también respeta la preferencia de movimiento reducido del sistema. Los controles se pueden usar con teclado.")}</p>
        </>}
        {section === "privacy" && <>
          <h2>{t("Privacy and memory", "Privacidad y memoria")}</h2>
          <label className="check"><input type="checkbox" checked={value.saveAfterStop} onChange={(event) => change({ saveAfterStop: event.target.checked })} />
            {t("Save interpreter text when I choose Stop and save", "Guardar el texto del intérprete cuando elija Detener y guardar")}</label>
          <p className="muted">{t("Recording consent is requested each time. Puente stores authorized text and notes. Voice recordings are not stored here.", "Se solicita consentimiento para cada grabación. Puente guarda texto y notas autorizados. Las grabaciones de voz no se almacenan aquí.")}</p>
          <p className="muted">{t("Invited members can read shared room content. Personal exports and deletion apply only to your own memory.", "Las personas invitadas pueden leer el contenido compartido de sus salas. La exportación y eliminación personales se aplican a tu propia memoria.")}</p>
          <div className="actions">{exportData && <button disabled={busy} onClick={() => void run(exportData, t("Export ready.", "Exportación lista."))}>{t("Export personal memory", "Exportar memoria personal")}</button>}
            {deleteData && <button className="danger" disabled={busy} onClick={() => {
              const confirmed = window.prompt(t("This permanently deletes your personal memories. Enter PUENTE to confirm.", "Esto elimina permanentemente tus recuerdos personales. Escribí PUENTE para confirmar."));
              if (confirmed === "PUENTE") void run(deleteData, t("Personal memory deleted.", "Memoria personal eliminada."));
            }}>{t("Delete personal memory", "Eliminar memoria personal")}</button>}</div>
        </>}
        {section === "about" && <>
          <h2>{t("About Puente", "Información de Puente")}</h2><p>PUENTE · {version}</p>
          <p>{t("Beyond Language · Supabase Builder Day", "Beyond Language · Supabase Builder Day")}</p>
          <details><summary>{t("Credits and licenses", "Créditos y licencias")}</summary>
            <p><a href="https://svs.gsfc.nasa.gov/30878/" target="_blank" rel="noreferrer">Black Marble 2016 · NASA Goddard Space Flight Center</a>. {t("Processing and animation by Joshua Stevens. VIIRS / Suomi NPP.", "Procesamiento y animación de Joshua Stevens. VIIRS / Suomi NPP.")}</p>
            <p><a href="https://www.nasa.gov/nasa-brand-center/images-and-media/" target="_blank" rel="noreferrer">{t("NASA media usage guidelines", "Pautas de uso de imágenes de NASA")}</a> · <a href="https://lucide.dev/license" target="_blank" rel="noreferrer">Lucide · ISC</a></p>
          </details>
          <details><summary>{t("Privacy notice", "Aviso de privacidad")}</summary><p>{t("Microphone audio and text submitted for translation or synthesis are sent to OpenAI. Personal records and account preferences are stored in Supabase. Guests retain local preferences on this browser.", "El audio del micrófono y el texto enviados para traducción o síntesis se procesan en OpenAI. Los registros personales y las preferencias de cuenta se guardan en Supabase. Las preferencias de invitado quedan en este navegador.")}</p></details>
          <details><summary>{t("Terms of use", "Condiciones de uso")}</summary><p>{t("Record and share only content you have permission to use. Invitations are for their intended recipients. Verify important translations before relying on them.", "Grabá y compartí solo contenido que tengas permiso de usar. Enviá las invitaciones solo a sus destinatarios. Verificá las traducciones importantes antes de confiar en ellas.")}</p></details>
          {diagnostics && <a href="/diagnostics">{t("Communication diagnostics", "Diagnóstico de comunicación")}</a>}
        </>}
        {saveAccount && ["language", "audio", "appearance", "privacy"].includes(section) && <div><button className="quiet" disabled={busy} onClick={() => void run(saveAccount, t("Preferences saved to your account.", "Preferencias guardadas en tu cuenta."))}>{t("Save to my account", "Guardar en mi cuenta")}</button></div>}
        {actionStatus && <p role="status" className="notice">{actionStatus}</p>}
      </div>
    </div>
  </section>;
}
