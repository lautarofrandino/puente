# PUENTE · Auditoría de la beta del 12 de diciembre de 2026

**Candidata local. Producción pendiente de validación y confirmación.** El titular confirmó Guest Teams, las dos comprobaciones de Supabase, las dos auditorías npm y el funcionamiento de Google OAuth. No se modificó Supabase. No repetir migraciones. El informe reemplaza el estado de instalación pendiente de Fase 9.

## Evidencia reproducible

Con Node 24 y dependencias instaladas, ejecutar en la raíz de PUENTE.

~~~sh
npm ls --depth=0
npm run check:release
PUENTE_REALTIME_SPEECH=1 npm run test:unit
npm run costs
npm audit
npm audit --omit=dev
node scripts/test-postgres.mjs
~~~

- Pasaron TypeScript, 132 pruebas sin omisiones, build, 25 solicitudes en proceso, inspección de recursos de cliente y escaneo de secretos. Las 25 solicitudes incluyen diez páginas en dos idiomas, dos 404 y tres 401 sin sesión. Se verificaron cabeceras de caché, referencia y protección de marcos. La segunda ejecución de las mismas 132 pruebas con síntesis alternativa simulada también pasó.
- npm ls resolvió las dependencias directas. Las consultas locales fallaron por DNS. El titular confirmó después que ambas auditorías terminaron correctamente en su entorno. No aplicar correcciones forzadas automáticamente.
- Chrome terminó con SIGABRT al iniciar a 390 × 844 y 1440 × 900. El puerto de localhost falló con EPERM. La demo no se pudo abrir. No se midieron pintura, interacción, latencia física ni calidad de traducción.
- El clúster desechable de PostgreSQL 17.12 falló en initdb por permisos de memoria compartida. El script solo usa una base temporal y ahora incluye Guest Teams, aislamiento, revocación y vencimiento. No ejecutar sus pruebas internas en Supabase.
- Falló la resolución de DNS para Supabase, OpenAI, GitHub y Vercel. No se crearon cuentas, se enviaron grabaciones ni se consumieron créditos de IA.

## Cambios y aceptación en HTTPS

Usar un entorno de prueba identificado, contenido ficticio, dos dispositivos con sesiones independientes A y B y un tercer perfil C ajeno al equipo. Registrar versión, navegador, red, resultado y tiempos sin conservar credenciales ni conversaciones privadas.

| Área | Evidencia local | Comprobación pendiente |
| --- | --- | --- |
| Inicio y cuenta | La sesión existente tiene prioridad. Las aperturas simultáneas comparten el intento de invitado. Un error de lectura del perfil ahora impide sobrescribirlo y ofrece reintento. La misma foto puede volver a seleccionarse. | Abrir en incógnito sin formulario, crear un recuerdo autorizado y vincular Google desde Crear cuenta. Verificar mismo identificador y recuerdo. Probar por separado iniciar sesión con otra cuenta, nombre opcional, foto, eliminación, recarga y cierre de sesión. Revisar que otra identidad no vea el historial. |
| Avisos públicos | /privacy y /terms responden en español e inglés sin requerir sesión y tienen enlaces desde cuenta y privacidad. | Abrir directamente sin cookies en la URL final. Revisar que los textos reflejen las prácticas reales de conservación, borrado y contacto antes de publicarlos. No se certifica cumplimiento legal. |
| Conectar | Pruebas de traducción, cola de reproducción, límites de reintento, reconexión, controles del micrófono y recuperación. | A y B usan español e inglés, alternan texto y voz, niegan y vuelven a permitir micrófono, interrumpen la red y regresan. Confirmar ausencia de duplicados y que el audio traducido no vuelve al micrófono. |
| Explorar | Pruebas de sesiones consecutivas, subtítulos tardíos, consentimiento, recuperación y análisis por sesión. | Finalizar con guardado activado y comenzar otra escucha enseguida. Recargar y comprobar dos sesiones, títulos, clasificación, resumen y segmentos finales. Repetir sin guardar y comprobar ausencia de copia. El análisis pendiente necesita el navegador abierto o una visita posterior. |
| Construir | Interfaz de invitado renderizada, lógica de tablero y revisión de políticas y RPC. | A crea un equipo, renueva una invitación, B entra con la nueva y C queda fuera. Probar mensajes, ideas, tareas, asignación, decisión, persistencia tras recarga, pérdida de red y expulsión. Comprobar vencimiento a las 24 h y que una cuenta vinculada no prolongue el equipo temporal. |
| Memoria | Fechas, duración, filtros, recuperación por propietario, selección de fuentes y rechazo de material ajeno en pruebas controladas. | Comparar fechas y duración con las sesiones reales. Editar notas, exportar, preguntar sobre una y varias fuentes y verificar citas contra la transcripción. Probar consulta sin evidencia y acceso denegado desde C. |
| UX y velocidad | Rutas y HTML compilado, estados de carga y error. Sin rediseño del inicio. | En móvil y escritorio revisar teclado, foco, navegación atrás, textos largos, botones, rotación y desplazamiento. Medir inicio y reconexión, p50 y p95 con número de muestras para subtítulos, traducción y audio. Distinguir señal de salida de sonido físico. |

## Supabase y costos

En el SQL Editor del proyecto correcto ejecutar únicamente las dos consultas de lectura por separado. En macOS, copiar primero una y ejecutar antes de copiar la siguiente.

~~~sh
pbcopy < supabase/tests/phase9_readiness.sql
~~~

Esperar diez filas verdaderas. Luego copiar el control de permisos.

~~~sh
pbcopy < supabase/tests/beta_access_readonly.sql
~~~

Esperar once filas con las tres columnas booleanas verdaderas. Se inspeccionan RLS, existencia de políticas de lectura, permisos básicos y la vista de proyectos con seguridad del invocador. Una desviación exige revisar el objeto. El catálogo por sí solo no prueba aislamiento efectivo.

El SQL local limita por identidad las operaciones de IA a 20 por minuto y agrega un límite compartido de 120 por minuto para invitados en puente_consume_ai. Hay cupos diarios por operación y control separado de voz. Los límites de solicitudes no fijan un máximo de gasto por duración. Verificar uso real, presupuesto y alertas del proyecto antes de la beta.

El [catálogo de OpenAI](https://developers.openai.com/api/docs/models/) incluye GPT-6 Luna, GPT-Transcribe, GPT-Realtime-Translate, GPT-Realtime-Whisper y GPT-Realtime-2.1 mini. La [tarifa de traducción en vivo](https://developers.openai.com/api/docs/pricing/) de USD 0,034 por minuto equivale a USD 2,04 por hora de traducción, sin otros servicios. El [retiro de gpt-4o-mini-tts](https://developers.openai.com/api/docs/deprecations/) está anunciado para el 6 de enero de 2027. Probar la alternativa con presupuesto autorizado antes de cambiar la configuración. Ni el catálogo ni las pruebas simuladas demuestran acceso de esta cuenta. Verificar errores 401, 403, 429, disponibilidad de cada modelo y salida audible en HTTPS.

## Prueba manual de voz antes de cambiar el modelo

El intento real falló con ENOTFOUND antes de recibir audio. La configuración predeterminada sigue sin cambios. Con acceso a OpenAI, ejecutar desde la raíz del proyecto. La prueba usa la clave del entorno local y solicita hasta dos muestras facturables de voz coral, una en español y otra en inglés. No accede a Supabase.

~~~sh
node --env-file=.env.local scripts/check-speech-live.mjs --live
~~~

El script usa la síntesis de la aplicación, comprueba la transcripción y muestra la ruta de cada WAV temporal. Escuchar ambos archivos en macOS con afplay. Verificar pronunciación, fidelidad al texto, pausas, cortes y volumen. Registrar firstAudioMs (primer fragmento), readyMs (WAV completo disponible para la aplicación), duración, picos, muestras saturadas y usage del proveedor. Comparar el uso con la facturación. Dos muestras no permiten estimar percentiles. No cambiar el valor predeterminado sin validar sonido, tiempo y costo.

## Publicación después de la aprobación

`En` es la ruta de un archivo regular vacío de cero bytes, agregado al índice antes de la auditoría. Se desconoce su origen. Se retiró del índice sin borrarlo del disco y se excluyó localmente en .git/info/exclude. La exclusión en .vercelignore y el uso de una copia limpia evitan subirlo. No usar git add global ni commit sin rutas en la carpeta original.

Después de resolver los bloqueos y recibir confirmación, ejecutar este bloque en zsh. Publica el commit de desarrollo solo si main remoto es antecesor, la copia está limpia y pasan los controles. Si hay divergencia o protección de rama, detenerse y usar revisión por PR. No forzar. Confirmar antes qué rama activa producción en Vercel.

~~~sh
(
  set -euo pipefail
  cd /Users/lautarofrandino/Developer/puente
  git fetch origin
  revision=$(git rev-parse connection/development)
  git merge-base --is-ancestor origin/main "$revision"
  test -z "$(git ls-tree --name-only "$revision" -- En)"
  carpeta=$(mktemp -d)
  git worktree add --detach "$carpeta" "$revision"
  cd "$carpeta"
  npm ci
  npm audit
  npm audit --omit=dev
  npm run check:release
  test -z "$(git status --porcelain)"
  git push origin "$revision:refs/heads/main"
  git fetch origin main
  test "$(git rev-parse FETCH_HEAD)" = "$revision"
  cd /Users/lautarofrandino/Developer/puente
  git worktree remove "$carpeta"
  git fetch origin main:main
)
~~~

Si Vercel despliega automáticamente main, esperar ese despliegue y comprobar el commit desde el panel. [Integración Git de Vercel](https://vercel.com/docs/git). Solo si la integración automática está desactivada y main remoto coincide con la revisión aprobada, usar la [CLI de Vercel](https://vercel.com/docs/cli/deploy) con el enlace local del proyecto y las variables de producción ya configuradas.

~~~sh
(
  set -euo pipefail
  cd /Users/lautarofrandino/Developer/puente
  git fetch origin main
  test "$(git rev-parse FETCH_HEAD)" = "$(git rev-parse connection/development)"
  test -z "$(git ls-tree --name-only FETCH_HEAD -- En)"
  node -e 'if (require("./.vercel/project.json").projectName !== "puente") process.exit(1)'
  carpeta=$(mktemp -d)
  git archive FETCH_HEAD | tar -x -C "$carpeta"
  mkdir -p "$carpeta/.vercel"
  cp .vercel/project.json "$carpeta/.vercel/project.json"
  cd "$carpeta"
  vercel deploy --prod --verify
)
~~~

Comprobar el dominio publicado y las rutas sin iniciar sesión. Sustituir el dominio si Vercel asignó otro.

~~~sh
for ruta in / /privacy /terms /connect /explore /build /memory /settings; do
  curl -fsS -o /dev/null -w "%{http_code} $ruta\n" "https://puente-nu-five.vercel.app$ruta"
done
~~~
