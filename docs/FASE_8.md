# PUENTE · Informe y protocolo único de aceptación

> Histórico. El usuario confirmó 21 controles en verde. Para los cambios posteriores usar [fase 9](FASE_9.md), incluida la nueva migración y el cambio de acceso de invitados.
12 de diciembre de 2026 · connection/development · **Bloqueado para producción**

## Evidencia y alcance

Revisados los cuatro commits sobre 8ddd9f0. a932a27 incorporó Construir, 9f3094c Memoria, c065735 navegación y recuperación y 8b50b2f controles de lanzamiento. La referencia local de GitHub quedó en 8ddd9f0 al iniciar. El archivo En estaba agregado al índice y queda fuera de la entrega. El enlace local de Vercel indica puente. DNS impidió confirmar ramas remotas, despliegues y avisos de npm.

Pasaron TypeScript, 116 pruebas, build optimizado, escaneo de recursos, archivos e historial y npm ls --all. Las 21 peticiones al build en proceso verificaron ocho rutas en dos idiomas, dos 404 y tres 401. El contrato usa el SDK real con HTTP simulado, usuarios ficticios y audio sintético. El entorno devolvió EPERM al abrir loopback y Chrome y Chromium salieron con 134 y 133. Sin evidencia de hidratación, interacción visual, OpenAI, Supabase ni dispositivos en esta versión. Ambas auditorías de npm fallaron por ENOTFOUND. No se ejecutó SQL.

| Área implementada | Evidencia controlada o inspección | Falta aceptar en dispositivos |
|---|---|---|
| Conectar | Controles presenciales, enlaces privados, presencia, entrega, recuperación, consentimiento por mensaje y guardado | Dos personas, micrófonos, voces, latencia, cortes y persistencia entre cuentas |
| Explorar | Frases, subtítulos, cola de audio, separación de captura, marcas, notas, eventos, renovaciones, borradores, preguntas y resumen | Eco físico, calidad, caída de red, reanudación y sesión larga |
| Construir | Creación y búsqueda, invitaciones, chat, turnos, ideas desde mensajes, edición por autor, tareas con fecha y responsable, contexto de equipo y publicación explícita | Esquema incremental, RLS, sincronización real, presencia, retirada de acceso y voz |
| Memoria | Origen automático, búsqueda en páginas cargadas, filtros, selección de 2 a 6 recuerdos, citas y recuperación por propietario. Edición, exportación y borrado disponibles | Acceso cruzado, contenido descargado, borrado en otro dispositivo, precisión de citas y recuperación |
| Transversal | Rutas, ES/EN, idioma del documento, navegación con foco, sesión, invitados, preferencias, estados vacíos y de error revisados en código y render estático | Teclado, lector de pantalla, zoom, contraste, desbordes, permisos y autenticación real |

Corrección de esta fase en Construir. La pérdida de red o la incertidumbre de acceso suspenden traducciones del tablero, sus escrituras y acciones del asistente. Se oculta la memoria compartida hasta recuperar acceso. El tablero mantiene el borrador mientras siga montado. El servidor sigue verificando membresía. Una operación ya enviada puede terminar. Verificar historial antes de reenviar.

## Modelos, seguridad y presupuesto

El [catálogo](../lib/ai-models.ts) agrupa capacidades y precios. El adaptador concentra llamadas y formatos. El control de lanzamiento recorre el catálogo activo y falla desde el retiro declarado. Actualizar fechas, precios y pruebas al cambiar de modelo. La detección de literales cubre app, lib y scripts. Las referencias de fases anteriores en documentos son históricas.

- Traducción de texto, resumen, inteligencia contextual y consultas de memoria usan [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) en Responses, razonamiento desactivado, store=false y esquemas cuando se requieren. Sustituye localmente a [4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini), con [retiro el 14/01/2027](https://developers.openai.com/api/docs/deprecations). Por millón de tokens, entrada baja de 0,40 a 0,10 USD, lectura de caché de 0,10 a 0,01 y salida de 1,60 a 0,50. Escritura de caché a 0,125. Confirmar acceso, calidad, JSON y latencia antes de publicar.
- [Síntesis WAV](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts) conserva gpt-4o-mini-tts a 0,60 USD por millón de tokens de entrada y 12 por millón de audio. **Retiro el 06/01/2027**. La [guía oficial](https://developers.openai.com/api/docs/guides/text-to-speech) requiere Realtime para gpt-realtime-2.1-mini. Cambiar solo el nombre rompe /audio/speech. Antes del lanzamiento implementar y validar el nuevo transporte, fidelidad al texto, cancelación, consentimiento, audio generado por IA, voces, latencia y costo con autorización presupuestaria. No se activó.
- [Traducción en vivo](https://developers.openai.com/api/docs/models/gpt-realtime-translate) a 0,034 USD/min y [transcripción de archivos](https://developers.openai.com/api/docs/models/gpt-transcribe) a 0,0045 USD/min. Sin fecha de retiro encontrada en el calendario para ambos ni para gpt-realtime-whisper, que transcribe la entrada en vivo. Revisar el calendario antes de cada publicación.
- Una hora de traducción cuesta unos 2,04 USD. Con diez minutos adicionales de archivo, 30000 tokens sin caché y 6000 de salida da 2,091 USD. Tres horas solo de traducción dan 6,12 USD. Excluye transcripción en vivo, síntesis, reintentos, impuestos, infraestructura y diferencias de caché. Sin medición de facturas.

~~~sh
npm run costs -- liveMinutes=60 transcribeMinutes=10 textInput=30000 textOutput=6000
~~~

Para otros escenarios separar textInput, cachedInput y cacheWrite sin contar dos veces. voiceInput y voiceOutput requieren tokens medidos. Presupuesto SQL local por usuario y día UTC de 5 live, 15 translate, 10 summarize, 20 ask, 100 room_translate, 10 room_summary, 100 speech y 100 conversation_audio. Revisar límites efectivos en desarrollo. El control general de IA limita 20 operaciones/min por usuario y 120/min entre invitados. La consulta de equipo comparte room_summary. Explorar limita la escucha a tres horas. Los segmentos WAV de entrada admiten hasta 11 s, la síntesis 1200 caracteres. Las cuotas de operaciones no fijan un techo en dólares.

Medición opcional de servidor mediante PUENTE_USAGE_METRICS=1. Registra hora, usuario seudonimizado estable, función, capacidad, modelo, resultado del transporte, latencia, segundos de archivo y tokens disponibles. Cada intento cuenta, incluido un reintento. Un acierto de caché local no llama al proveedor. La emisión de credenciales o la recepción de cabeceras WAV no prueban minutos facturados ni reproducción. No incluye audio, preguntas, respuestas, UUID directos ni claves. Tratar los identificadores como datos personales. Limitar acceso y retención de logs. No hay tabla nueva ni facturación. Agregar solo líneas JSON del catálogo actual o registros con message JSON en un archivo privado local.

~~~sh
node scripts/usage.mjs < "$HOME/Downloads/puente-usage.jsonl"
~~~

Comprobar calls, failed, unpriced y partialUSD por usuario y función. Un importe nulo indica datos insuficientes. La estimación trata entrada sin lectura de caché como normal. Comparar con el panel del proveedor. Eliminar el archivo tras revisar. El escaneo local no acredita configuración remota. Nunca exponer OPENAI_API_KEY en cliente, capturas ni registros.

## Protocolo en Ghostty, MacBook y teléfono

**Detenerse en el primer fallo de seguridad, entorno, costo o pérdida de datos.** Usar dos cuentas de prueba verificadas A y B, una tercera C sin membresía, contenido ficticio y auriculares. Registrar por paso SHA, hora UTC, dispositivo, navegador, resultado esperado y observado, latencia y código HTTP. Omitir tokens, enlaces privados y textos reales. Si falta un requisito, marcar bloqueado.

### 1. Verificar el candidato sin publicar

~~~sh
cd /Users/lautarofrandino/Developer/puente
node -v
git status -sb
git log --oneline 8ddd9f0..HEAD
git diff --check 8ddd9f0..HEAD
git ls-remote origin refs/heads/main refs/heads/connection/development
npm run check:release && npm ls --all >/dev/null
npm audit
npm audit --omit=dev
vercel whoami
vercel project inspect puente
vercel env ls -e preview
vercel env ls -e production
~~~

Esperar Node 24, rama indicada, solo En en el índice, controles en verde y ninguna alerta sin evaluar. Ante DNS, divergencia, proyecto inesperado o variables ambiguas, detenerse. Verificar por separado Preview, overrides de rama, local y Production sin imprimir valores. NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY deben corresponder al mismo proyecto de cada entorno. OPENAI_API_KEY solo en servidor con acceso y límites revisados. Revisar NEXT_PUBLIC_PUENTE_STREAMING_PREVIEW, desactivar NEXT_PUBLIC_PUENTE_AUDIO_DIAGNOSTICS fuera de desarrollo y dejar las métricas apagadas sin autorización. Confirmar login anónimo y por correo y URLs de retorno permitidas para localhost y Preview. Tratar puente-global como producción hasta clasificarlo.

En SQL Editor de **desarrollo confirmado** pegar solo la consulta de catálogo siguiente desde el portapapeles.

~~~sh
pbcopy < supabase/tests/phase8_readiness.sql
~~~

Esperar 21 filas con ready=true. Verifica RLS habilitada, existencia de políticas, permisos de RPC, publicación Realtime y objetos de Construir. No demuestra aislamiento efectivo. Si falta algo, detenerse y comparar el esquema. La ampliación previa 20261212010000_build.sql sigue sin confirmación remota. Fase 8 no agrega migraciones. No repetir SQL, reconciliación, db push ni el script que reconstruye PostgreSQL.

### 2. Abrir la versión local

Con configuración local de desarrollo confirmada, ejecutar en Ghostty y abrir en otra pestaña.

~~~sh
npm run start -- --hostname 127.0.0.1 --port 3000
~~~

~~~sh
open http://127.0.0.1:3000/
~~~

Usar ese origen exacto en las redirecciones de desarrollo. Inicio debe cargar sin activar el micrófono. Recorrer las cuatro áreas y Ajustes. Detener con Control+C. El teléfono requiere HTTPS directo. No usar la IP LAN por HTTP.

### 3. Publicar solo la rama y localizar Preview

Solo tras aprobar la publicación en GitHub, confirmar en Vercel que main es la rama productiva, connection/development crea únicamente Preview aislado y ninguna automatización publica producción o aplica SQL. Revisar el remoto antes de enviar.

~~~sh
git fetch origin
SHA=$(git rev-parse HEAD)
test "$(git branch --show-current)" = connection/development &&
git merge-base --is-ancestor origin/connection/development "$SHA" &&
git push origin HEAD:refs/heads/connection/development
git ls-remote origin refs/heads/connection/development
vercel ls puente -e preview --meta githubCommitSha="$SHA"
~~~

Comparar el SHA completo. Si no aparece un Preview Ready del mismo commit, detenerse. Copiar la URL HTTPS única de ese despliegue desde Vercel. Con el portapapeles conteniendo solo esa URL, ejecutar lo siguiente.

~~~sh
PREVIEW="$(pbpaste)"
PREVIEW="${PREVIEW%/}"
vercel inspect "$PREVIEW"
printf '%s\n' "$PREVIEW/" "$PREVIEW/settings" "$PREVIEW/connect" "$PREVIEW/explore" "$PREVIEW/build" "$PREVIEW/memory" "$PREVIEW/assistant"
open "$PREVIEW/"
~~~

Verificar proyecto, origen, entorno y SHA antes de abrirlo en el teléfono. Usar las mismas URL impresas en ambos equipos. Autenticarse en Preview sin quitar su protección. Mantener A en Mac y B en teléfono.

### 4. Ejecutar los casos en orden

| Ruta y acción | Resultado para aprobar |
|---|---|
| / y /settings · entrar como invitado, recorrer vacíos, alternar ES/EN, voz e idioma receptor. Probar teclado, foco, VoiceOver, zoom 200 %, rotación y teclado móvil. Luego iniciar sesión A en español y B en inglés. | Botones visibles y accesibles, idioma correcto al recargar, voz de prueba audible y ningún permiso anticipado. El invitado no accede al equipo privado. No quedan datos de otra cuenta. |
| /connect · En persona. Denegar micrófono, recuperar permiso y consentir. Alternar «Nos vemos el jueves» y «At ten». Finalizar sin guardar y repetir autorizando guardado. | Error recuperable, subtítulos y voz en idioma receptor. Solo la segunda conversación aparece en Memoria. |
| /connect · crear invitación remota para B. Probar también Mensajes. Intercambiar dos textos y dos turnos. Cortar red de B durante un turno y reconectar. Rechazar y luego autorizar guardado privado con mensajes nuevos. | Identidad y presencia correctas, texto original y traducido, micrófono apagado al volver, historial sin duplicados. Cada autorización limita la copia. Nada privado en Construir. |
| /explore · crear evento y escuchar dos minutos de una lectura de prueba consentida. Probar auriculares y parlante bajo. Marcar una frase, añadir nota, preguntar por un dato y cortar red brevemente. Finalizar, resumir, guardar y reabrir. Interrumpir una segunda sesión autorizada y recuperar el borrador. | Interpretación progresiva, subtítulos, voz sin recaptura, estado real de recuperación, marcas y nota persistentes, respuesta y resumen contrastables. Ninguna reanudación de captura sin permiso. |
| /build · A crea «Equipo 8», busca el espacio, renueva invitación. C prueba el enlace vencido o invalidado. B entra con el nuevo. Probar Sala y Chat en idiomas distintos. | C no ve contenido. A y B ven nombres, idioma y actividad real. Turnos de hasta ocho segundos, original escrito y traducción reproducible. No hay llamada simultánea. |
| /build · A escribe «Acordamos entregar el jueves», vincula una idea y la edita. B intenta editar el original. Crear tarea desde la idea, asignar a B, poner fecha y pasar por en curso y completada. Cortar red en el tablero y volver. | Solo el autor edita texto. Ambos ven referencia, traducción, responsable, fecha y estado al recargar. Durante la desconexión se pausa el tablero y al volver se verifica acceso. |
| /build · Resumir trabajo reciente y preguntar «¿Qué acordamos y qué sugerís?». Guardar en mi Memoria, publicar el resumen por separado y retirarlo. Quitar a B y recargar en el teléfono. | Citas verificables, propuestas diferenciadas, cero tareas nuevas hasta Agregar a tareas. B ve solo lo publicado mientras sea miembro. Tras revocación no puede volver a leer ni escribir. |
| /memory y /assistant · buscar por palabras sin tildes, filtrar las tres áreas, abrir dos recuerdos, usar Atrás y Adelante, editar y comparar tres fuentes. Abrir la URL de A con C. Exportar desde Ajustes y borrar solo un recuerdo de prueba de A. Recargar y repetir consulta. | Origen correcto, citas que abren fragmentos autorizados, exportación personal, C sin acceso, dato borrado ausente y demás recuerdos y espacio intactos. Verificar también desde otra pestaña. |
| /explore · con presupuesto y cuota disponibles, repetir una sesión de 60 min y luego hasta 180 min otro día. | Registrar renovación, pausas, latencia hasta subtítulo y audio, eco, batería y gasto. No dar por pasada la duración completa por una prueba corta. |

Ante 401 revisar sesión, 403 permisos, 404 fuente o invitación, 429 detener consumo y 502/503 revisar acceso al modelo, configuración y cuota. No reintentar a ciegas. Si hay audio sin consentimiento, exposición cruzada, duplicados, pérdida de fuentes, errores persistentes o presupuesto agotado, detener captura, bloquear publicación y conservar solo evidencia redactada. Eliminar únicamente datos ficticios propios y descargas de prueba.

## Publicación final y reversión

- [ ] Resolver síntesis, auditar dependencias con red y repetir controles sobre el SHA definitivo. Adjuntar resultados físicos y RLS, verificar costos y variables de Production por separado.
- [ ] Confirmar repositorio, rama principal, Preview y configuración de dominio. Copiar la URL inmutable de la última producción sana y registrar su SHA. Obtener autorización explícita de producción.
- [ ] Con integración Git de Vercel, abrir la comparación con el comando siguiente. Revisar y fusionar por PR solo tras autorización. Usar merge commit para poder revertir el conjunto. No promover el Preview conectado a desarrollo.

~~~sh
open https://github.com/lautarofrandino/puente/compare/main...connection/development
git ls-remote origin refs/heads/main
vercel ls puente -e production
~~~

- [ ] Tras la fusión, repetir los dos últimos comandos, comprobar que el SHA de producción coincide con main y verificar HTTPS, Inicio y navegación sin crear datos. Si falla, detener tráfico de prueba y con autorización de reversión copiar la URL anterior sana y ejecutar en el proyecto confirmado.

~~~sh
PREVIOUS="$(pbpaste)"
vercel inspect "$PREVIOUS"
~~~

Confirmar manualmente que es producción anterior del mismo proyecto y que sus modelos siguen disponibles antes de revertir.

~~~sh
vercel rollback "$PREVIOUS"
vercel rollback status puente
~~~

Para alinear GitHub, usar Revert en la PR fusionada, revisar la PR inversa y repetir validación antes de fusionarla. No forzar ramas ni revertir bases de datos. Un rollback de código no restaura datos borrados ni modelos retirados. Referencias de Vercel para [listar](https://vercel.com/docs/cli/list), [inspeccionar](https://vercel.com/docs/cli/inspect) y [revertir](https://vercel.com/docs/cli/rollback).

## Evolución independiente

Una evaluación posterior de AION podría reutilizar interpretación por segmentos y en vivo, traducción por receptor, eventos con marcas, preguntas con referencias, memoria por propietario y colaboración internacional con permisos. Mantener interfaces por capacidad, identificadores de origen y consentimiento explícito en cada transferencia. No compartir credenciales, bases, identidades ni audio por defecto. No se implementó integración.

Backlog posterior en [BACKLOG](BACKLOG.md). Las mejoras visuales y llamadas simultáneas quedan fuera del cierre.
