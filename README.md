# Faraway Lyrics Studio

App web de transcripción, traducción inglés/español y karaoke. El navegador procesa el audio con modelos descargados de Hugging Face.

## Uso

- Ejecuta `node preview.mjs` y abre http://127.0.0.1:4173.
- En Chrome o Edge de escritorio, abre el video en otra pestaña y comparte el audio de esa pestaña para transcribir. También puedes elegir un archivo de audio.
- Para sincronizar un video de YouTube con una letra propia, pega su enlace, carga un archivo LRC y abre el karaoke. Usa el mismo tiempo de inicio que en el video. Puedes añadir una traducción después de `|` en cada línea.
- La app incluye un `vercel.json` que publica `dist/` directamente, sin paso de compilación.
