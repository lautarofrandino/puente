# PUENTE · Conectar

## Modos

- En persona. Dos participantes comparten el dispositivo. Cada uno elige idioma de recepción e idioma hablado automático o manual. Cada turno admite voz o texto. El micrófono se cierra antes de enviar el bloque de audio. La cola de voz se cancela al abrir otro turno o pausar. Los originales y traducciones permanecen en el navegador hasta que se pide guardarlos.
- A distancia. Dos cuentas verificadas comparten una conversación con código revocable que vence en 24 horas. Los turnos de voz se envían como transcripciones. Los receptores pueden escuchar voz sintetizada en su idioma. El audio original permanece temporalmente en memoria durante su procesamiento.
- Mensajes. La misma conversación privada permite textos y notas de voz. «Guardado» confirma la escritura en Supabase y «Entregado» confirma que el cliente del otro participante registró la recepción. La confirmación no equivale a una lectura. La interfaz carga los últimos 50 mensajes.
- Memoria. En persona se exige el acuerdo de ambas personas. En remoto cada autor autoriza sus mensajes explícitamente antes del envío. El servidor comprueba todos los IDs, pertenencia y autorización al generar una copia personal. Finalizar desde la sala vuelve a la lista. Los mensajes enviados permanecen en la conversación privada.

Los tiempos disponibles se muestran en los detalles del turno o de audio. El camino por segmentos registra la duración de captura, la latencia HTTP y las etapas que reporta el proveedor. La síntesis mide descarga y decodificación antes del inicio de reproducción. Son tiempos del flujo utilizado, con disponibilidad distinta para la síntesis nativa del navegador. El nivel del micrófono se actualiza con muestras reales. La voz sintetizada usa el dispositivo configurado en Ajustes cuando el navegador admite la selección.

## Infraestructura evaluada

El código existente coincide con el endpoint dedicado de credenciales y el modelo de traducción de OpenAI. La creación de la credencial y el enlace WebRTC con OpenAI no pudieron verificarse desde este entorno. [OpenAI Realtime Translation](https://developers.openai.com/api/docs/guides/realtime-translation)

Para voz simultánea entre personas, se evaluó LiveKit como transporte WebRTC de pistas por participante. Una opción es derivar la pista remota al intérprete de OpenAI y reproducir exclusivamente la salida elegida por el receptor. Para lanzar ese modo se requieren credenciales de un entorno de pruebas, emisión de tokens por membresía, controles de suscripción de pistas, pruebas de eco en dispositivos y medición de coste y latencia por idioma. Conectar usa turnos de voz transcritos con el transporte de mensajes y presencia de Supabase. [LiveKit SFU](https://docs.livekit.io/reference/internals/livekit-sfu/) · [Ejemplo de traducción con LiveKit y OpenAI](https://developers.openai.com/cookbook/examples/voice_solutions/realtime_translation_guide)

Se evaluó la vista enfrentada para móviles. Los turnos usan paneles apilados con orientación normal. La alternativa girada queda pendiente de pruebas de lectura, interacción y accesibilidad con dos personas en un teléfono.

## Prueba de aceptación en staging

1. Aplicar todas las migraciones pendientes en orden en un proyecto de pruebas, incluida `20261211140000_puente_connection_consent.sql`.
2. Cargar tres usuarios verificados de staging en `supabase/tests/puente_connection_consent.sql` y ejecutarlo en el editor SQL de staging. También ejecutar `supabase/tests/connection_acceptance.sql` para invitaciones y aislamiento.
3. Arrancar `npm run dev` y abrir `/connect`. En persona probar inglés ↔ español, francés y portugués. Activar la voz, cambiar voz, velocidad y volumen, probar pausa, descarte, repetición y recuperación luego de un corte de red. Verificar que el micrófono queda apagado antes del audio sintetizado.
4. Con perfiles de navegador separados, crear una conversación, copiar el enlace, unirse con el segundo usuario y enviar texto y voz en ambas direcciones. Confirmar estado de entrega tras cargar el chat en el receptor. Probar con un tercer usuario, revocar invitaciones y verificar que el enlace anterior falla para quien no entró.
5. Guardar un turno local y un mensaje remoto autorizado. Revisar título, resumen, original y traducción en Memoria. Comprobar que el mensaje remoto sin permiso queda excluido de la copia.
6. Repetir en Chrome, Safari y un teléfono. Registrar latencias de cada etapa y capturas de los tres modos.

## Resultados de este entorno

TypeScript, build, 13 pruebas unitarias y escaneo de secretos aprobados. Sin script de lint en el repositorio. El servidor compilado respondió HTTP 200 en Inicio, Conectar, Aprender y Construir mediante ejecución en proceso. Conectar incluyó las tres modalidades en el HTML inicial. `test:live` se detuvo en Supabase Auth con `AuthRetryableFetchError`. La comprobación del modelo de OpenAI falló durante resolución DNS con `ENOTFOUND` tras 17 ms. Esa cifra corresponde al fallo de red. No hay mediciones de voz ni traducción exitosa. El puerto local fue denegado con `EPERM` y Chrome headless terminó con código 134. Quedan pendientes la validación audible, las capturas y el ensayo de RLS entre usuarios en staging.
