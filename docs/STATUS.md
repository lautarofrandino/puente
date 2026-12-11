# Estado de CONNECTION

Base de desarrollo: Área 01 (`a9af398`), sobre la entrega histórica PUENTE (`b3b1bad`). La rama local `connection/development` vive en una copia aislada. El checkout principal conserva el cambio preexistente en `.gitignore`. No se detectó AGENTS.md en la raíz de ninguno de los dos checkouts.

El founder reportó ocho checks de integración aprobados en Ghostty sobre el prototipo. La última ejecución de Área 01 desde Codex falló en Supabase Auth. El DNS del entorno no alcanzó Supabase, OpenAI, GitHub ni Vercel. El rechazo anterior de OpenAI fue HTTP 400 encapsulado como 502. No hay cuerpo del error conservado para atribuir la causa. Este estado no se considera una aprobación de P0.

Orden de trabajo: identidad visual y navegación; cuenta y preferencias; seguridad de invitaciones; intérprete y biblioteca; evidencia y candidata. P1 (descubrimiento social, comunidades y voz grupal) queda detrás de la aprobación real de P0.

## Candidata CONNECTION

- Implementación P0 en `ac9e9cf`. Identidad visual, email verificable y perfil privado, invitaciones con vencimiento, intérprete con origen manual y marcas, decisiones compartidas y Memoria con exportación y referencias autorizadas.
- Pasaron 9 pruebas unitarias, `typecheck`, `build` con configuración del proyecto, `check:secrets` y `git diff --check`. Compilación verificada sin clave OpenAI en los chunks del navegador.
- El proyecto no define un script de lint. Los tres modos de `test:live` intentados (completo, Realtime y voz) se detuvieron en Supabase Auth con `AuthRetryableFetchError`. DNS devolvió `ENOTFOUND` para Supabase y OpenAI. Next dev devolvió `listen EPERM` en el puerto local de esta sesión.
- El SQL de aceptación se preparó para staging y no se ejecutó. Faltan confirmaciones de navegador, audio audible, dos usuarios independientes, permisos remotos y latencias. No se aplicó SQL remoto ni se publicó.
