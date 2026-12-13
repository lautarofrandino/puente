# PUENTE · Fase 9 · Experiencia y aceptación

12 de diciembre de 2026 · connection/development · Pendiente de aceptación real

El usuario confirmó 21 filas verdaderas en la verificación de fase 8. Esto cubre la estructura consultada, incluida Construir. No repetir ninguna migración anterior. Los cambios siguientes son posteriores a esa comprobación.

## Una sola migración nueva

La interfaz por sí sola no puede autorizar invitados. La [migración de fase 9](../supabase/migrations/20261212020000_guest_teams.sql) agrega RPC de equipo con límites, plazos de acceso, permisos de tablero y memoria compartida, foto privada y una referencia al proyecto en las nuevas copias personales. Las políticas de propietario y miembro siguen vigentes. Solo la identidad autenticada de Supabase, incluidos los usuarios anónimos autenticados, puede invocar los RPC. Mantener deshabilitado el acceso directo de anon.

1. Confirmá que estás en un proyecto de **desarrollo aislado** con las 21 comprobaciones previas aprobadas. Si no sabés a dónde apunta puente-global, detenete. No aplicar en producción.
2. En Ghostty copiá el control de fase 9. Pegalo en una consulta nueva de Supabase SQL Editor y ejecutalo. Si ya devuelve diez verdaderos, omití el paso 3. Si la instalación es parcial o hay errores, detenete y revisá el esquema.

~~~sh
cd /Users/lautarofrandino/Developer/puente
pbcopy < supabase/tests/phase9_readiness.sql
~~~

3. Si los diez objetos faltan, copiá únicamente este archivo. Pegalo completo en **otra** consulta nueva de SQL Editor y ejecutalo una vez. Es una transacción. Ante un error, guardá el código y el nombre del objeto, sin credenciales, y detenete.

~~~sh
pbcopy < supabase/migrations/20261212020000_guest_teams.sql
~~~

4. Repetí solo la consulta de lectura del paso 2. Esperá **10 filas con ready=true**. No usar db push, scripts de reconciliación ni reconstrucción. La [prueba con rollback](../supabase/tests/local/phase9_guest.sql) es únicamente para una base desechable preparada con tres identidades anónimas sintéticas. No correrla en el proyecto personal. Los controles de catálogo no prueban las reglas de acceso entre usuarios.

### Límites y privacidad

- Un invitado puede crear cinco espacios temporales por día, con presupuesto compartido con conversaciones temporales. El acceso al espacio expira en 24 horas. Los enlaces de equipo nuevos admiten invitados. Los enlaces antiguos conservan sus restricciones hasta que el propietario genere uno nuevo. Renovar revoca el enlace anterior. Solo el propietario administra invitaciones y miembros.
- El acceso de un invitado a un equipo permanente dura hasta 24 horas desde el ingreso. Los aportes publicados permanecen en el proyecto. La conversión de cuenta no prolonga un espacio temporal. Para continuar en un equipo permanente después de vencer el acceso hace falta una invitación válida.
- Las nuevas copias personales de invitado tienen acceso de 24 horas desde la primera inserción, ligado a la identidad del navegador. Vincular esa identidad a una cuenta permite mantener el acceso. Entrar en otra cuenta no transfiere recuerdos. No se cambian registros históricos. El vencimiento restringe la lectura en el servidor. No garantiza eliminación física ni borra una pantalla ya cargada. Los borradores locales pendientes de escucha se comprueban al recuperar. No se agregó cron.
- La foto se recorta en el dispositivo a 160 × 160 y se guarda como JPEG en el perfil privado con RLS. No se publica al equipo. El nombre de sala se controla por separado.

## Configurar acceso en desarrollo

No se modificaron opciones de Supabase, Google, Vercel ni credenciales.

1. En Supabase → Authentication → Sign In / Providers, habilitá Anonymous Sign-Ins y Email con confirmación obligatoria. Conservá límites y protecciones del proyecto. Para convertir al invitado activá la vinculación manual de identidades en los ajustes de Auth. Verificá la entrega del correo antes de probar recuperación. Consultá [invitados y conversión](https://supabase.com/docs/guides/auth/auth-anonymous) y [vinculación](https://supabase.com/docs/guides/auth/auth-identity-linking).
2. En Authentication → URL Configuration, configurá Site URL del entorno de desarrollo y agregá a Redirect URLs las rutas exactas http://localhost:3000/settings y /settings de la URL HTTPS de Preview autorizada, con el origen completo. Si usás 127.0.0.1, agregá también http://127.0.0.1:3000/settings. Evitá comodines y dominios de producción en desarrollo.
3. En Authentication → Providers → Google, copiá la URL de callback que muestra Supabase. Habitualmente termina en /auth/v1/callback.
4. En el proyecto autorizado de Google Cloud → Google Auth Platform completá Branding y Audience. En modo Testing agregá las cuentas de prueba. Solicitá solo openid, email y profile. En Clients → Create client elegí Web application. En Authorized JavaScript origins agregá http://localhost:3000 y el origen HTTPS exacto del Preview. En Authorized redirect URIs pegá **la URL de callback de Supabase** del paso 3.
5. En el proveedor Google de Supabase configurá el Client ID y Client Secret del cliente web y habilitalo. Mantené verificación de nonce. No copies secretos al cliente, Git ni chat. [Guía oficial de Google en Supabase](https://supabase.com/docs/guides/auth/social-login/auth-google).
6. Continuar con Google o ingresar con contraseña abre otra cuenta. Para preservar una identidad anónima elegí Crear cuenta y conservar datos → Vincular Google o Vincular correo. Confirmá el correo y elegí la nueva contraseña en Ajustes. Si el correo ya existe, iniciá sesión en esa cuenta sin fusionar datos. Para recuperar acceso usá ¿Olvidaste la contraseña? y abrí el enlace recibido en el mismo navegador. [Recuperación de contraseña](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail).

## Escucha, guardado y Memoria

Se conserva el inicio con la Tierra y cuatro áreas. Iniciar sesión queda junto al engranaje. El perfil es opcional. Se mantienen idioma de interfaz, origen hablado, recepción, voz, velocidad, dispositivos y privacidad.

Realtime ya era prioritario si existe WebRTC. La creación de oferta SDP y la obtención de la credencial efímera ahora se solapan tras obtener el micrófono. Se procesa el primer delta de traducción sin esperar cinco caracteres. No se cambió la duración de audio del proveedor. Se mantiene el respaldo por tramos, con aviso y cuota propia. Con auriculares la captura puede continuar durante la reproducción. El analizador del micrófono no envía audio a los parlantes.

En Tiempos de respuesta se muestran p50, p95 y número de muestras. Micrófono incluye la demora de permisos. Conexión cubre la negociación del canal hasta quedar disponible. Subtítulos, traducción y audio se miden desde el inicio de voz detectado. La cola mide la espera hasta iniciar el procesamiento del clip de respaldo. WebRTC reproduce la pista directamente y no usa esa cola. Un intervalo sin muestra se muestra como tal. El medidor de salida estima señal reproducible, no el instante físico en que llega al oído. Los tramos se miden al recibir resultados completos.

Finalizar suelta el micrófono y devuelve la pantalla a Explorar. Sin permiso de guardado se descarta el texto. Con permiso se hacen copias progresivas locales y en Supabase, y se conserva una cola local por propietario y sesión. La grabación siguiente usa un mapa independiente. Los últimos deltas de la anterior se incorporan a la copia final. Se serializan escrituras por revisión, se verifica la copia y se solicita el análisis. La fila final guarda la autorización para recuperar un análisis pendiente. Al volver a abrir, recuperar conexión o cargar la página de recuerdos correspondiente, se puede retomar el trabajo. Hay reintento manual. Las notas personales quedan fuera del resumen automático.

El procesamiento requiere un navegador abierto o una visita posterior con la misma identidad. No se mantiene un trabajador en segundo plano en el servidor. Cerrar antes de recibir los últimos fragmentos, borrar el almacenamiento o quedarse sin espacio puede dejar una copia parcial. No se conserva audio para reconstruir palabras faltantes. Las cuotas, el límite de 500000 bytes de evidencia temporal y los errores de proveedor siguen aplicando.

Memoria agrupa por fecha local, muestra procedencia, hora y duración disponible y filtra temas y contenidos. Se pueden corregir título, clasificación y resumen. Las referencias a nombres de eventos y proyectos se calculan en el dispositivo cuando aparecen en la transcripción y coinciden con un nombre de ocho o más caracteres sin ambigüedad entre los recuerdos cargados. No se asignan proyectos por semejanza ni se amplían permisos.

Desde un recuerdo se puede preguntar sobre esa sesión, una selección de 2 a 6, el evento, Explorar, el proyecto guardado o la memoria personal. El proyecto requiere una nueva copia de Construir con identificador de origen. Solo se leen copias personales autorizadas. El buscador local trabaja con páginas cargadas. La consulta amplia examina hasta 500 registros y selecciona evidencia hasta 80000 caracteres, indicando selección parcial. Verificá siempre las citas.

## Modelos de IA

El texto conserva [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) en Responses con salida estructurada y razonamiento desactivado. Se valida que el título y el resumen no estén vacíos. El cambio de voz implementa una ruta alternativa de servidor para [GPT-Realtime-2.1 mini](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini). Usa WebSocket, recibe PCM mono de 24 kHz, comprueba transcripción y finalización, y entrega WAV al reproductor existente. Cancela ante interrupción, audio excesivo o texto diferente. Puede rechazar pronunciaciones equivalentes, cifras o abreviaturas. Se usa el transporte ws incluido en Next 16. Verificarlo al actualizar Next.

La nueva salida cuesta 20 USD por millón de tokens de audio frente a los 12 de la [síntesis previa](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts). La entrada de texto cuesta 0,60 USD por millón en ambas. No son precios por minuto. No se activó la opción externa. La [retirada de Speech](https://developers.openai.com/api/docs/guides/text-to-speech) del 6 de enero de 2027 exige probar y autorizar el cambio antes de publicar. El control sigue bloqueando el modelo antiguo desde esa fecha. La traducción en vivo de Explorar usa otro motor.

## Aceptación en MacBook y teléfono

En Ghostty, después de verificar el proyecto y aplicar la ampliación solo en desarrollo, ejecutá los comandos desde la raíz.

~~~sh
cd /Users/lautarofrandino/Developer/puente
npm run check:release
npm audit
npm audit --omit=dev
npm run dev -- --hostname localhost --port 3000
~~~

Abrí http://localhost:3000/ en Mac. En el teléfono usá el Preview HTTPS aislado del mismo SHA, comprobado según [fase 8](FASE_8.md). Ambos orígenes deben usar el mismo Supabase de desarrollo. Para compartir invitaciones entre dispositivos hacé las pruebas de equipo desde ese mismo origen HTTPS en ambos. No envíes enlaces de localhost al teléfono.

1. En /build usá dos navegadores independientes sin cuenta permanente. A crea un equipo e invita a B. C, sin enlace, no debe ver datos. Probá renovación del enlace, chat ES/EN, voz, una idea desde un mensaje, una tarea asignada, IA y resumen compartido. Recargá, quitá a B y comprobá revocación. Repetí tras el vencimiento.
2. En /settings verificá que podés continuar sin perfil. Probá foto, nombre, descripción, idioma, micrófono, salida y voz. Vinculá una identidad de prueba y comprobá su historial. Probá también una cuenta independiente, Google, contraseña y recuperación. Nunca compartas enlaces de acceso.
3. En /explore probá primero sin guardar. Finalizá y verificá que no haya recuerdo. Repetí con consentimiento y diez intervenciones separadas por dos segundos. Anotá métricas antes de finalizar. Repetí con parlantes y auriculares. Comprobá que no se reproduce el micrófono ni hay eco. Medí por separado el retardo audible con dos dispositivos.
4. Pulsá Finalizar e iniciá una segunda sesión con palabras distintas mientras se prepara la primera. Recargá durante el análisis. Repetí un corte de red tras recibir texto. Verificá dos registros distintos, contenido final, fecha, horario, idioma, título, clasificación y estado real. Comprobá recuperación y ausencia de duplicados.
5. En /memory filtrá por fecha visual, tipo y palabras. Abrí los originales, revisá destacados, notas, ideas y acciones. Compará fuentes, consultá un proyecto y toda la memoria. Verificá las referencias. Editá, exportá y borrá solo un recuerdo ficticio. Otra identidad no debe poder abrirlo.
6. Para la prueba opcional de síntesis con presupuesto aprobado, detené el servidor con Control+C y ejecutá `PUENTE_REALTIME_SPEECH=1 npm run dev -- --hostname localhost --port 3000`. Probá la voz en /settings y luego los turnos. Verificá que /api/puente/voice devuelve 200 y WAV, sin aviso de voz del navegador. Probar los cuatro timbres, nombres, cifras y cancelación. Reiniciá sin la variable para volver a la configuración anterior.

Detenete ante acceso cruzado, micrófono sin permiso, pérdida de datos, 429, costos imprevistos o un entorno dudoso. Guardá solo evidencia sin credenciales ni contenido personal.

## Evidencia de esta entrega

129 pruebas controladas, TypeScript, build optimizado, 21 solicitudes en proceso, npm ls y escaneo de secretos. Se probaron ambos contratos de síntesis con transportes simulados. El entorno bloqueó el puerto local con EPERM, Chrome terminó con 134 y PostgreSQL falló en shmget durante initdb. GitHub y las dos auditorías npm fallaron por DNS. No se ejecutó SQL ni se verificaron cuentas, audio, latencia física o RLS remotos. Sin despliegue, cambios de credenciales ni cambios de AION. La versión estable queda pendiente de estas validaciones.
