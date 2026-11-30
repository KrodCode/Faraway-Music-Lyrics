# Faraway Lyrics Studio

App web de transcripción, traducción inglés/español y karaoke. El navegador procesa el audio con modelos descargados de Hugging Face.

## Uso

- Ejecuta `node preview.mjs` y abre http://127.0.0.1:4173.
- Pega un enlace de YouTube y pulsa **Usar video de YouTube** para abrir el reproductor dentro de la app. En Chrome o Edge de escritorio, **Transcribir canción completa** comparte el audio de la misma pestaña, vuelve al inicio y graba hasta el final (hasta 8 minutos). **Transcribir fragmento** comienza en la posición del video que elijas. Pulsa **Terminar y transcribir** para decidir dónde termina el fragmento. Después se puede reproducir la grabación con la letra en inglés y español. También puedes elegir un archivo de audio.
- Para sincronizar un video de YouTube con una letra propia, pega su enlace, carga un archivo LRC y abre el karaoke. Usa el mismo tiempo de inicio que en el video. Puedes añadir una traducción después de `|` en cada línea.
- Para reutilizar una sesión, pulsa **Guardar karaoke en este dispositivo**. Al usar de nuevo el mismo enlace, se abren la letra y el audio disponible desde el almacenamiento del navegador. El archivo LRC se guarda asociado al enlace y usa el reproductor de YouTube como reloj. Los guardados no se comparten entre dispositivos.
- **Biblioteca sincronizada** conecta tus dispositivos con el mismo código privado. Después de transcribir o importar un LRC se guarda la letra con sus tiempos. Al volver a usar el mismo video o el mismo archivo de audio, se recupera la letra. El audio se mantiene en el dispositivo. Una canción completa tiene prioridad sobre los fragmentos.
- La app incluye un `vercel.json` que publica `dist/` directamente, sin paso de compilación.

## Seguridad y contribuciones

- La aplicación procesa audio y traducción en el navegador. La API de biblioteca guarda solo texto y tiempos en Vercel Blob privado. Las variables `BLOB_READ_WRITE_TOKEN` y `FARAWAY_LIBRARY_KEY_SHA256` se configuran en Vercel y pertenecen al servidor.
- Para una futura integración que requiera credenciales, guarda los secretos en variables de entorno del servidor. Mantén los valores fuera de `dist/`, de los archivos versionados y de los registros. Revoca una clave si se publica por error.
- Usa títulos descriptivos en commits y PR con el formato `tipo: cambio concreto`. Ejemplos: `upgrade: improve karaoke timing`, `fix: handle invalid audio files` y `security: limit local audio processing`.
