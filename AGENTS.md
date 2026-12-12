# PUENTE — continuidad

Leé docs/STATUS.md y docs/SUPABASE_RECONCILIATION.md antes de avanzar. Conservá el inicio aprobado y el trabajo previo del usuario. Trabajá en connection/development. PUENTE es independiente. AION-SF queda fuera de alcance.

Primero validá la base en PostgreSQL aislado, luego confirmá el destino de desarrollo y contrastá el diagnóstico antes y después. Mientras puente-global carezca de clasificación, tratá sus datos como producción. No ejecutes SQL de escritura en producción sin autorización explícita. Consultá antes de costos nuevos, cambios irreversibles o permisos sensibles. Nunca imprimas claves o archivos de entorno.

Después de validar Supabase, seguí Conectar → Explorar → Construir → Memoria → UX → seguridad, costos y pruebas → versión estable → evaluación de AION. Distinguí inspección, pruebas locales, integración y evidencia física. Registrá bloqueos y decisiones en docs/STATUS.md. Usá commits por etapa y evitá incluir archivos ajenos.
