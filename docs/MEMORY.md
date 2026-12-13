# Memoria · Fase 5

> [Fase 9](FASE_9.md) actualiza filtros, clasificación, orígenes de proyecto y consulta personal con referencias.

## Recorrido

Inicio muestra el área de origen de los cuatro recuerdos recientes. El campo de pregunta prepara la consulta sobre la última sesión disponible sin borrador de escucha pendiente. El usuario revisa y envía la pregunta desde Asistente.

En Memoria se puede filtrar por Conectar, Explorar o Construir. La búsqueda local admite varias palabras, diferencias de mayúsculas y acentos. Incluye título, evento, notas personales, traducción, original y listas del resumen. Solo busca en registros cargados. Cargar recuerdos anteriores agrega otra página de hasta 100, ordenada por fecha e ID. La biblioteca de Explorar conserva su propia ventana inicial.

Cada recuerdo permite volver a su área de origen. El enlace abre el área general porque las copias históricas no siempre conservan un identificador de sala. El borrador de escucha ofrece revisión en Explorar sin habilitar el micrófono. Si ya hay una sesión de Explorar abierta se vuelve a ella.

## Origen y privacidad

| Área | Registro personal | Límite |
| --- | --- | --- |
| Conectar | Conversación en persona o mensajes privados autorizados | La copia privada remota mantiene el RPC de consentimiento por mensaje. |
| Explorar | Evento, escucha o importación con notas y marcas | El borrador de escucha se debe finalizar para consultar. |
| Construir | Copia solicitada por el usuario con mensajes y contexto del tablero | La ficha muestra las ideas, tareas y decisiones guardadas en ese momento. El resumen publicado sigue en el espacio. |

Se mantienen las políticas RLS y la separación por propietario. El listado, apertura, edición y eliminación filtran por identidad. El cambio de cuenta limpia selección, preguntas, búsqueda y edición. Si el servidor carece de puente_save_room_memory se informa el fallo. Guardar como evento perdería la comprobación de membresía y el contexto.

## Comparar recuerdos elegidos

1. Abrir una sesión guardada y elegir Fuentes → Comparar recuerdos elegidos.
2. Añadir entre uno y cinco recuerdos de cualquier área. Para un recuerdo antiguo cargar antes la página correspondiente.
3. Preguntar por texto o voz y revisar las fuentes de la respuesta. Abrir fuente vuelve a verificar el propietario de la otra sesión.

La API acepta de dos a seis identificadores únicos, con la sesión actual primero. Relee cada fila con la identidad autenticada. Rechaza selecciones incompletas, ajenas o con borradores pendientes antes de usar la cuota ask. No mezcla automáticamente todas las colecciones. La comparación utiliza las transcripciones personales guardadas. No recupera salas en vivo, documentos, notas personales, resúmenes ni contexto del tablero. Una pregunta sobre la sesión individual sí puede usar el contexto guardado de esa sesión.

El servidor distribuye un presupuesto de 80000 caracteres serializados entre las fuentes. Divide textos sin marcas en fragmentos de hasta 3000 caracteres y conserva los tiempos disponibles. Indica cuando usa una selección parcial. Solo devuelve referencias a fragmentos enviados y omite la respuesta comparativa si no hay ninguna referencia válida. El control de índices no verifica la interpretación del modelo.

## Verificación

Sin migración nueva. Construir mantiene la ampliación independiente descrita en [BUILD.md](BUILD.md). Ejecutar npm run typecheck, npm run test:unit, npm run build y npm run check:secrets. Las pruebas de tests/memory.test.mjs usan datos sintéticos y dobles de Supabase y OpenAI.

En desarrollo confirmado con HTTPS, guardar un ejemplo por área, comprobar el contexto histórico de Construir tras modificar el tablero y comparar los tres registros. Comprobar que otra cuenta no abre los enlaces. Eliminar una fuente en un segundo navegador y repetir la consulta. Verificar recuperación de borradores, más de 100 registros, navegación móvil y restauración tras perder conexión. Comprobar que una copia privada nunca aparece en la vista compartida.
