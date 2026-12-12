# PUENTE · Conectar y streaming

## Dirección y diseño

El historial muestra idioma detectado de origen e idioma receptor junto a cada intervención, con la traducción primero y el original desplegable. Cuando el proveedor no identifica el idioma, se indica explícitamente. Al asignar una frase ambigua a un participante, se vuelve a traducir hacia su receptor. La configuración de idioma hablado ya no autoriza a copiar el original como traducción.

En persona conserva selectores centrados, modalidad compacta, círculos que reaccionan a amplitud medida e historial con seguimiento opcional según la posición de lectura. El teclado y la configuración aparecen bajo demanda. Los nombres de idiomas se presentan en el idioma de la interfaz. El diagnóstico técnico requiere la variable pública `NEXT_PUBLIC_PUENTE_AUDIO_DIAGNOSTICS=1` y un servidor de desarrollo.

## Streaming de prueba

Para habilitarlo solo en la Mac, sin cambiar producción:

```zsh
NEXT_PUBLIC_PUENTE_STREAMING_PREVIEW=1 NEXT_PUBLIC_PUENTE_AUDIO_DIAGNOSTICS=1 npm run dev
```

En Conectar → En persona, elegí **Prueba de streaming** y asigná quién habla. Cada sesión abre una dirección y conserva la otra persona como receptora. La captura se transmite como pista WebRTC, los subtítulos llegan como deltas y la salida traducida llega como pista remota. Se descartan eventos con el mismo ID dentro de una ventana de 512 IDs. Si falla el establecimiento por un error transitorio, se hace un único reintento. Si falla el transporte se vuelve al modo por frases; un texto de streaming en curso puede descartarse al perder la conexión. Las sesiones se cierran a los cinco minutos en el cliente. Para alternar de hablante, pausá y reanudá con la otra dirección.

La pista Realtime queda silenciada hasta confirmar el uso de auriculares en los ajustes de conversación y activar Voz automática. Esta precaución reduce el riesgo de retroalimentación con un único micrófono. La salida del modelo Realtime y la síntesis configurable por frases son rutas distintas. Solo se añade al historial el original y la traducción disponibles al cerrar un flujo de prueba; se aplica el consentimiento de Memoria habitual. El cierre drena los eventos durante un máximo de tres segundos.

OpenAI documenta una sesión por dirección y pistas diferenciadas. Para la interpretación simultánea bidireccional se necesitan capturas separadas por participante y validación del aislamiento de audio. En persona ofrece esta prueba de una sola dirección por sesión, junto a Por frases y Por turnos. [Guía oficial de Realtime Translation](https://developers.openai.com/api/docs/guides/realtime-translation)

## Servicios

`audio-capture` prepara permisos y dispositivos. `segment-capture` y `realtime` son adaptadores de captura por frases y streaming. `realtime-events` normaliza y deduplica subtítulos. `communication-client` y `communication-provider` concentran peticiones autenticadas y acceso al proveedor. `playback` y `playback-queue` gestionan la síntesis por petición en Conectar, Aprender, Construir y la prueba de Ajustes. Preferencias y Memoria conservan sus contratos existentes. El streaming nuevo reutiliza el transporte que ya usa Aprender. Las salas remotas conservan sus mecanismos actuales.

## Validación

1. Con PUENTE abierto en desarrollo, ejecutar `npm run test:live -- --bilingual-only http://localhost:3000`, `npm run test:live -- --voice-only http://localhost:3000` y `npm run test:live -- --realtime-only http://localhost:3000`.
2. Confirmar con voz natural español → inglés e inglés → español en Por frases y Por turnos. Forzar una frase ambigua, elegir hablante y verificar la dirección. En el historial, revisar original, traducción y el intercambio de idiomas.
3. Habilitar el servidor de prueba arriba. Hablar al menos cinco minutos repartidos entre las dos direcciones, con auriculares. Revisar subtítulos antes de finalizar la intervención, interrupciones, reconexión, ausencia de realimentación, cierre de captura y guardado autorizado. El diagnóstico muestra el primer delta recibido y el primer umbral de energía medido en la pista remota desde el inicio. La escucha física se comprueba aparte.
4. Revisar controles y tomar capturas en escritorio y móvil.

En esta sesión pasaron TypeScript, build, 26 unitarias y escaneo de secretos. Una prueba con proveedor controlado verificó la dirección seleccionada en ambos sentidos. Las tres pruebas reales se detuvieron en Supabase Auth. La credencial directa falló antes de llegar a OpenAI con `ENOTFOUND`. Chrome headless abortó a 1440×900 y 390×844. La interpretación real, el audio, las latencias de un turno exitoso, la sesión de cinco minutos y las capturas quedan pendientes. El 502 histórico sigue sin reproducirse. No se cambió la síntesis operativa ni se aplicaron migraciones.
