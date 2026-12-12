# PUENTE — rediseño orbital

## Implementación

PUENTE vuelve a ser la marca visible. Beyond Language permanece como concepto internacional. Se conservaron el repositorio, los nombres de infraestructura, las API y el procesamiento de invitaciones por parámetros de URL. Inicio, Conectar, Aprender, Construir, Memoria, Asistente y Ajustes tienen rutas propias y comparten un encabezado horizontal.

Inicio usa el render rotatorio Black Marble 2016 de NASA/GSFC, basado en el sensor VIIRS. Se evaluó Three.js y React Three Fiber; el render de NASA evita añadir dependencias 3D y mantiene una imagen estática liviana para móviles, datos reducidos y preferencias de movimiento reducido. Desactiva video cuando sale del viewport. El fondo orbital sin imagen funciona si NASA es inaccesible. Los medios permanecen alojados en NASA. El navegador de este entorno no pudo verificar su descarga. [Black Marble 2016](https://svs.gsfc.nasa.gov/30878/) · [Uso de medios NASA](https://www.nasa.gov/nasa-brand-center/images-and-media/)

Conectar tiene tres entradas. Presencial alterna participantes en un dispositivo y reutiliza transcripción, traducción y síntesis con idioma, voz, velocidad, volumen y subtítulos por receptor. Las conversaciones remotas usan turnos de voz y las invitaciones privadas existentes. Mensajes privados abre el canal de texto de la misma infraestructura. El guardado de la conversación presencial exige una confirmación separada.

Aprender mantiene el protocolo Realtime y su fallback. La esfera se actualiza con el nivel del micrófono, y las preguntas durante la sesión consultan solo un fragmento reciente de esos subtítulos. El usuario conserva el guardado explícito. Inicio y Memoria permiten dictar una pregunta con el motor común.

Construir mantiene texto, turnos de voz, presencia, ideas, decisiones y tareas. Agrega gestión de integrantes, resúmenes publicados de manera explícita y un asistente con contexto limitado a esa sala. Los resúmenes compartidos tienen su propia tabla RLS; los registros personales siguen en Memoria. Los antiguos integrantes pierden acceso en la base de datos y la interfaz vuelve a comprobar membresía antes de conservar una sala abierta.

## Pendiente

No hay llamadas grupales simultáneas ni adjuntos privados. El audio original es efímero. LiveKit es una opción para la siguiente prueba de transporte, condicionada a infraestructura, credenciales y medición real. Un grafo futuro debe conservar referencias a sesión/segmento, diferenciación personal/compartida y revocación. Una futura integración AION puede consumir los adaptadores de captura, comunicación y persistencia con el contexto y membresía que decida su propio propietario. No se tocó AION-SF.

## Validación

- Pasan TypeScript, 10 pruebas unitarias, build con configuración y escaneo de secretos. El proyecto no incluye script de lint.
- Se renderizaron en memoria las rutas /, /connect, /learn, /build, /memory, /assistant y /settings con HTTP 200. Se comprobó la ausencia del sidebar y la presencia del cartel Black Marble en la salida de Inicio.
- Next dev no pudo abrir el puerto local por EPERM. Chrome headless abortó en dimensiones 390 y 1440. No se generó una captura real ni hay aprobación visual en navegador.
- La suite real, Realtime y voz se detuvieron en Supabase Auth. La reproducción física, los intercambios entre dos usuarios, las latencias y la validación remota de RLS siguen pendientes.
- El SQL transaccional de staging comprueba acceso indebido a mensajes, segmentos y Memoria compartida, acceso después de entrar y revocación al salir. No se ejecutó en este entorno.

## Prueba local y staging

1. Usar el proyecto de staging y aplicar `20261211120000_puente_shared_memory.sql` después de las migraciones de identidad y momentos. Mantener separado de producción.
2. Iniciar con `npm run dev` y revisar las cuatro rutas principales a 390 y 1440 px, con navegación rápida, reducción de movimiento y el modo offline.
3. Probar conversación presencial inglés/español, voz, silencio, cancelación y exportación. En Aprender usar `/diagnostics` para medir captura, transcripción, síntesis y salida real.
4. En dos navegadores con cuentas verificadas, probar invitación, turnos remotos, mensajes, publicación de recap y revocación. Usar un tercero para el caso negativo.
5. Ejecutar `npm run test:live`, `npm run test:live -- --realtime-only` y `npm run test:live -- --voice-only`. Usar el SQL de aceptación únicamente con cuentas de staging.
