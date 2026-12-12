# Fase 6 · Navegación, privacidad y recuperación

## Flujo de la aplicación

Inicio conserva las tarjetas originales. Desde el resto de las pantallas se puede ir directamente a Conectar, Explorar, Construir y Memoria. La barra identifica el área actual y usa botones con foco visible. Los atajos internos se deshabilitan durante la captura principal, el procesamiento de turnos y el guardado de conversaciones. Usar los controles de la sesión para detener o finalizar. Un cambio de área desmonta la sala. Los textos sin enviar y las conversaciones sin guardar pueden perderse al salir.

Cada recuerdo que se abre en Memoria tiene su propia entrada en el historial del navegador. Atrás y Adelante vuelven a consultar el registro por propietario, incluso cuando solo cambia el ID. Las preguntas y respuestas se reinician al cambiar de contexto. El navegador puede conservar las URL de recuerdos o invitaciones en su historial. Las invitaciones en la URL se conservan al abrir Ajustes desde el mismo navegador y al volver al área correspondiente. No se garantiza la continuidad a través de un enlace de correo abierto en otra pestaña.

## Acceso y recuperación

- La sala verifica la membresía al entrar, al recuperar red o visibilidad, al restaurar la página, al renovar credenciales y cada 12 segundos con red. Cada consulta tiene un límite de 10 segundos. Se agrupan solicitudes coincidentes y se ignoran resultados después de cerrar la sala.
- Si la respuesta es negativa se cierra la sala. Ante un fallo de red el acceso queda pendiente. Se suspenden el envío del chat, el inicio de turnos, la traducción automática de mensajes y la reproducción automática. El contenido ya recibido puede seguir visible. RLS y las comprobaciones del servidor siguen siendo la autoridad.
- La señal de desconexión del navegador interrumpe la grabación de un turno en sala. La reconexión no vuelve a activar el micrófono. Revisar el historial antes de reenviar si se perdió la confirmación. El sistema de escucha prolongada de Explorar mantiene su propia recuperación.
- Al cambiar de identidad se detienen los trabajos de escucha y se limpian consultas, respuestas, borradores en pantalla, preferencias temporales y selección. Las copias locales autorizadas conservan su separación por usuario. El reintento de En persona deja de recorrer la cola al desmontarse, comprueba el ID y el vencimiento y conserva el texto pendiente si la escritura falla o ya existe una versión posterior.
- Si falló la carga inicial de Memoria se reintenta al recuperar la red. No se reenvían preguntas de IA automáticamente.

## Evidencia local

Pasaron TypeScript, build, revisión de espacios, escaneo de secretos y 96 pruebas. Se usaron datos sintéticos, promesas controladas, almacenamiento simulado y renderizado estático. El renderizado de Inicio, las cuatro áreas y Asistente usa una identidad de prueba y no abre conexiones reales.

Chrome terminó con 134 y Chromium con 133 en about:blank. El servidor local recibió EPERM al abrir un puerto de loopback. PostgreSQL 17 no pudo crear la memoria compartida en initdb. El DNS impidió consultar GitHub y Vercel. No se ejecutó SQL remoto ni se publicó una versión.

## Aceptación pendiente en desarrollo confirmado

1. Verificar la clasificación del proyecto y la rama de Preview. Completar la prueba y la única migración incremental de [Construir](BUILD.md). No repetir la reconciliación en una base persistente.
2. En escritorio y móvil revisar la barra con teclado, textos largos, foco, zoom y teclado virtual. Recorrer Inicio, las cuatro áreas y Asistente. Abrir dos recuerdos y probar Atrás y Adelante. Probar un enlace de invitación pasando por Ajustes.
3. Con dos cuentas usar chat, voz y tablero. Retirar la red durante un turno, reconectar y confirmar que el micrófono permanece apagado. Verificar recuperación sin duplicar eventos. Repetir retirando acceso desde la otra cuenta y comprobar denegación por RLS. Medir tiempo real de recuperación.
4. Cambiar de cuenta con una consulta pendiente y revisar que la respuesta anterior no reaparezca. Probar la cola autorizada por propietario y la eliminación de una fuente en otra pestaña. Seguir [Memoria](MEMORY.md).
5. Aplicar los protocolos de [Conectar](CONNECT_REMOTE.md) y [Explorar](EXPLORE.md) con micrófono, auriculares y altavoces. Medir latencia, estabilidad, calidad y consumo. Usar solo cuentas y datos de prueba autorizados.
