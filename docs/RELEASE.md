# PUENTE · Fase 7 · Preparación para el lanzamiento

> [Fase 9](FASE_9.md) contiene las condiciones vigentes, el único SQL nuevo, OAuth, pruebas de voz y protocolo de aceptación.

> Documento histórico de fase 7. El [informe de fase 8](FASE_8.md) reemplaza estas tarifas, modelos y pasos de aceptación.

Revisión del 12 de diciembre de 2026. El build pasó los controles locales. La aceptación en desarrollo HTTPS sigue pendiente. No publicar en producción sobre la base de este informe.

## Verificación reproducible

Desde la raíz del proyecto con las dependencias instaladas y la configuración local ya preparada, ejecutar `npm run check:release`. Encadena TypeScript, pruebas unitarias, build optimizado, comprobación del build y escaneo de secretos. No despliega, ejecuta SQL ni envía audio a un proveedor. La comprobación espera que las rutas tengan configuración de servidor y rechacen requests sin sesión con 401. Un 503 puede indicar configuración ausente. No copiar claves al repositorio.

- 113 pruebas aprobadas. Las de contrato usan el cliente de Supabase y el adaptador de OpenAI con transporte HTTP simulado. Cubren texto, emisión de credenciales efímeras, transcripción y síntesis WAV, límites de tamaño, autenticación, cuotas y errores. El audio es sintético.
- `npm run check:build` prueba en proceso el último build. Usa las utilidades de solicitudes de Next instaladas y desactiva fetch externo. Verifica 16 respuestas 200 para ocho rutas en español e inglés, incluida /learn. Espera dos 404 para /diagnostics y una ruta inexistente y tres 401 para la API sin sesión. Comprueba políticas de respuesta y examina recursos estáticos en busca de secretos de servidor. Revisar esta prueba si cambia la versión de Next.
- El escaneo de secretos incluye archivos de trabajo, índice e historial de Git. No prueba la configuración de Vercel. La instalación de dependencias directas se comprobó con npm ls. El registro de npm no respondió por DNS. La consulta offline sin hallazgos no permite descartar avisos recientes. Repetir `npm audit --omit=dev` con red.
- Quedan fuera del resultado local el navegador, la hidratación interactiva, los dispositivos, RLS real, la cuenta del proveedor y los despliegues remotos.

## Privacidad y consumo

Las respuestas de las tres API indican private, no-store. El sitio no envía Referer y limita el micrófono al propio origen. Se deshabilitan cámara y geolocalización. La política de contenido limita marcos, objetos y URL base. Verificar el micrófono en una pestaña HTTPS directa. Los enlaces de invitación aún pueden quedar en el historial del navegador o en registros del alojamiento.

El lector limita bytes antes de interpretar JSON o formularios, incluso sin Content-Length. Se conservan los topes de 20000 caracteres para la petición principal y 8000 para la de voz. Síntesis admite hasta 1200 caracteres de texto. Los segmentos de audio deben ser PCM mono de 16 bits, con tamaños coherentes, hasta 11 segundos y 2600000 bytes.

Solo una respuesta booleana afirmativa de cuota habilita la operación. Si falta puente_consume_voice, la API devuelve 503 sin cargar esa solicitud a traducción. Las consultas de equipo verifican membresía y obtienen las fuentes antes de consumir cuota. Las traducciones idénticas del mismo espacio e idioma reutilizan la caché del proceso hasta diez minutos. Los errores inesperados de la ruta principal ya no registran el texto del error. Responses usa store=false. Esto no acredita la política de retención del proveedor.

Tras la confirmación y el borrado en Supabase se eliminan los registros de recuperación correspondientes al propietario en este dispositivo. Se preservan otras identidades, preferencias y espacios compartidos. La operación individual conserva los demás borradores. Si el navegador bloquea el acceso al almacenamiento se indica que puede quedar una copia local. Otras pestañas, dispositivos y solicitudes ya enviadas requieren comprobación independiente. No hay borrado distribuido atómico.

## Presupuesto de referencia

La [función SQL local](../supabase/migrations/20261211160000_puente_conversation_audio_quota.sql) define por usuario y día UTC 5 emisiones live, 15 translate, 10 summarize, 20 ask, 100 room_translate, 10 room_summary, 100 speech y 100 conversation_audio. Además limita a 20 operaciones por usuario por minuto y a 120 por minuto para el conjunto de invitados. La síntesis usa el [RPC de voz](../supabase/migrations/20261211170000_puente_voice_diagnostics.sql). Verificar la configuración efectiva en desarrollo. Una operación puede producir varias solicitudes al proveedor. Las cuotas por usuario no fijan un máximo monetario global.

Usar `npm run costs` o, con cantidades medidas, `npm run costs -- liveMinutes=60 transcribeMinutes=10 textInput=30000 textOutput=6000`. Es una estimación parcial en USD. Para evitar doble conteo, indicar en textInput solo tokens sin caché. La cantidad de minutos debe corresponder al audio facturable. Las tarifas se tomaron de las fichas oficiales el 12 de diciembre de 2026.

| Modelo | Unidades de la calculadora | Tarifa USD |
| --- | --- | --- |
| [Realtime Translate](https://developers.openai.com/api/docs/models/gpt-realtime-translate) | liveMinutes | 0,034 por minuto |
| [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe) | transcribeMinutes | 0,0045 por minuto de archivo |
| [GPT-4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini) | textInput, cachedInput, textOutput | 0,40, 0,10 y 1,60 por millón de tokens |
| [GPT-4o mini TTS](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts) | voiceInput, voiceOutput | 0,60 por millón de tokens de texto y 12 por millón de tokens de audio |

Solo la traducción en vivo de 30, 60, 120 o 180 minutos cuesta aproximadamente 1,02, 2,04, 4,08 o 6,12 USD. No incluye transcripción opcional de la entrada en vivo, infraestructura, impuestos, reintentos ni consumos fuera de las cantidades indicadas. No se midió facturación real. Revisar gastos y límites del proyecto antes de ampliar el acceso.

## Condiciones pendientes

1. Confirmar GitHub, SHA del Preview y entorno de desarrollo aislado. Mantener puente-global fuera de las pruebas hasta clasificarlo.
2. Ejecutar la prueba desechable y validar únicamente la migración incremental de [Construir](BUILD.md) en desarrollo. PostgreSQL local falló en initdb por shmget. Fase 7 no agrega migraciones.
3. Completar el [protocolo de integración](INTEGRATION.md). Verificar con cuentas independientes, borrado y reingreso, conexiones interrumpidas, audio físico y sesiones prolongadas. El entorno denegó abrir un puerto local y Chrome y Chromium terminaron con 134 y 133.
4. El [calendario oficial de retiros](https://developers.openai.com/api/docs/deprecations) anuncia el 6 de enero de 2027 para gpt-4o-mini-tts y el 14 de enero de 2027 para gpt-4.1-mini. Evaluar en desarrollo gpt-realtime-2.1-mini y gpt-6-luna respectivamente, incluidos contrato de audio, latencia, calidad, cuotas y costo. No asumir compatibilidad directa. El control local advierte hoy y falla a partir de cada fecha si el modelo sigue configurado. No se cambiaron modelos, credenciales ni servicios.
