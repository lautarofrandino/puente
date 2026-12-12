# Explorar · Fase 3 · Escucha prolongada

## Qué se conserva

/learn abre la misma pantalla que /explore. El intérprete usa WebRTC con OpenAI, la cola de voz y lib/segment-capture. Eventos agrupa por nombre y fecha. La biblioteca incluye las últimas 100 sesiones de todas las áreas. Se puede importar texto UTF-8 en TXT o Markdown de hasta 6000 caracteres y 24000 bytes. Las importaciones conservan el adaptador de Memoria y los RPC previos.

## Duración, captura y consumo

Los antiguos cortes de 30 minutos y 150 segundos eran temporizadores de la aplicación. El selector permite 30, 60, 120 y 180 minutos totales. El reloj de corte sigue corriendo en pausa para limitar la conexión. La duración visible cuenta escucha activa. Al recuperar se descuenta el tiempo activo guardado.

Para sesiones largas usar origen automático, Coral a 1× y Realtime. El botón Sesión larga restaura esa configuración. lib/listening-cycle negocia una conexión de reemplazo cada 46 minutos si queda tiempo. Es una decisión local pendiente de medir con el proveedor. La nueva pista permanece desactivada hasta el relevo. Se deshabilita la anterior y se esperan los últimos textos hasta tres segundos. Si se interrumpe el transporte, pasa a captura por segmentos mientras intenta volver. Una caída puede dejar un hueco antes de detectarse o cortar voz al cambiar la salida.

La cuota SQL vigente admite cinco solicitudes live y quince translate por usuario y día, compartidas con otros usos. La ruta ideal de 180 minutos utiliza cuatro solicitudes live. Los reintentos y las pruebas previas consumen margen. Un 429 detiene los reintentos automáticos de renovación. La tarifa de [Realtime Translate](https://developers.openai.com/api/docs/models/gpt-realtime-translate) es por minuto. La transcripción, la traducción por segmentos, la síntesis de voz y el análisis pueden generar otros consumos. No se contrataron servicios ni se elevaron cuotas.

Segmentos descarta silencio y procesa bloques de hasta diez segundos. Quince bloques completos de voz equivalen a unos 150 segundos si toda la cuota está disponible. El límite práctico sigue vigente. El audio pendiente se conserva en RAM, hasta siete bloques y 65 segundos de espera por solicitud. El respaldo no cubre desconexiones largas, cierre del navegador o suspensión del sistema. Usar auriculares y activar su opción para mantener la captura durante la reproducción por segmentos.

## Persistencia y recuperación

El permiso de micrófono y la autorización para guardar son independientes. Desde el primer texto autorizado hay copia local cada cinco segundos y al salir de página, y sincronización en Supabase al inicio, aproximadamente cada 30 segundos si cambia el contenido y al volver la red. Sin autorización progresiva, solo Guardar sesión escribe en Memoria. Revisar un borrador antiguo por sí solo no lo sube. El navegador mantiene una copia por usuario sin cifrado adicional. En equipos compartidos eliminar la copia local. La copia remota se elimina por separado desde Memoria.

lib/listening-store utiliza una fila privada en puente_sessions con UUID estable y RLS del propietario. Comprueba la revisión anterior y verifica la revisión escrita si se pierde la respuesta. Ante conflicto conservar el borrador y revisar la versión remota antes de continuar. No editar desde dos pestañas. El guardado final espera las escrituras anteriores. La recuperación requiere la misma identidad, también en invitados.

La cronología completa de escuchas nuevas vive en notes.explore.listening.segments. Las columnas de texto mantienen hasta 90000 caracteres por lado para compatibilidad. La cronología evita el límite anterior de dos horas de las marcas y 500 segmentos por RPC. Consumidores nuevos deben reconstruir con expandListening. La API de resumen y preguntas recibe evidencia cronológica completa, sin notas personales, hasta 1500 fragmentos y 500000 bytes de evidencia JSON. Por encima se rechaza el análisis antes de gastar cuota. Las preguntas en vivo solo usan los últimos 8000 caracteres. No hay garantía de que la IA destaque cada detalle.

## Validación en la Mac

Confirmar primero que Supabase y OpenAI corresponden a desarrollo. Si puente-global sigue sin clasificar, detenerse antes de enviar datos. No usar SQL Editor ni aplicar migraciones.

En Ghostty ejecutar

```sh
cd ~/Developer/puente
npm run dev
```

1. Abrir la dirección Local que imprime Next con /explore. Usar contenido autorizado y auriculares. Activar guardado progresivo y comprobar que se muestran las dos confirmaciones de copia. En móvil usar únicamente Preview HTTPS de desarrollo.
2. En una prueba breve, marcar un momento y escribir una nota. Tras ver la copia en Supabase cerrar la pestaña. Volver con la misma cuenta, revisar el borrador y continuar. Para verificar independencia de la copia local, usar otro perfil del navegador con la misma cuenta permanente y la primera pestaña cerrada. Confirmar aislamiento con otra cuenta. No borrar datos de un invitado.
3. En otra prueba elegir 60 minutos. Usar una frase identificable antes y después del minuto 46. Registrar retraso, texto repetido, audio cortado, eco y estado del micrófono. Finalizar y comprobar que Memoria muestra un solo registro con las dos frases y la nota. Consultar la última frase al asistente.
4. Reservar cuota para las pruebas de red y tres horas en días separados. Cortar la red diez segundos con el micrófono activo, volver y verificar los fragmentos. Para tres horas elegir 180 minutos y revisar los relevos de los minutos 46, 92 y 138 y una marca posterior a las dos horas. Anotar tiempos, cuota y fallos sin guardar credenciales ni conversaciones privadas.
5. Detener Next en Ghostty con Control+C.
