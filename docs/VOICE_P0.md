# PUENTE · Diagnóstico de voz

## Lo observado

En esta sesión había un proceso Next en el puerto 3000 con directorio de trabajo de PUENTE. Las peticiones desde el agente a localhost y 127.0.0.1 fallaron. Revisé el log de desarrollo de Next y los mensajes de navegador que registra. No encontré una respuesta de síntesis atribuible al intento informado. No tuve acceso a la pestaña Network de ese navegador.

Las tres variables previstas están presentes. El test autenticado se detuvo en Supabase Auth con AuthRetryableFetchError. La consulta de modelo y la petición directa de síntesis de OpenAI fallaron en resolución DNS antes de llegar al proveedor. No pude confirmar la validez de la clave, el saldo, el estado de la migración en la base conectada ni el audio audible.

En la versión anterior, una base que todavía desconocía la operación `speech` devolvía el mismo resultado que una cuota agotada. Además, un fallo en cualquier etapa llegaba a Ajustes como el mismo mensaje. El endpoint `POST /api/puente/voice` ahora informa el motivo y comprueba que OpenAI devolvió WAV PCM con señal antes de responder con audio. La verificación en proceso del endpoint compilado, con respuestas controladas de Supabase y OpenAI, comprobó 503 para migración ausente, 429 para cuota y para facturación de OpenAI con códigos distintos, 502 para JSON inesperado y 200 con el WAV intacto. TypeScript, build, 20 unitarias y escaneo de secretos pasaron.

## Probar desde tu Mac

1. En Supabase, elegí el proyecto de **staging** al que apunta tu copia local de `.env.local`. Entrá en **SQL Editor → New query**. Si todavía está pendiente, ejecutá primero todo el archivo `20261211160000_puente_conversation_audio_quota.sql`. Después ejecutá `20261211170000_puente_voice_diagnostics.sql`. Si gestionás el esquema con Supabase CLI, aplicá en orden las migraciones pendientes a ese mismo proyecto de pruebas.
2. Dejá corriendo `npm run dev`. En otra pestaña de Ghostty ejecutá `npm run test:live -- --voice-only http://localhost:3000`. El resultado exitoso incluye duración y pico de señal PCM. El test autenticado separa el endpoint de la interfaz.
3. Si pasa, abrí **Ajustes → Voz y audio**, seleccioná la salida predeterminada, subí voz traducida al 70 % y pulsá **Probar voz** con la pestaña activa. Probá coral y marin. Confirmá que suena por el dispositivo seleccionado en **Configuración del Sistema → Sonido → Salida**.
4. Si falla, abrí DevTools → **Network**, filtrá `/api/puente/voice` y repetí. Anotá el estado HTTP y el campo `code` de **Response**. Si recibe 200 pero no se escucha, anotá el aviso en Ajustes y el código de **Console**. Si no llega a OpenAI, compará con la salida del test de Ghostty. No compartas las cabeceras de autorización ni el contenido de `.env.local`.
5. `voice_provider_billing` identifica una respuesta de OpenAI por cuota. Revisá Billing y los límites del proyecto al que pertenece la clave. `voice_provider_auth` corresponde a la credencial o acceso al proyecto. `voice_autoplay` corresponde al navegador; tocá de nuevo el botón con la pestaña activa. `voice_output_device` identifica una salida que el navegador no pudo seleccionar.

Ajustes prueba exclusivamente la voz seleccionada de OpenAI. Conectar, Aprender y Construir comparten la cola de síntesis. Si usan una voz local compatible del navegador, lo indican junto con el motivo del respaldo. Las rutas con audio nativo de WebRTC conservan su transporte.

El modelo vigente en este código es `gpt-4o-mini-tts`. OpenAI documenta las voces coral, alloy, marin y cedar y el formato WAV en su [referencia de síntesis](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create). El modelo tiene retiro anunciado para el 6 de enero de 2027. El reemplazo recomendado usa otro flujo de la API y queda fuera de esta corrección.
