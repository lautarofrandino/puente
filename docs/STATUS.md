# PUENTE — 11 de diciembre de 2026

## Prioridad actual · Conectar, pasos 1 a 4

El usuario confirmó el PASS de PostgreSQL 17, la ejecución de la reconciliación y la entrada de dos personas mediante enlace. Reportó que el invitado figuraba como Guest y que faltaba audio traducido. No repetir SQL de escritura. CSV posterior revisado. Sigue pendiente clasificar puente-global y confirmar el destino de Preview.

La rama incluye cambios de presencia, nombre por identidad, activación explícita de voz, cola durante grabación, idiomas y diagnósticos de tiempos. Pasaron 43 pruebas locales incluidas dos de renderizado y una de integración controlada. No equivalen a dos dispositivos. En este entorno DNS devolvió ENOTFOUND, Chrome terminó con 134 y PostgreSQL 17 no pudo reservar memoria compartida. Seguir [la prueba por turnos](CONNECT_REMOTE.md) antes de comunicación continua, rediseño, Mensajes, revisión presencial y Memoria. No avanzar con Explorar. No hubo despliegue, cambio de claves o acceso de escritura al proyecto alojado.

### Inventario remoto posterior a la reparación

El CSV aportado por el usuario no muestra objetos requeridos ausentes. Las 15 tablas inventariadas tienen RLS habilitado. Se verificaron kind de tareas con valor predeterminado task, permisos por columna de mensajes, políticas de Presence, publicación de mensajes y tareas, trigger activo, funciones de voz y checkpoints. El catálogo no prueba entrega, escucha ni cuota restante. pg_cron está instalado, sin evidencia de que se ejecute el trabajo de limpieza. No se detectó supabase_migrations.schema_migrations. No ejecutar db push automáticamente.

La ruta de transcripción sin par de idiomas consume translate (15 al día según 160000 local), independiente de speech y room_translate. Se evita reintentar rechazos 4xx del proveedor encapsulados en 502 salvo timeout 408. No se cambiaron cuotas.

## Fase 0 · Recuperación

Al inicio, connection/development (c8a7eaa) incluía main (b3b1bad) y cinco commits adicionales. Las referencias locales de origin coincidían. GitHub no respondió por DNS. review/puente-orbital quedó intacta. Sin stashes. El commit 8bdb52d conserva 76 archivos de la candidata y el diagnóstico previo. El archivo vacío En sigue preparado fuera de los commits. Los dos registros de Cursor disponibles sólo contienen errores de límite. La evidencia recuperable está en Git, los archivos y docs. No se cambió el diseño, AION ni las claves.

| Área | Código recuperado | Evidencia pendiente |
| --- | --- | --- |
| Conectar | local-conversation, build-room y remote-call-stage, turnos, presencia, mensajes, consentimiento y checkpoints | Voz presencial confirmada por el fundador. Validar continuidad, eco, interrupciones, dos dispositivos y reconexión. Las salas comparten texto y voz sintetizada por turnos. |
| Explorar | Intérprete en puente-app, WebRTC con proveedor, segmentos, marcas y guardado de eventos | Sigue siendo relevante el 502 de credenciales en api/puente. Confirmar respuesta actual y fallback. Faltan validación prolongada, importación y organización por evento. |
| Construir | Salas, miembros, invitaciones, traducción, tareas, ideas, decisiones y memoria compartida | Probar RLS y sincronización con dos cuentas. Falta verificar asignaciones y audio de equipo. |
| Memoria | Sesiones, segmentos, consultas, exportación, guardado incremental y registros de equipo | Probar persistencia, recuperación, aislamiento y eliminación. Revisar trazabilidad y relaciones entre fuentes. |

## Fase 1 · Evidencia anterior al reporte del usuario

Último inventario informado por el fundador: rooms.kind y rooms.expires_at presentes, room_tasks.kind ausente. No verificado de nuevo. La migración 070000 agrega la columna y el permiso de inserción. 110000 depende de ella para is_decision. Confirmar los entornos antes de intervenir. No hay staging confirmado.

Pasaron 37 unitarias, TypeScript, build, escaneo de secretos y revisión de espacios. Sin servidor PostgreSQL, initdb, Docker ni DNS para descargar dependencias. Pendientes la ejecución del banco local, Auth real, SQL alojado, PostgREST, Realtime, OpenAI, navegador y dispositivos. Seguir [el procedimiento](SUPABASE_RECONCILIATION.md). No publicar ni iniciar nuevas funciones hasta resolver la base. El historial inferior describe versiones anteriores.

## Historial de CONNECTION

Base de desarrollo: Área 01 (`a9af398`), sobre la entrega histórica PUENTE (`b3b1bad`). La rama local `connection/development` vive en una copia aislada. El checkout principal conserva el cambio preexistente en `.gitignore`. No se detectó AGENTS.md en la raíz de ninguno de los dos checkouts.

El founder reportó ocho checks de integración aprobados en Ghostty sobre el prototipo. La última ejecución de Área 01 desde Codex falló en Supabase Auth. El DNS del entorno no alcanzó Supabase, OpenAI, GitHub ni Vercel. El rechazo anterior de OpenAI fue HTTP 400 encapsulado como 502. No hay cuerpo del error conservado para atribuir la causa. Este estado no se considera una aprobación de P0.

Orden de trabajo: identidad visual y navegación; cuenta y preferencias; seguridad de invitaciones; intérprete y biblioteca; evidencia y candidata. P1 (descubrimiento social, comunidades y voz grupal) queda detrás de la aprobación real de P0.

## Candidata CONNECTION

- Implementación P0 en `ac9e9cf`. Identidad visual, email verificable y perfil privado, invitaciones con vencimiento, intérprete con origen manual y marcas, decisiones compartidas y Memoria con exportación y referencias autorizadas.
- Pasaron 9 pruebas unitarias, `typecheck`, `build` con configuración del proyecto, `check:secrets` y `git diff --check`. Compilación verificada sin clave OpenAI en los chunks del navegador.
- El proyecto no define un script de lint. Los tres modos de `test:live` intentados (completo, Realtime y voz) se detuvieron en Supabase Auth con `AuthRetryableFetchError`. DNS devolvió `ENOTFOUND` para Supabase y OpenAI. Next dev devolvió `listen EPERM` en el puerto local de esta sesión.
- El SQL de aceptación se preparó para staging y no se ejecutó. Faltan confirmaciones de navegador, audio audible, dos usuarios independientes, permisos remotos y latencias. No se aplicó SQL remoto ni se publicó.
