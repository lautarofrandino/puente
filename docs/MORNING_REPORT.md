# CONNECTION — Informe de entrega

## Candidata

Rama `connection/development`. El primer commit de la candidata es `ac9e9cf`, sobre el motor Área 01 `a9af398` y la entrega original PUENTE `b3b1bad`. Este informe se guarda en un commit posterior. CONNECTION es una marca provisional en la interfaz; infraestructura, rutas públicas y atribución histórica conservan PUENTE. El checkout principal y AION-SF quedaron fuera de los cambios.

## Implementado

- Inicio de marca CONNECTION con la esfera SVG conectada, acciones Conectar/Aprender/Construir, acceso contextual al asistente y sesiones reales.
- Perfil privado y preferencias persistentes. Invitado para el intérprete y vinculación de correo para Mensajes y Espacios. La interfaz también permite solicitar un enlace de acceso para una cuenta existente.
- Salas traducidas, voz por turnos, ideas, decisiones y tareas. Invitaciones con código/enlace de 24 horas, emisión/revocación por dueño y salida por integrantes. Los códigos históricos que usaban el UUID de la sala se reemplazan por invitaciones nuevas al aplicar la migración.
- Intérprete con origen automático o manual, selección de micrófono cuando el navegador enumera dispositivos, subtítulos y voz, control de pausa, marcas y fallback de Realtime por segmentos. Se mantiene el original en texto.
- Biblioteca con búsqueda, exportación JSON, edición de título/resumen, marcas, borrado individual y asistente contextual. Las referencias que devuelve la IA se validan contra los segmentos de la sesión autorizada.
- Pruebas unitarias de cola de voz y cancelación, además de los checks del motor previos. Prueba SQL transaccional de aislamiento, invitación vencida, pérdida de acceso al salir y persistencia de marcas.

## Pruebas y bloqueos

| Comprobación | Resultado |
| --- | --- |
| `npm run typecheck` | Pasó |
| `npm run test:unit` | 9 aprobadas |
| `npm run build` | Pasó con las tres variables configuradas, sin copiar secretos |
| `npm run check:secrets` y escaneo de chunks | Pasaron; la clave de OpenAI no aparece en archivos del navegador |
| `git diff --check` | Pasó |
| Lint | El proyecto no tiene script de lint |
| `test:live`, `--realtime-only`, `--voice-only` | Los tres se detuvieron en Supabase Auth con `AuthRetryableFetchError`. DNS devolvió `ENOTFOUND` para Supabase y OpenAI |
| Servidor, visual y hardware | Next dev devolvió `listen EPERM`. Sin confirmación Chrome/Safari/móvil, voz audible ni latencias reales |
| `supabase/tests/connection_acceptance.sql` | Preparado; no ejecutado. No hay PostgreSQL local ni acceso al proyecto remoto en este entorno |

El 502 histórico representa un rechazo HTTP 400 del proveedor; no se recuperó el cuerpo original. La candidata conserva el fallback. El modelo de voz usado por la ruta actual tiene retirada anunciada para el 6 de enero de 2027. [Referencia de OpenAI](https://developers.openai.com/api/docs/guides/text-to-speech)

P0 aún requiere confirmación en staging. Eliminación integral de cuenta, roles/canales avanzados y preguntas durante una sesión activa quedan pendientes. Explore, comunidad y audio grupal simultáneo siguen fuera de la interfaz hasta el gate P0. El audio original no se almacena.

## Configuración local y SQL

Variables requeridas, únicamente nombres:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `OPENAI_API_KEY`

Importar el bundle desde el checkout de PUENTE. Mantener `.env.local` fuera de Git y apuntar las pruebas a Supabase de staging.

```sh
git fetch /private/tmp/connection-candidate.bundle connection/development:connection/development
git switch connection/development
npm install --no-audit --no-fund
npm run dev
```

En Supabase de staging, habilitar Anonymous Auth, el proveedor de email y la vinculación manual. Configurar las URLs de retorno de Auth y confirmar capacidad de enviar correos antes de validar la conversión. [Conversión de invitado en Supabase](https://supabase.com/docs/guides/auth/auth-anonymous/convert)

Migraciones nuevas:

- `20261211100000_connection_identity_invites.sql`
- `20261211110000_connection_memory_moments.sql`

Si el esquema de PUENTE ya está aplicado en staging, aplicar las dos en ese orden. Si el destino está vacío, `npm run --silent db:sql` emite todas en una transacción. Inspeccionar el destino antes de ejecutar y conservar el historial de migraciones del proyecto. Ejecutar `supabase/tests/connection_acceptance.sql` solo en staging con tres cuentas de prueba confirmadas. El script revierte sus fixtures. No se aplicaron cambios a Supabase producción.

## Checklist manual

1. En `/diagnostics` con Next dev, transcribir y escuchar inglés → español y español → inglés. Repetir portugués, francés, alemán y japonés antes de considerarlos verificados. Anotar tiempo a la primera traducción audible.
2. Forzar fallo de Realtime, confirmar segmentos y guardar una sesión marcada. Cortar y restablecer red. Pausar, silenciar y detener la captura. Confirmar que la pista desaparece del navegador.
3. Convertir un invitado por correo en el mismo navegador. Confirmar mismo ID de usuario y acceso a memoria previa. Probar también acceso por enlace de una cuenta existente.
4. En dos perfiles, entrar con un enlace, traducir mensajes y voz por turnos, sincronizar una decisión y una tarea. Confirmar con un tercero que no puede leer mensajes privados. Revocar la invitación y verificar que no sirve para nuevos miembros.
5. Buscar, editar, exportar y borrar una memoria de prueba. Preguntar algo con evidencia y algo que no aparece en la fuente. Verificar que las referencias apunten a segmentos de la sesión.
6. Ejecutar `npm run test:live`, `-- --realtime-only` y `-- --voice-only` con el servidor de staging disponible.

## Preview, producción y vuelta atrás

Con staging confirmado, publicar solo la rama y usar un preview con variables de staging. No promover el preview ni fusionar a `main` hasta que el founder apruebe P0. Guardar el identificador del despliegue estable antes de una promoción. Si posteriormente se autoriza una promoción y falla el cliente, se puede volver al despliegue anterior mediante `vercel rollback <deployment-id-o-url>`. Vercel no revierte PostgreSQL: como cambió el contrato de invitaciones, revisar compatibilidad del cliente anterior y preparar una migración correctiva hacia adelante antes de producción. No ejecutar un reset de base de datos. [Rollback en Vercel](https://vercel.com/docs/cli/rollback)
