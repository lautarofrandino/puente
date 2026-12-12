# Explorar · Fase 3

## Auditoría y decisiones

Aprender ya ofrecía captura, consentimiento, temporizador, pausa, marcas y consultas en vivo. Se conservan lib/realtime para WebRTC con OpenAI, lib/segment-capture para bloques de unos diez segundos, la cola de voz y las rutas de IA compartidas. /learn sigue abriendo /explore. Los límites actuales son 30 minutos en Realtime y 150 segundos por segmentos, sujetos a cuotas compartidas. La modalidad por segmentos tiene demora. Con auriculares se puede mantener el micrófono durante la reproducción. Sin esa opción la captura por segmentos se pausa al reproducir voz para evitar realimentación.

Faltaban la biblioteca por evento, notas personales, recuperación e importación. Los eventos se agrupan por nombre y fecha al guardar la primera sesión. La biblioteca usa las últimas 100 sesiones de todas las áreas. TXT y Markdown se leen como texto UTF-8 hasta 6000 caracteres y 24000 bytes. PDF y archivos de audio quedan pendientes.

Con permiso se escribe un borrador de texto cada cinco segundos y al salir de la página desde que hay transcripción o traducción. Hay un borrador por usuario en localStorage, sin cifrado adicional. Evitar equipos compartidos y grabaciones en pestañas paralelas. Se recupera para revisar y guardar. El audio y los fragmentos todavía en procesamiento no se recuperan.

El guardado final usa lib/memory-adapter y los RPC existentes. Una segunda escritura del propietario incorpora evento, notas y marcas en notes.explore. Si falla, reintentar en la sesión antes de cerrarla y comprobar que se conservan las notas. Las escrituras no son atómicas. El resumen conserva ese campo y usa la transcripción. Las notas personales no se incluyen en la consulta a la IA. El asistente consulta hasta 120 segmentos de Explorar y recorta la evidencia extensa. Verificar las citas contra el original.

## Prueba en la Mac

1. Confirmar que la configuración local apunta a desarrollo. Si el entorno de puente-global es incierto, detenerse antes de procesar contenido. No usar SQL Editor ni repetir migraciones.
2. En Ghostty ejecutar desde la carpeta del proyecto

```sh
cd ~/Developer/puente
npm run typecheck && npm run test:unit && npm run build && npm run check:secrets
npm run dev
```

3. Abrir la URL local indicada por Next con /explore en la misma Mac. Verificar también /learn. En móvil usar únicamente una Preview HTTPS conectada a desarrollo. Las solicitudes reales consumen cuota.
4. En Eventos iniciar una charla. Probar que sin consentimiento no se inicia la captura. Con auriculares, activar borrador y voz, hablar en inglés con destino español, pausar, reanudar, destacar y escribir una nota. Registrar demora hasta subtítulo y voz, actividad en silencio, eco y pérdidas. Probar selección manual del origen para el modo por segmentos. Revisar si persiste el 502 al solicitar credenciales Realtime con origen automático y voz predeterminada. Registrar solo estado HTTP y tiempos.
5. Recargar tras ver el borrador guardado. Revisar y guardar en Memoria. En otra charla probar Finalizar. Verificar un registro por sesión, fecha, marcas, notas, original, traducción y resumen. Preguntar algo presente y algo ausente. Verificar que otra cuenta no vea la sesión.
6. Importar un TXT autorizado del mismo evento y comprobar la agrupación y Aprendizajes. Probar un archivo incompatible. Confirmar que se rechaza antes del envío. Repetir sin autorizar borrador y comprobar que no se ofrece recuperación. Detener Next con Control+C.
