# PUENTE · Ajustes y refinamiento orbital

Inicio conserva Black Marble de NASA y los cuatro módulos. La máscara funde la imagen con el fondo obsidiana. Ocho saludos declaran su idioma y quedan excluidos de la traducción del navegador. El crédito a NASA Goddard y las pautas del recurso están en Ajustes → Información → Créditos y licencias.

## Preferencias

`lib/preferences.ts` define el contrato compartido, sus valores iniciales, validación y migración de claves locales previas. Invitados conservan preferencias en el navegador. Las cuentas verificadas pueden guardar en Supabase desde Ajustes. Las selecciones de micrófono y salida quedan en el dispositivo. Conectar, Aprender y Construir toman sus valores iniciales de este contrato y mantienen los cambios de sesión por separado. El avatar usa iniciales.

La prueba de voz usa el endpoint autenticado de síntesis y el idioma receptor, sin sustituir la voz solicitada por la del navegador. Cambiar el modelo acústico de Realtime, fijar el idioma original o cambiar la velocidad en Aprender activa el intérprete por segmentos cuando sea necesario. La selección explícita de salida depende de AudioContext.setSinkId y de los permisos del navegador. El volumen original controla el monitoreo local en Aprender y está inicialmente silenciado. La prueba de micrófono mide el nivel de entrada localmente.

## Revisar en desarrollo

1. En un proyecto Supabase de pruebas, aplicar las migraciones pendientes en orden, incluida `20261211130000_puente_preferences.sql`. Requiere la función existente `public.connection_permanent_user()`.
2. Ejecutar `npm run dev` y abrir `http://localhost:3000`. Revisar Inicio y Ajustes en escritorio y móvil. Cambiar idioma, voz, subtítulos y tamaño, recargar y revisar que se mantengan.
3. Abrir Ajustes → Voz y audio. Subir el volumen de voz traducida y pulsar Probar voz con coral, alloy, marin y cedar. Probar micrófono y comprobar que el medidor responde solo con la captura habilitada. Revisar la salida en un navegador compatible.
4. Entrar con dos cuentas verificadas en perfiles de navegador independientes. Guardar preferencias distintas y confirmar que cada cuenta solo puede leer y escribir su fila. Verificar que una identidad anónima no tiene acceso a las filas de preferencias de cuenta. Completar una sesión de Aprender y dos turnos en Conectar y Construir.
5. En caso de necesitar revisar el flujo de exportación o eliminación, usar exclusivamente registros de prueba y verificar que los registros compartidos de la sala se conservan.

## Validación en esta sesión

TypeScript, compilación, 13 unitarias y escaneo de secretos correctos. El servidor compilado respondió HTTP 200 en Inicio, Ajustes, Conectar, Aprender, Construir y Memoria mediante peticiones en proceso. El repositorio no define un comando lint. `test:live` se detuvo en Supabase Auth con `AuthRetryableFetchError`. El entorno denegó abrir un puerto local con `EPERM`. Quedan pendientes la validación visual, el sonido audible y la RLS en un Supabase de pruebas. No se aplicó la migración en producción.
