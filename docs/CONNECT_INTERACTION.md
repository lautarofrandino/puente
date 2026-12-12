# PUENTE · En persona

La pantalla usa un par de selectores de recepción, dos espacios de voz abiertos, historial y una barra compacta. En vivo por frases activa el micrófono una vez y usa el modo semidúplex existente. Por turnos muestra un micrófono por participante. El halo se actualiza con el nivel de micrófono. La barra abre escritura y un único diálogo de ajustes. Cada intervención conserva autor, idioma detectado cuando está disponible, traducción, original y tiempo transcurrido.

Pausar libera la captura actual. Reanudar vuelve a abrirla en vivo y deja el micrófono preparado en modo por turnos. Escribir o abrir los ajustes durante una captura pausa primero. Cambiar de modo, volver a Conectar y finalizar cancelan la captura, las peticiones y la reproducción. Los textos y clips en curso pueden descartarse al cancelar. Finalizar conserva el historial de frases ya entregadas para guardarlo con consentimiento.

## Diagnóstico de voz

Si Supabase todavía no tiene la función de cuota dedicada, el endpoint autenticado usa el presupuesto de traducción existente. Conserva el límite anterior y declara el camino con la cabecera `X-Puente-Voice-Quota: legacy`. Si el presupuesto anterior tampoco admite la solicitud, Ajustes indica la migración pendiente. Si existe la cuota dedicada, su rechazo mantiene el 429 y no intenta gastar otro presupuesto.

El test del endpoint compilado con respuestas controladas comprobó WAV válido bajo ambos presupuestos, 503 cuando la ruta anterior carece de presupuesto y 429 para cuota dedicada agotada. Las tres variables requeridas están presentes. La prueba real volvió a detenerse en Supabase Auth y la petición directa a OpenAI falló con `ENOTFOUND`. El código ya no contiene el mensaje genérico reportado. Para identificar qué devolvió el navegador del usuario, se necesita el estado HTTP y el código actual de `POST /api/puente/voice`, sin cabeceras de autorización. [Diagnóstico de voz](./VOICE_P0.md)

## Cómo verificar

1. En staging aplicar, si faltan, las migraciones `20261211160000_puente_conversation_audio_quota.sql` y `20261211170000_puente_voice_diagnostics.sql`. Ejecutar `npm run dev` y `npm run test:live -- --voice-only http://localhost:3000` en terminales separadas. Desde Ajustes → Voz y audio probar coral y marin con salida predeterminada y volumen no nulo.
2. Abrir `http://localhost:3000/connect` → En persona. Cambiar el idioma de interfaz y comprobar que los controles se traducen. Seleccionar Español e English, intercambiar y verificar que cambia el destinatario mientras el idioma de interfaz se mantiene.
3. En Por turnos, usar ambos micrófonos y confirmar escucha, traducción y repetición. Escribir un turno con cada participante. Comprobar que el campo se oculta al cerrar el teclado. Desactivar subtítulos y verificar que se mantienen las acciones de audio. Activar el original desde ajustes.
4. En En vivo por frases, comenzar con un único permiso. Hablar en ambos idiomas dejando terminar cada salida. Verificar pausa y reanudación, silenciar durante reproducción, cambiar de modo mientras escucha y finalizar. Confirmar que el indicador de captura del navegador se apaga en pausa, cambio de modo y al finalizar. Abrir los ajustes, cambiar voz, velocidad, volumen, micrófono y, en navegador compatible, salida.
5. Con varias frases, desplazarse hacia arriba y recibir otra frase. Verificar que el desplazamiento se conserva. Volver al final y verificar que el historial vuelve a seguir las frases nuevas. Guardar únicamente tras marcar el consentimiento de ambas personas y comprobar Memoria.
6. Repetir en una ventana de escritorio y un teléfono. Sacar capturas de la vista inicial y de una conversación con texto.

TypeScript, build, 24 unitarias y escaneo de secretos pasaron. El HTML inicial se verificó en español e inglés, con idioma de recepción francés y sin campo de escritura visible. El entorno no pudo acceder a localhost desde el agente. Chrome headless abortó en 1440×900 y 390×844, por lo que quedan pendientes las capturas reales, los gestos de navegador y el audio audible. No se desplegó ni se migró producción.
