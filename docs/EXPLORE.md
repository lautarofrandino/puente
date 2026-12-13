# Explorar · Fase 3.2 · Escucha e interpretación

> [Fase 9](FASE_9.md) actualiza latencia, finalización inmediata, recuperación por sesión y análisis autorizado.

## Qué se conserva

/learn abre la misma pantalla que /explore. El intérprete usa WebRTC con OpenAI, la cola de voz y lib/segment-capture. Eventos agrupa por nombre y fecha. La biblioteca incluye las últimas 100 sesiones de todas las áreas. Se puede importar texto UTF-8 en TXT o Markdown de hasta 6000 caracteres y 24000 bytes. Las importaciones conservan el adaptador de Memoria y los RPC previos.

## Duración, captura y consumo

Los antiguos cortes de 30 minutos y 150 segundos eran temporizadores de la aplicación. El selector permite 30, 60, 120 y 180 minutos totales. El reloj de corte sigue corriendo en pausa para limitar la conexión. La duración visible cuenta escucha activa. Al recuperar se descuenta el tiempo activo guardado.

La aplicación intenta primero la conexión WebRTC. La voz y velocidad de síntesis personalizadas se aplican al respaldo. Elegir idioma de origen ya no fuerza el respaldo. lib/listening-cycle negocia una conexión de reemplazo cada 46 minutos si queda tiempo. Es una decisión local pendiente de medir con el proveedor. La nueva pista permanece desactivada hasta el relevo. Se deshabilita la anterior y se esperan los últimos textos hasta tres segundos. Si se interrumpe el transporte, pasa a captura por segmentos mientras intenta volver. Una caída puede dejar un hueco antes de detectarse o cortar voz al cambiar la salida.

La cuota SQL vigente admite cinco solicitudes live y quince translate por usuario y día, compartidas con otros usos. La ruta ideal de 180 minutos utiliza cuatro solicitudes live. Los reintentos y las pruebas previas consumen margen. Un 429 detiene los reintentos automáticos de renovación. La tarifa de [Realtime Translate](https://developers.openai.com/api/docs/models/gpt-realtime-translate) es por minuto. La transcripción, la traducción por segmentos, la síntesis de voz y el análisis pueden generar otros consumos. No se contrataron servicios ni se elevaron cuotas.

El respaldo descarta silencio y corta en pausas de unos 450 ms a partir de tres segundos, o a los diez segundos. Traduce con hasta 400 caracteres previos para conservar el contexto. Las pausas cortas pueden agotar antes la cuota. Quince bloques completos de voz equivalen a unos 150 segundos si toda la cuota está disponible. El límite práctico sigue vigente. El audio pendiente se conserva en RAM, hasta siete bloques y 65 segundos de espera por solicitud. El respaldo no cubre desconexiones largas, cierre del navegador o suspensión del sistema. Usar auriculares y elegir Uso auriculares para mantener la captura durante la reproducción por tramos.

## Persistencia y recuperación

El permiso de micrófono y la autorización para guardar son independientes. Desde el primer texto autorizado hay copia local cada cinco segundos y al salir de página, y sincronización en Supabase al inicio, aproximadamente cada 30 segundos si cambia el contenido y al volver la red. Sin autorización progresiva, solo Guardar sesión escribe en Memoria. Revisar un borrador antiguo por sí solo no lo sube. El navegador mantiene una copia por usuario sin cifrado adicional. En equipos compartidos eliminar la copia local. La copia remota se elimina por separado desde Memoria.

lib/listening-store utiliza una fila privada en puente_sessions con UUID estable y RLS del propietario. Comprueba la revisión anterior y verifica la revisión escrita si se pierde la respuesta. Ante conflicto conservar el borrador y revisar la versión remota antes de continuar. No editar desde dos pestañas. El guardado final espera las escrituras anteriores. La recuperación requiere la misma identidad, también en invitados.

La cronología completa de escuchas nuevas vive en notes.explore.listening.segments. Las columnas de texto mantienen hasta 90000 caracteres por lado para compatibilidad. La cronología evita el límite anterior de dos horas de las marcas y 500 segmentos por RPC. Consumidores nuevos deben reconstruir con expandListening. La API de resumen y preguntas recibe evidencia cronológica completa, sin notas personales, hasta 1500 fragmentos y 500000 bytes de evidencia JSON. Por encima se rechaza el análisis antes de gastar cuota. La consulta en vivo selecciona evidencias de la sesión en curso según la pregunta y la distribución temporal. No hay garantía de que la IA destaque cada detalle.

## Decisiones de audio

El selector técnico anterior recordaba una caída y podía relegar todas las escuchas a bloques de diez segundos. También se activaba con una voz, velocidad u origen personalizados. El código permitía enviar el micrófono a los altavoces si el volumen de monitorización guardado era positivo. El respaldo leía incluso texto idéntico al original. Son rutas comprobadas en el código. Queda por aislar la causa acústica en el dispositivo del usuario.

Se retiró la salida de monitorización. La captura pide cancelación de eco, reducción de ruido y control de ganancia al navegador. La pista remota reproduce la traducción generada por IA. Solo el respaldo sintetiza con la cola compartida. Al recuperar la pista se cancela esa cola. Se deduplican eventos por su identificador y tramos por su inicio. Una repetición sin identificador puede ser discurso legítimo. El reproductor compara origen y destino y omite frases iguales. Si el sistema tiene un detector de idioma instalado se usa localmente con confianza mínima del 86 %. La coincidencia textual ayuda cuando falta detección. Puede oírse el comienzo antes de reconocer el idioma. Para evitarlo elegir el idioma de origen al conocerlo. Con los idiomas iguales todavía se procesa audio y consume cuota.

Se mantiene [traducción directa de OpenAI](https://developers.openai.com/api/docs/guides/realtime-translation/) por la pista de voz y los textos incrementales en una sola conexión. [Transcripción incremental](https://developers.openai.com/api/docs/guides/realtime-transcription) seguida de traducción y síntesis separadas permitiría controlar cada etapa y demorar la voz hasta conocer el idioma. También requiere sincronizar tres flujos y contabilizar más operaciones. La ruta por tramos cubre fallos sin un servicio adicional.

La interfaz guarda localmente por identidad los idiomas de la escucha, el uso de voz y los subtítulos. El permiso de captura, la autorización de guardado y el uso de auriculares se confirman en cada sesión. El selector Uso auriculares informa a la aplicación del aislamiento acústico. El usuario debe conectar y elegir la salida física en el sistema. El idioma de interfaz se cambia en Ajustes. Geist se carga desde la versión instalada de Next. Revisar la ruta de la fuente al actualizar Next.

## Evidencias y consultas

Durante la escucha, la consulta tiene su propio controlador de cancelación. Envía hasta 200 fragmentos dentro de 14500 caracteres serializados. La sesión guardada conserva su cronología y la lengua de origen cuando se conoce. En Memoria, Fuentes permite elegir sesión, evento por nombre y fecha o biblioteca de Explorar. La biblioteca consulta hasta 500 sesiones de tipo event por propietario, en páginas de 20 ordenadas por UUID. Excluye borradores, conversaciones, equipos y notas privadas. La selección usa términos de la pregunta y muestreo temporal, con 24000 caracteres por sesión y 80000 totales. Se informa cuando se reduce la muestra. La búsqueda léxica puede omitir referencias entre idiomas. Las marcas de tiempo corresponden al comienzo del fragmento, con precisión aproximada. El servidor valida los índices. Comprobar en la fuente si la interpretación de la IA es correcta.

## Medición y comparación

Objetivos pendientes de verificar

| Métrica | Objetivo |
| --- | --- |
| Primer subtítulo | Menos de 1 segundo |
| Primera traducción útil | 1 a 2 segundos |
| Inicio de audio traducido | 1 a 3 segundos |
| Continuidad | 3 horas sin pérdidas ni duplicados |

Tiempos de respuesta muestra n, p50 y p95 en milisegundos, en memoria y sin telemetría externa. Se mide desde actividad acústica tras 1,8 s de silencio hasta el primer texto, el avance de la traducción o la señal de salida. En respaldo los dos textos llegan juntos. No se mide el retardo Bluetooth ni se juzga si las primeras palabras son útiles. El ruido y frases solapadas pueden sesgar los resultados. Anotar las cifras antes de finalizar. Comparar 20 frases autorizadas por dirección con el mismo dispositivo, volumen y red. Incluir nombres, cifras y negaciones. Contar aciertos, omisiones, repeticiones, cortes y consumo del panel del proveedor. Usar como referencia el [modo Escucha de Google Translate](https://support.google.com/translate/answer/6142474/?co=GENIE.Platform%3DAndroid&hl=en) cuando esté disponible. La comparación hasta ahora es funcional y documental. Falta la medición lado a lado.

## Validación en la Mac

Confirmar primero que Supabase y OpenAI corresponden a desarrollo. Si puente-global sigue sin clasificar, detenerse antes de enviar datos. No usar SQL Editor ni aplicar migraciones.

En Ghostty ejecutar

```sh
cd ~/Developer/puente
npm run dev
```

1. Abrir la dirección Local que imprime Next con /explore. Usar contenido autorizado y auriculares. Elegir Uso auriculares y comprobar español a inglés, inglés a español, japonés a español y español a español. En el último caso indicar el origen en Ajustes de sesión y verificar que solo aparecen subtítulos. Hacer una pregunta mientras sigue hablando la fuente. Activar guardado progresivo y comprobar que se muestran las dos confirmaciones de copia. En móvil usar únicamente Preview HTTPS de desarrollo.
2. En una prueba breve, marcar un momento y escribir una nota. Tras ver la copia en Supabase cerrar la pestaña. Volver con la misma cuenta, revisar el borrador y continuar. Para verificar independencia de la copia local, usar otro perfil del navegador con la misma cuenta permanente y la primera pestaña cerrada. Confirmar aislamiento con otra cuenta. No borrar datos de un invitado.
3. En otra prueba elegir 60 minutos. Usar una frase identificable antes y después del minuto 46. Registrar retraso, texto repetido, audio cortado, eco y estado del micrófono. Finalizar y comprobar que Memoria muestra un solo registro con las dos frases y la nota. Consultar la última frase al asistente.
4. Reservar cuota para las pruebas de red y tres horas en días separados. Cortar la red diez segundos con el micrófono activo, volver y verificar los fragmentos. Para tres horas elegir 180 minutos y revisar los relevos de los minutos 46, 92 y 138 y una marca posterior a las dos horas. Anotar tiempos, cuota y fallos sin guardar credenciales ni conversaciones privadas.
5. Detener Next en Ghostty con Control+C.
