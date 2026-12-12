# PUENTE · Refinamiento de Conectar

Conectar tiene una entrada centrada, paneles de conversación por turnos y una bandeja que busca por nombre de conversación. Los ajustes personales del turno viven junto al participante. El halo recibe el nivel de entrada real y respeta el movimiento reducido. En móvil, los paneles se apilan y dejan el micrófono junto al selector de idioma. La orientación enfrentada quedó pendiente de validación con personas en un mismo teléfono.

El idioma de interfaz se negocia con el navegador y se conserva con una cookie cuando se elige desde Ajustes. El servidor usa el mismo idioma para el documento, el encabezado y las rutas. Cambiar el idioma hablado o de recepción afecta únicamente al motor de conversación.

## Prueba en staging

1. Usar un proyecto Supabase de pruebas con Anonymous Auth habilitado. Aplicar las migraciones pendientes en orden, incluida `20261211150000_puente_guest_connections.sql`. La migración requiere el módulo [Supabase Cron](https://supabase.com/docs/guides/cron/install). Revisar el job `puente-expired-conversations` en Integrations → Cron → Jobs.
2. Revisar Authentication → Rate Limits para el límite por IP de altas anónimas. Si el proyecto requiere CAPTCHA, integrar un desafío compatible antes de habilitarlo en ese proyecto. El flujo actual usa `signInAnonymously` sin desafío. [Anonymous Auth de Supabase](https://supabase.com/docs/guides/auth/auth-anonymous)
3. Abrir `/connect` en dos perfiles del navegador, con cuentas todavía anónimas. Crear una conversación, compartir el enlace, entrar con el segundo perfil y seleccionar idiomas distintos. Probar voz por turnos y texto en ambos sentidos, incluido el audio de salida.
4. Probar revocación, ingreso de un tercer usuario y caducidad con `supabase/tests/puente_guest_connections.sql`. Ejecutar también las pruebas anteriores de Conectar con cuentas verificadas.
5. Autorizar el guardado de un mensaje, copiarlo a Memoria y vincular el correo del invitado desde Ajustes en el mismo navegador. Confirmar que la identidad y la Memoria siguen accesibles después de verificar el correo. Verificar por separado que el chat temporal pierde acceso a las 24 horas y que el job elimina sus mensajes, recibos, invitaciones y membresías por cascada.
6. Probar En persona, A distancia y Mensajes en Chrome, Safari y teléfono. En Ajustes seleccionar Español y un idioma de recepción distinto, recargar y navegar por varias rutas. Revisar permiso de grabación, nivel del micrófono, altavoz, subtítulos, teclado, pausa y finalización.

## Retención y protección

Las salas nuevas vencen a las 24 horas. RLS cierra el acceso al vencer. Cron elimina físicamente los datos temporales cada diez minutos. Las copias personales autorizadas y las identidades invitadas permanecen para que el usuario pueda vincular su cuenta y conservar Memoria. Las salas persistentes previas siguen disponibles para sus miembros verificados.

La migración limita creación por identidad y globalmente, intentos de unión, emisión de enlaces y mensajes. El máximo es de dos participantes y las cuotas de IA existentes se conservan. El alta anónima depende del límite por IP de Supabase. Los nombres visibles se guardan en el navegador y se muestran al otro participante. Las notas de voz transmiten texto de la transcripción y reproducen síntesis. El audio original se descarta después del procesamiento.

## Verificación de esta sesión

TypeScript, build, 15 unitarias y escaneo de secretos correctos. El repositorio carece de script de lint. El servidor compilado se verifica en proceso en ambos idiomas. Las solicitudes a Supabase y OpenAI fallaron por DNS con `ENOTFOUND`. `test:live` se detuvo en Supabase Auth. El entorno denegó el puerto local con `EPERM` y Chrome headless terminó con código 134 tanto a 1440×900 como a 390×844. Quedan pendientes las capturas reales, el audio audible y las pruebas entre invitados. La migración no se aplicó en Supabase.
