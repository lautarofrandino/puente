# Área 01 — Motor de comunicación universal

## Auditoría y evidencia

| Etapa | Evidencia |
| --- | --- |
| Identidad, texto, transcripción guardada y resumen | El founder reportó ocho pruebas reales aprobadas en el prototipo anterior. En esta rama, el smoke real se detiene en Auth desde Codex. |
| Error Realtime | El log local del prototipo registró un HTTP 400 de OpenAI encapsulado como 502. No se conservó su cuerpo. El endpoint GA y el modelo coinciden con la referencia actual. El motivo exacto del rechazo no está demostrado. |
| Voz inaudible | La ruta anterior dependía de voces instaladas y descartaba rechazos de autoplay. El pipeline actual usa salida Web Audio desbloqueada en gesto de usuario, voz sintetizada y fallback local compatible. La salida física necesita una prueba en el dispositivo. |
| Rendimiento | Antes se renderizaba por cada delta y varias solicitudes de sala podían solaparse. Ahora se conserva el texto íntegro en memoria, se agrupa su renderizado y se comparte caché de traducción para receptores del mismo idioma por instancia. |
| Seguridad | Auth y cuotas se verifican antes del proveedor. Las lecturas de sala y Memoria siguen sus políticas de Supabase. El audio no constituye un adjunto persistente. |

## Módulos reutilizables

| Responsabilidad | Módulo |
| --- | --- |
| Micrófono, permisos, entrada original | `lib/audio-capture.ts` abre el micrófono con supresión de eco y ofrece monitoreo local apagado por defecto. |
| Actividad y captura por segmentos | `lib/voice-activity.ts` usa un umbral conservador de energía. `lib/segment-capture.ts` captura PCM, limita la cola, preserva los tiempos y omite silencio en Escuchar. |
| Transcripción, detección, traducción y voz | `lib/communication-provider.ts` concentra los endpoints y modelos de OpenAI. La detección en segmentos se infiere del original junto con su traducción. WebRTC recibe texto y audio directamente. |
| Solicitudes y medición | `lib/communication-client.ts` comparte Auth, transporte HTTP, cancelación, mediciones y un reintento acotado para segmentos. |
| Reproducción | `lib/playback.ts` controla la cola, el volumen, la cancelación y la voz de respaldo del navegador. |
| Transporte y ciclo de vida | `lib/realtime.ts` adapta WebRTC. Escuchar administra el ciclo de la sesión y cambia a segmentos en la misma sesión si cae WebRTC. Espacios usa Supabase Realtime para datos y presencia. |
| Persistencia | `lib/memory-adapter.ts` comparte los RPC que guardan texto y segmentos autorizados en Supabase. |
| Traducciones comunes a receptores | `lib/room-translation-cache.ts` conserva temporalmente los resultados por sala, mensaje, contenido e idioma bajo autorización previa. |

Texto a texto usa la ruta de traducción. Voz a texto usa captura por tramos o subtítulos de WebRTC. Voz a voz usa la pista traducida de WebRTC o el flujo segmentado con síntesis. Texto a voz usa el selector de voz y la cola común.

## Diagnóstico y aceptación

Desde Ghostty, ejecutá `npm run dev` y abrí `http://localhost:3000/diagnostics`. La página está disponible en modo desarrollo. Usa Auth y cuotas reales, y muestra únicamente diagnóstico estructurado de errores. El comprobante de credencial no muestra su valor. La comprobación de Memoria requiere un clic explícito y elimina la sesión de prueba.

1. Elegí Español. Grabá una frase autorizada en inglés, compará original y traducción y reproducí la voz. Repetí con idioma de destino inglés y una frase en español.
2. Probá WebRTC y el modo por segmentos. Desconectá y recuperá la red a mitad de una sesión. Verificá el texto ya recibido y que no queden pistas abiertas después de detener.
3. Abrí una sala con dos perfiles de navegador y enviá un original en cada dirección. Comprobá el aislamiento con un tercero sin membresía.
4. Guardá una sesión, verificá sus segmentos y volvé al historial. Probá una sesión prolongada en escritorio y teléfono.
5. Anotá los tiempos observados. La página registra preparación de captura/transporte, primera transcripción de WebRTC, tiempo del proveedor de transcripción, traducción y cabeceras de síntesis, viaje completo, decodificación y arranque programado de reproducción. Verificá físicamente que el sonido se oye. No hay mediciones de latencia de los proveedores desde este entorno.

## Dependencias y decisiones abiertas

Supabase Auth, PostgreSQL y Realtime, junto a OpenAI, son necesarios en el entorno de pruebas. GitHub y Vercel participan en la entrega. No se aplican migraciones nuevas para este cambio.

Supabase Realtime sincroniza datos y presencia. Un futuro transporte grupal debe evaluar LiveKit para pistas WebRTC y un trabajador que reciba audio autorizado y publique por idioma. Esa prueba debe incluir red degradada, dos hablantes simultáneos, revocación de membresía y costes. [LiveKit Media](https://docs.livekit.io/transport/media/)

El endpoint de traducción usa credenciales efímeras y un canal SDP dedicado. El adaptador de voz conserva `gpt-4o-mini-tts` mientras el endpoint de Speech siga disponible. OpenAI documenta su retirada el 6 de enero de 2027, con migración a una API Realtime distinta. Es un bloqueo de mantenimiento antes de ampliar el despliegue. [Realtime Translation](https://developers.openai.com/api/docs/guides/realtime-translation) · [Speech y retirada del modelo](https://developers.openai.com/api/docs/guides/text-to-speech)
