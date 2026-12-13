# Construir · Fase 4

> [Fase 9](FASE_9.md) habilita invitados por 24 horas tras aplicar la ampliación incremental. Las instrucciones anteriores de SQL ya no aplican.

> Para aceptación usar solo [fase 8](FASE_8.md). Los comandos históricos de reconstrucción y migración no corresponden a esta validación. El tablero se pausa mientras se verifica el acceso.

## Qué había y qué cambió

La ruta /build ya utilizaba BuildRoom, las sesiones permanentes, los enlaces de 24 horas, las suscripciones a mensajes y tareas, la transcripción, la traducción por receptor, la síntesis, los resúmenes y TeamMemory. El tablero permitía texto, ideas, decisiones y una casilla de finalización. La lista carecía de actividad y el campo de invitación solo admitía códigos. La presencia del equipo solo anunciaba conexión.

Mis espacios permite crear, buscar y entrar con enlace o código. El propietario genera, renueva o revoca invitaciones. Renovar invalida el enlace previo. La vista puente_projects calcula integrantes, tareas completadas sobre el total y última actividad de creación, mensajes o tablero con los permisos del solicitante. La lista se recarga al volver.

- Sala muestra iniciales, nombres visibles, idioma receptor y actividad del micrófono por Presence. La identidad de autorización proviene de Auth. El alias se puede guardar por espacio. Si falta, se usa el último nombre compartido o un identificador corto. Los turnos duran hasta ocho segundos. Se comparte la transcripción y se sintetiza la traducción. Solo hay original escrito. Se puede cancelar, detener, cambiar idioma, voz y subtítulos.
- Chat y Sala comparten los 50 mensajes recientes. Realtime combina eventos por ID, recupera historial al volver y revisa membresía cada 12 segundos. Esto evita duplicar un evento recibido por dos vías. Reenviar manualmente tras una respuesta incierta puede crear otra fila.
- Ideas y Tareas muestran los 100 registros más recientes en conjunto. La traducción se solicita en grupos de ocho según idioma y contenido. El original permanece disponible. Vincular una idea desde un mensaje conserva su referencia. Crear una tarea desde una idea conserva la propuesta y copia el texto y la referencia. Cualquier integrante puede asignar a un miembro, fijar fecha y pasar de pendiente a en curso o completada. Solo el autor puede editar el texto. Los datos históricos sin autor se conservan sin atribución.
- El asistente recibe hasta 25 mensajes y 20 elementos del tablero. Las preguntas incluyen además hasta 25 decisiones registradas y seis resúmenes publicados de hasta 1200 caracteres cada uno. Se pide citar acuerdos y separar propuestas. Las citas generadas requieren revisión humana. Cada tarea sugerida requiere pulsar Agregar a tareas. El asistente no asigna responsables. No hay repositorio de documentos del proyecto ni acceso automático a sesiones privadas.
- Guardar en mi Memoria usa el adaptador personal con mensajes del equipo y contexto del tablero. Publicar un resumen requiere confirmación independiente. Los miembros actuales leen los resúmenes publicados. El autor puede retirarlos. Conectar conserva su flujo de consentimiento privado.

## Prueba y aplicación

En la raíz del repositorio, con PostgreSQL 17 instalado por Homebrew, ejecutar en una terminal local

```sh
PATH="/opt/homebrew/opt/postgresql@17/bin:$PATH" node scripts/test-postgres.mjs
```

El script crea y destruye su propio clúster temporal. Comprueba la base histórica en bases desechables, aplica dos veces la ampliación para verificar repetibilidad y ejecuta supabase/tests/local/build.sql con tres identidades y rollback. Debe terminar con PASS. No dirigir esa prueba a una instancia persistente.

En un proyecto de **desarrollo confirmado** que ya tenga la reconciliación, ejecutar solo el contenido completo de [20261212010000_build.sql](../supabase/migrations/20261212010000_build.sql) en SQL Editor. No ejecutar db push, db:sql ni el archivo de reconciliación. Si el único proyecto es puente-global sin clasificar, esperar a confirmar su entorno.

La ampliación agrega alias por membresía, autor, responsable, vencimiento, progreso, mensaje de origen y fecha de actualización. Reutiliza el directorio autorizado, las tablas, las políticas de equipo y la publicación Realtime. El trigger comprueba autor, pertenencia del responsable y origen dentro del mismo equipo. La vista usa security_invoker. No requiere credenciales nuevas.

## Aceptación pendiente en desarrollo HTTPS

1. Con A crear dos espacios. Renovar enlace, comprobar rechazo del anterior y unir B con otra cuenta. Comprobar que C no lee proyectos, mensajes, tablero, respuestas ni resúmenes. Verificar que B no accede al segundo espacio.
2. Con A en español y B en inglés enviar texto y turnos, verificar original, subtítulos, silencio, cancelación, síntesis y reconexión después de cortar red. Recargar ambos navegadores y comparar IDs.
3. Vincular idea, editar como autor, comprobar rechazo de edición ajena, registrar decisión, crear tarea, asignar a B, fijar fecha y completar desde B. Verificar traducción, persistencia y avance en la lista.
4. Preguntar por una decisión presente y otra ausente. Contrastar las respuestas con las fuentes. Verificar que resumir no crea tareas, aceptar una propuesta y publicar un resumen. Comprobar que una copia personal sigue siendo privada. Revocar acceso a B y volver a probar.
5. Revisar móvil y escritorio, auriculares, latencia y sesiones largas con consentimiento y cuotas de desarrollo.

Validación local de esta entrega con TypeScript, build, 76 pruebas automatizadas y escaneo de secretos. Las pruebas nuevas usan renderizado estático y dobles de base y proveedor. PostgreSQL se detuvo en shmget y Chrome salió con 134. Sin validación remota, acústica ni visual interactiva.
