# PUENTE · Conectar a distancia

La entrada presenta Nueva conversación, Unirme a una conversación y búsqueda de conversaciones recientes. El modal configura nombre, idioma receptor y voz. La sala usa invitados con sesión de Supabase, límite de dos integrantes, un enlace privado de 24 horas y revocación por propietario. Copiar está disponible en navegadores compatibles y Compartir usa el menú del dispositivo donde se admite.

A distancia ofrece turnos de voz de hasta ocho segundos. Puente transcribe el audio consentido, guarda el texto del turno y traduce con el motor compartido. El receptor puede activar síntesis automática o reproducir una traducción. Original muestra el texto original. La grabación original no se almacena ni se transmite al otro dispositivo, por lo que aquí no hay reproducción de audio original. La actividad que acompaña a los círculos se obtiene del micrófono y de Presence. Es una señal visual, no una autorización de acceso. El chat y las confirmaciones de entrega conservan el transporte existente. Finalizar libera el micrófono y vuelve a la lista, o abre Memoria cuando se autorizó un guardado. La sala queda disponible para sus miembros hasta su vencimiento o salida.

El guardado incremental requiere la autorización de quien envía cada mensaje y la del usuario que crea su copia personal. El servidor valida pertenencia, tipo de sala y permiso en cada mensaje, reconstruye el texto original desde la base y guarda por posición. Se mantienen separadas las memorias por identidad. Al finalizar se reutiliza el generador de títulos e ideas, decisiones y tareas. La vista carga los últimos 50 mensajes y una copia incremental puede acumular hasta 100 durante una entrada a la sala. El guardado progresivo no almacena audio y requiere una conexión con Supabase.

## Supabase staging

El proyecto configurado en `.env.local` en esta sesión es `cdigkcliodsyhksuyjct`. Antes de aplicar SQL, comprobá que el proyecto abierto es el staging autorizado. La consulta que fallaba lee `puente_rooms` por `kind` y selecciona `expires_at`. La primera columna depende de 20261211060000 y la segunda de 20261211150000. El error histórico no guardó el SQLSTATE. La nueva interfaz informa el código de origen cuando está disponible. Una sonda de solo lectura desde esta sesión falló por DNS y no permitió identificar qué migraciones faltan en staging.

Desde Ghostty ejecutá **una línea por vez**, pegá su contenido en **SQL Editor → New query** del proyecto de pruebas y ejecutá. Empezá por el diagnóstico, que solo lee el catálogo. Usá el resto en este orden únicamente para los objetos faltantes. Aplicar una definición antigua de una función puede reemplazar una versión posterior, así que completá la cadena cuando debas reponer una dependencia.

```zsh
cd /Users/lautarofrandino/Developer/puente

pbcopy < supabase/tests/puente_remote_schema_diagnostic.sql

pbcopy < supabase/migrations/20261211030000_puente.sql
pbcopy < supabase/migrations/20261211040000_build.sql
pbcopy < supabase/migrations/20261211050000_segments.sql
pbcopy < supabase/migrations/20261211060000_connect.sql
pbcopy < supabase/migrations/20261211070000_room_ideas.sql
pbcopy < supabase/migrations/20261211080000_ai_burst_limits.sql
pbcopy < supabase/migrations/20261211090000_voice_channels.sql
pbcopy < supabase/migrations/20261211100000_connection_identity_invites.sql
pbcopy < supabase/migrations/20261211110000_connection_memory_moments.sql
pbcopy < supabase/migrations/20261211120000_puente_shared_memory.sql
pbcopy < supabase/migrations/20261211140000_puente_connection_consent.sql
pbcopy < supabase/migrations/20261211150000_puente_guest_connections.sql
pbcopy < supabase/migrations/20261211160000_puente_conversation_audio_quota.sql
pbcopy < supabase/migrations/20261211170000_puente_voice_diagnostics.sql
pbcopy < supabase/migrations/20261211180000_puente_conversation_checkpoints.sql
pbcopy < supabase/migrations/20261211190000_puente_remote_checkpoints.sql
```

El SQL de 1500 utiliza `pg_cron` para limpiar salas vencidas. Si falla al habilitar la extensión, la transacción puede revertir también la columna `expires_at` y las funciones de invitados. En un staging preexistente con invitados y voz confirmados, las migraciones nuevas para Memoria remota son 1800 si todavía falta, y 1900. Repetí el diagnóstico y revisá que RLS esté habilitado y que las RPC estén concedidas a `authenticated`. Una identidad de Anonymous Auth posee ese rol después de iniciar sesión. El acceso público `anon` permanece revocado.

## Transporte y pruebas con dos dispositivos

Supabase Realtime autentica presencia y distribuye mensajes. El transporte media entre dispositivos necesita una capa WebRTC independiente. Para P2P se necesita señalización privada y TURN probado en redes distintas. LiveKit es una opción de SFU para extender posteriormente a más participantes y repartir pistas por hablante. Cada pista se puede conectar al intérprete compartido hacia el idioma del receptor. Hace falta aprovisionar un entorno de pruebas con tokens emitidos por membresía, TURN y validación de audio. La UI remota conserva turnos de voz explícitos. [Supabase Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization) · [LiveKit SFU](https://docs.livekit.io/reference/internals/livekit-sfu/) · [LiveKit TURN y puertos](https://docs.livekit.io/transport/self-hosting/ports-firewall/)

1. En staging, ejecutar `puente_guest_connections.sql` y `puente_remote_checkpoints.sql` con usuarios de prueba. Los scripts revierten sus escrituras.
2. Abrir A distancia desde dos dispositivos con sesiones invitadas distintas y una URL HTTPS accesible. Crear desde uno, copiar el enlace, abrir desde el otro. Probar un tercer perfil, revocación antes de entrar y que ningún perfil vea una conversación ajena.
3. Elegir español e inglés respectivamente. Activar voz automática, hablar por turnos y confirmar audio audible en ambos sentidos. Probar desactivar subtítulos, abrir chat, escribir y mandar una nota de voz. Cancelar una captura, volver a iniciar y comprobar que Finalizar libera el micrófono. Cortar una conexión y comprobar que Presence se restablece.
4. Autorizar mensajes propios desde cada dispositivo y habilitar la copia personal. Verificar que llegan en Memoria antes de finalizar, que el resumen se genera al guardar y que los mensajes sin permiso no aparecen en la copia. Verificar aislamiento entre Memorias.
5. Para medir tiempos, habilitar `NEXT_PUBLIC_PUENTE_AUDIO_DIAGNOSTICS=1` al correr en desarrollo. Registrar las métricas de transcripción, traducción y síntesis y compararlas con los contadores de IA y Realtime del proyecto de pruebas. Capturar la sala y el chat en escritorio y móvil.

## Resultados de esta sesión

Pasaron TypeScript, build, 31 unitarias y escaneo de secretos. En renderizado estático verifiqué la entrada y los controles en español y un estado de espera sin actividad inventada. La sonda de Supabase falló por DNS, el acceso a localhost devolvió código 000 y Chrome headless terminó con código 134 en escritorio y móvil. Quedan pendientes la identificación del SQL faltante en staging, las pruebas SQL en vivo, la verificación con dos dispositivos, el audio audible, las mediciones y las capturas. Las migraciones no fueron aplicadas y no se realizó ningún despliegue.
