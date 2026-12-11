# CONNECTION

**The world speaks your language.**

CONNECTION evoluciona PUENTE, el prototipo original de Supabase Builder Day. El nombre visible cambia en esta rama. El repositorio, los proyectos existentes y las rutas públicas conservan la infraestructura de PUENTE.

## Candidata

- **Aprender** ofrece interpretación con captura consentida, WebRTC y fallback por segmentos, subtítulos, voz y marcas guardables.
- **Mensajes y Espacios** reutilizan el motor de salas para texto traducido, turnos de voz, ideas, decisiones y tareas. Las nuevas invitaciones expiran y requieren una cuenta verificada.
- **Memoria y Asistente** reúnen transcripciones, traducciones, búsqueda, edición y exportación. El asistente trabaja con las fuentes autorizadas de la sesión.
- **Ajustes** conserva perfil privado, idioma y voz. El acceso invitado sigue disponible para Aprender.

## Ejecutar y verificar

Usá Node.js 24, instalá con `npm install` y configurá `.env.local` a partir del ejemplo. Apuntá a staging, aplicá las migraciones pendientes y ejecutá `npm run dev`.

```sh
npm run typecheck
npm run test:unit
npm run build
npm run check:secrets
npm run test:live
```

La página `/diagnostics` está habilitada en desarrollo. Consultá el [informe de entrega](docs/MORNING_REPORT.md) para los resultados reales, SQL, checklist de audio y salas, y preparación de preview. La [arquitectura](docs/ARCHITECTURE.md) y el [motor](docs/communication-engine.md) explican las interfaces reutilizables.
