# Delivery backlog

## Después del lanzamiento

- Refinar animaciones, espaciado y transiciones de carga a partir de la revisión en móvil y escritorio.
- Evaluar comunicación simultánea, idempotencia de reenvíos manuales, historial extenso del tablero y enlaces precisos a salas históricas.
- Conciliar mediciones con facturación de WebRTC y síntesis, revisar retención de métricas y ampliar pruebas prolongadas por dispositivo.
- Evaluar reutilización independiente de motores según [fase 8](FASE_8.md). Los bloqueos de seguridad, síntesis y aceptación siguen siendo previos al lanzamiento.

| Phase | Scope | Exit criteria |
| --- | --- | --- |
| 0 · Confirm baseline | Verify guest Auth, Realtime credential issue, fallback captions and audible output, room SQL, presence and memory on staging. Collect browser and upstream request diagnostics. | Desktop and mobile tests pass. Two guests exchange translated text and voice turns. Cross-account access is denied. |
| 1 · Common engine | Deduplicate translations by room, message and target language. Stabilize retries, permissions, audio queues and provider failover. Measure latency and cost. | Two guests with the same target language reuse a result; unauthorized guests cannot read it. Failed work retries safely. |
| 2 · Learn and Memory | Mark moments, live contextual questions, source citations, searchable libraries and a minimal knowledge map. | A marked moment links back to its transcript. Deleting a session removes its derived sources. |
| 3 · Social discovery | Opt-in profiles, interests, projects, people search, contacts, Messages, public and private communities. Ship blocking, reports and a restricted moderation queue before discovery is visible. | Real results only. Contact and membership workflows pass positive and negative access cases. Blocking suppresses contact and recommendations. |
| 4 · Spaces and media | Custom channels, documents, decisions and roles. Run a LiveKit spike, then test group audio and shared target-language output using private credentials and consent. | Three participants can use separate languages with measurable audio quality and budget. Voice turns remain available on failure. |
| 5 · Global experience | Roll out the eight destinations with keyboard and mobile testing, grounded document drafts and explicit publish actions. | Preview passes browser, RLS, integration and scope checks. Production changes only after approval. |

## Near-term work

1. Run the full live smoke from a network-enabled environment and verify the phone and desktop audio paths. Use the documented segmented route when credential issuance fails.
2. Prove same-language translation reuse and membership isolation using independent browsers. Add a distributed cache after measuring instance-local hit rate and cost.
3. Publish a staging preview with independent Supabase state and exercise guest and member transitions.
4. Implement profile privacy and blocking before exposing Explore. Build navigation entries only when their underlying workflows can be used.

## Candidata CONNECTION

- Implementados en rama: marca y navegación P0, perfil privado y vinculación de identidad, invitaciones revocables con caducidad, control de origen y micrófono, momentos, exportación/edición de Memoria y citas de segmentos.
- Próximo gate: aplicar el esquema únicamente en staging y ejecutar el SQL transaccional, el smoke real y la matriz de micrófono/voz/latencia. Comprobar enlaces anteriores y que los invitados convierten la misma identidad.
- Pendientes P0: eliminación integral de cuenta con política de contenido compartido, administración avanzada de canales y roles, y preguntas durante captura sin guardar. La voz de proveedor requiere migración del modelo antes de su fecha de retirada.
- P1 oculto hasta confirmar P0: Explore, descubrimiento de perfiles, conexiones sociales, comunidades, moderación y voz grupal simultánea.

## Construir · Segunda etapa

- Paginación independiente de canales, ideas y tareas. Reenvío idempotente ante confirmación perdida y resolución de ediciones concurrentes.
- Citas comprobadas automáticamente, documentos compartidos con autorización específica y búsqueda en decisiones antiguas.
- Interpretación simultánea, audio original con consentimiento, medición de latencia real y estabilidad prolongada. Ajustar animaciones y consumo después de probar en dispositivos.

## Memoria · Refinamiento integral

- Validar con dos identidades, segundo navegador, más de 100 sesiones y pérdida de acceso a una fuente durante la consulta.
- Búsqueda paginada en servidor, navegación a la intervención exacta y detección de conflictos entre pestañas. Mantener las notas personales fuera de la comparación.
- Evaluar fidelidad de las respuestas multilingües contra las citas y medir tiempos y consumo con fuentes extensas.

## Fase 6 · Validación integral

- Ejecutar [aceptación en desarrollo](INTEGRATION.md) y adjuntar resultados de navegador, aislamiento, red, audio y costos.
- Revisar salida con texto pendiente, conflictos entre pestañas, reenvío manual tras confirmación perdida y continuidad de invitaciones tras autenticación en otro dispositivo.

## Fase 7 · Antes del lanzamiento

- Validar reemplazos de voz y texto antes del 6 y 14 de enero de 2027 según [RELEASE.md](RELEASE.md). Recalibrar costos y pruebas con los modelos elegidos.
- Confirmar avisos de dependencias con red, límites efectivos y gastos por proyecto. Probar eliminación con copias pendientes en varios dispositivos.
- Ejecutar aceptación real en Preview aislado, incluida la ampliación SQL de Construir y RLS con tres identidades.
