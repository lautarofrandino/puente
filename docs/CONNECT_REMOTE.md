# PUENTE · Conectar a distancia

La entrada presenta Nueva conversación, Unirme a una conversación y búsqueda de conversaciones recientes. El modal configura nombre, idioma receptor y voz. La sala usa invitados con sesión de Supabase, límite de dos integrantes, un enlace privado de 24 horas y revocación por propietario. Copiar está disponible en navegadores compatibles y Compartir usa el menú del dispositivo donde se admite.

A distancia ofrece turnos de voz de hasta ocho segundos. Puente transcribe el audio consentido, guarda el texto del turno y traduce con el motor compartido. El receptor puede activar síntesis automática o reproducir una traducción. Original muestra el texto original. La grabación original no se almacena ni se transmite al otro dispositivo, por lo que aquí no hay reproducción de audio original. La actividad que acompaña a los círculos se obtiene del micrófono y de Presence. Es una señal visual, no una autorización de acceso. El chat y las confirmaciones de entrega conservan el transporte existente. Finalizar libera el micrófono y vuelve a la lista, o abre Memoria cuando se autorizó un guardado. La sala queda disponible para sus miembros hasta su vencimiento o salida.

El guardado incremental requiere la autorización de quien envía cada mensaje y la del usuario que crea su copia personal. El servidor valida pertenencia, tipo de sala y permiso en cada mensaje, reconstruye el texto original desde la base y guarda por posición. Se mantienen separadas las memorias por identidad. Al finalizar se reutiliza el generador de títulos e ideas, decisiones y tareas. La vista carga los últimos 50 mensajes y una copia incremental puede acumular hasta 100 durante una entrada a la sala. El guardado progresivo no almacena audio y requiere una conexión con Supabase.

## Estabilidad y sala actual

El usuario confirmó intercambio manual de voz traducida en la revisión anterior. Reportó interrupciones, avisos de Presence y pérdida del nombre. El código podía retirar y abrir un canal del mismo tema en paralelo. El SDK reutiliza ese objeto mientras siga registrado. También se borraba el nombre al recibir cualquier estado distinto de SUBSCRIBED. Sin trazas del servidor no se atribuye la causa de los cortes de red.

La suscripción espera el cierre anterior por cliente y tema. El SDK conserva su heartbeat, la renovación automática de tokens y la reconexión del socket. La app repone canales sin recuperar a intervalos de 4, 8, 16 y 30 segundos, consulta mensajes al volver a primer plano y al renovar sesión, y conserva una consulta periódica de respaldo. Las actualizaciones de presencia se agrupan en 100 ms. En un corte se conserva el último nombre sin actividad acústica. Tras 20 s se indica desconexión y se siguen intentando recuperar los canales. Una ausencia de red informada por el navegador se indica de inmediato. Ajustes → Diagnóstico de audio muestra el último tiempo local de recuperación del transporte. No mide una ausencia del interlocutor.

El historial activo mezcla mensajes persistidos y eventos por ID. Se muestran los 50 más recientes. No hay recuperación paginada de intervalos mayores ni garantía de entrega exactamente una vez. Si falta la confirmación de escritura, revisar el historial antes de reenviar. Un borrador de texto queda en el dispositivo mientras siga abierta la sala. Si falla el envío de voz, se recupera la transcripción en el compositor vacío. Nunca se reenvía audio automáticamente al reconectar.

Invitar agrupa el enlace, código, vencimiento, acciones del dispositivo y revocación. Chat abre el historial sin cerrar la captura. Conversar por voz en Mensajes cambia la vista de la sesión existente. No llama ni hace sonar el dispositivo del otro usuario. Los turnos siguen siendo de hasta ocho segundos. En persona conserva los modos anteriores. Las notas de voz comparten la transcripción, sin almacenar la grabación original.

## Preview y aceptación en el refinamiento final

En Vercel comprobar que el proyecto vinculado es PUENTE y que Preview usa Supabase de pruebas autorizado. Si apunta a producción o no se puede determinar, detenerse. No copiar secretos. En Ghostty desde la rama connection/development ejecutar:

```sh
cd ~/Developer/puente
npm run typecheck && npm run test:unit && npm run check:secrets && npm run build
vercel deploy --environment preview
```

Usar la URL HTTPS de Preview con /connect en dos dispositivos autorizados. No desactivar la protección del despliegue. Seguir la prueba por turnos de abajo. Además, comprobar con ventanas de 390 y 1440 px que el enlace solo aparece en el modal, que el último turno queda legible, y que al cambiar de chat a ajustes se mantiene el micrófono. Probar con auriculares. Cortar la red de B durante 10 s y después 30 s, enviar desde A dos textos numerados, volver a conectar B y comprobar orden, identidad, ausencia de duplicados y ausencia de actividad antigua. Repetir con pestaña oculta. Anotar ambos resultados, tiempos y navegador. Probar una sesión de 20 minutos con pocos turnos para no agotar la cuota. Comprobar salida, revocación y Memoria. No confundir el tiempo de la sala con minutos de conversación efectiva.

## Inventario remoto revisado

El usuario confirmó PostgreSQL 17 (fresh + partial + replay), ejecución de la reconciliación, creación de sala, enlace e ingreso. El CSV posterior coincide con los objetos esperados. Ver docs/STATUS.md. No repetir migraciones. Confirmar el entorno de desarrollo antes de probar escrituras. La presencia efectiva y la reproducción requieren dos sesiones independientes.

## Diagnóstico por turnos

La voz automática estaba desactivada por defecto. Se podía entrar sin desbloquear AudioContext. El código eliminaba el ID pendiente antes de comprobar si el receptor grababa. El nuevo flujo habilita audio por gesto al aceptar la opción, separa traducción de reproducción y retiene las traducciones durante captura. Interrumpir una reproducción ya iniciada para hablar sigue deteniendo la cola activa. Escuchar permite repetir el mensaje. El historial inicial no se reproduce automáticamente.

Los dos participantes eligen nombre e idioma de recepción. El nombre se guarda localmente por identidad, con el perfil como valor inicial. Presence publica el ID, el nombre, el idioma de entrada seleccionado o auto, el de recepción y el micrófono. Una energía de entrada por encima del umbral indica actividad acústica, no identifica al hablante. Si el canal privado falla, usar Reconectar. Un nombre de mensaje sólo suple un nombre vacío para el mismo remitente presente. Los metadatos de presencia no conceden acceso.

1. Usar una Preview HTTPS de esta revisión con variables de desarrollo verificadas. No usar una URL local fuera de la Mac. Abrir un navegador en cada dispositivo con identidades distintas. Usar frases de prueba y auriculares.
2. A crea sala, elige Lautaro, español y voz automática. B abre el enlace como invitado, elige Alex, inglés y voz automática. Verificar ambos nombres, cambiar uno y verificar el cambio remoto. Comprobar que no hay actividad sin señal.
3. A habla durante 3 segundos y toca Traducir y enviar. Comprobar texto propio, guardado y entrega. En B comprobar subtítulo en inglés, original, voz automática y repetición con Escuchar. Invertir los papeles. Si sólo funciona Escuchar, revisar bloqueo del navegador, salida y volumen. Si no hay original revisar el envío, permisos y sincronización. Si hay original sin traducción revisar la solicitud y la cuota.
4. Abrir Ajustes → Diagnóstico de audio. Anotar por dirección tiempos de captura, transcripción, guardado, traducción, descarga y arranque. Son mediciones locales por etapa. Medir aparte el intervalo entre fin de voz y primer sonido con un cronómetro. No compartir contenido privado, tokens ni enlaces.
5. Probar traducción entrante mientras el receptor graba, cambio de idioma, subtítulos, chat, corte de red y regreso. Verificar ausencia de duplicados. Probar la revocación con una invitación nueva antes del ingreso. Revocar un enlace no expulsa miembros. Verificar que un tercero no accede.
6. Enviar un turno con permiso de Memoria y otro sin él. Autorizar copia personal, finalizar, abrir Memoria y comprobar que el segundo está ausente y el otro participante no accede a la copia. Repetir con roles invertidos. Registrar incidencias, duración, límites y consumo. No elevar cuotas para validar.

## Evaluación de transporte

Para dos personas se propone WebRTC directo con señalización autenticada privada, ICE y TURN cuando sea necesario. Validar primero conectividad, costes de retransmisión, exposición de direcciones y consentimiento para compartir audio original. LiveKit facilitaría el enrutamiento y operación de salas con más participantes, con infraestructura o servicio adicional. No se contrató ni instaló.

El WebRTC actual en lib/realtime.ts conecta con el proveedor de IA. No conecta a los participantes. La propuesta para interpretación es procesar una pista consentida por dirección, con transcripción incremental y traducción por receptor. Comparar la latencia del proveedor Realtime y una cadena de transcripción, traducción y síntesis por segmentos. Esta última reutiliza el motor pero acumula latencia. Validar el 502 de credenciales antes de elegir proveedor. No transmitir audio por Postgres Changes.

Antes de habilitar el modo continuo probar cancelación de eco, interrupciones y habla solapada, recuperación ICE, pérdida de paquetes, secuencias para evitar duplicados, mezcla independiente de original y traducción y subtítulos sin reproducción. Conservar el modo por turnos. No iniciar esta implementación hasta confirmar ambos sentidos por turnos.
