# PUENTE · Interpretación continua y Memoria

La configuración local no habilitaba la prueba del commit 571539e. El flujo WebRTC está ahora disponible de forma predeterminada, identificado como prueba, y se puede ocultar con `NEXT_PUBLIC_PUENTE_STREAMING_PREVIEW=0`. Por frases y Por turnos siguen disponibles. Las voces sintetizadas por petición conservan el proveedor, los endpoints y las cuotas actuales.

En la prueba, una dirección se mantiene mientras el micrófono transmite. La pista remota puede reproducirse simultáneamente con la captura tras confirmar el uso de auriculares. El motor compartido aplica deduplicación por ID de evento, cancela la captura al pausar o finalizar y muestra escucha, interpretación o reproducción según los eventos y la energía de la pista de salida. Una interrupción de transporte admite una reapertura automática; si persiste se usa el modo por frases. Se conservan los tramos ya incorporados. La voz durante una caída o los deltas todavía incompletos pueden perderse. No hay almacenamiento de audio crudo ni una cola de retransmisión de micrófono. La prueba renueva la conexión automáticamente a los 12 minutos y conserva el límite de emisión de credenciales existente. La transición puede dejar un hueco breve de captura; si no consigue otra conexión, continúa por frases.

La prueba interpreta una dirección por sesión, con un solo micrófono y hablante seleccionado. Para alternar el hablante se pausa y reanuda en la otra dirección. El proveedor recomienda una pista por hablante y una sesión por destino para interpretación bidireccional simultánea. [OpenAI Realtime Translation](https://developers.openai.com/api/docs/guides/realtime-translation)

## Memoria en staging

1. Aplicar `20261211180000_puente_conversation_checkpoints.sql` después de las migraciones anteriores en el proyecto de staging.
2. En el editor SQL de staging, ejecutar `supabase/tests/puente_conversation_checkpoints.sql` con dos usuarios de prueba ya existentes. El script comprueba reintentos, orden e aislamiento y revierte sus escrituras.
3. Con la aplicación en desarrollo, entrar a Conectar → En persona y activar «Ambas personas autorizamos guardar la conversación». El permiso de almacenamiento es independiente del permiso para procesar audio.
4. Verificar desde una segunda pestaña con la misma identidad que el texto aparece en Memoria antes de finalizar. Después cerrar una pestaña de sesión de prueba, reabrir Conectar y comprobar que se reintentan los checkpoints autorizados pendientes.
5. Verificar que una conversación sin permiso no aparece en Supabase ni en el almacenamiento local del navegador. Desactivar el guardado durante otra conversación. Los checkpoints ya autorizados siguen en Memoria y se pueden eliminar desde allí; las nuevas intervenciones no se guardan hasta volver a autorizar.

Cada conversación usa un UUID estable. Los fragmentos ocupan una posición idempotente. Por turnos y Por frases se guardan al obtener texto de ambos lados. En streaming se toman prefijos completos de ambas pistas, con el resto a la espera del cierre. Los grupos de texto de streaming conservan el orden de cada pista y no representan una alineación palabra por palabra. Al confirmar el cierre, también se incorpora el texto restante disponible. La cola local solo contiene texto autorizado pendiente, está aislada por identidad y al volver a entrar se descartan entradas de más de 24 horas. La copia de Supabase conserva fecha, duración, participantes identificados por lado, idiomas y texto. La finalización usa el resumen existente, con ideas, decisiones y tareas.

## Prueba real de diez minutos

En Ghostty:

```zsh
NEXT_PUBLIC_PUENTE_AUDIO_DIAGNOSTICS=1 npm run dev
npm run test:live -- --realtime-only http://localhost:3000
npm run test:live -- --voice-only http://localhost:3000
```

Ejecutar los dos tests desde una segunda terminal. En el navegador abrir Conectar → En persona, poner auriculares, elegir idioma y aceptar la salida hablada con auriculares. Mantener diez minutos de conversación o lectura en una dirección. Leer una parte mientras suena la interpretación y verificar que se traduce también. Desconectar y reconectar la red una vez para comprobar la recuperación o el respaldo. Medir tiempo desde apertura hasta el primer subtítulo y hasta la primera señal de voz remota en el diagnóstico de desarrollo. Confirmar la escucha con tus oídos. Revisar texto y conteo de checkpoints en Memoria. Repetir visualmente en móvil y capturar ambas vistas.

## Resultados

Pasaron TypeScript, compilación, 29 unitarias y escaneo de secretos. Las pruebas de red en este entorno se detuvieron en Supabase Auth, la consulta de OpenAI falló por DNS y no hubo acceso al servidor localhost. Chrome headless abortó en ambos tamaños. El usuario confirmó que las voces funcionaban antes del cambio. La escucha, las latencias reales, el ensayo completo de diez minutos, el SQL en staging y las capturas siguen pendientes. No se modificó Inicio, AION-SF ni producción.
