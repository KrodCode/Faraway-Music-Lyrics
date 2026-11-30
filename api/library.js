import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { del, get, put } from '@vercel/blob';

const maxBytes = 512 * 1024;
const cookieName = '__Secure-faraway-library';
const keyPattern = /^(?:yt-[A-Za-z0-9_-]{11}|file-[a-f0-9]{64})$/;

function json(status, data, headers = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } });
}

function equal(value, expected) {
  return value.length === expected.length && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}

function cookie(value, maxAge) {
  return `${cookieName}=${value}; Path=/api/library; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

async function readJson(request, limit = maxBytes) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) {
    throw new Error('Se necesita contenido JSON.');
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let input = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error('El contenido supera el límite de la biblioteca.');
    }
    input += decoder.decode(value, { stream: true });
  }
  return JSON.parse(input + decoder.decode());
}

function cleanSong(input, key) {
  if (!input || !Array.isArray(input.lines) || !input.lines.length || input.lines.length > 500) return null;
  const { track, sourceLanguage, coverage } = input;
  if (typeof track !== 'string' || track.length > 260 || !['en', 'es'].includes(sourceLanguage)) return null;
  if (!(key.startsWith('yt-') ? ['full', 'partial'] : ['file']).includes(coverage)) return null;
  const lines = [];
  let previousStart = -1;
  for (const line of input.lines) {
    if (!line || typeof line.en !== 'string' || typeof line.es !== 'string' ||
        line.en.length > 1000 || line.es.length > 1000 ||
        !Number.isFinite(line.start) || !Number.isFinite(line.end) ||
        line.start < 0 || line.start < previousStart || line.end < line.start || line.end > 86400) return null;
    previousStart = line.start;
    lines.push({ en: line.en, es: line.es, start: line.start, end: line.end });
  }
  if (!lines.some(line => line.en.trim() || line.es.trim())) return null;
  return { track, sourceLanguage, coverage, lines };
}

const pathFor = (key, coverage) => `library/v1/${key}/${coverage}.json`;

function readSong(key, coverage) {
  return get(pathFor(key, coverage), { access: 'private', useCache: false });
}

export default {
  async fetch(request) {
    const verifier = process.env.FARAWAY_LIBRARY_KEY_SHA256;
    if (!/^[a-f0-9]{64}$/.test(verifier ?? '')) return json(503, { error: 'La biblioteca aún no está configurada.' });
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json(403, { error: 'Origen no autorizado.' });
    const session = createHmac('sha256', verifier).update('faraway-library-session-v1').digest('hex');
    const sessionCookie = request.headers.get('cookie')?.match(/(?:^|;\s*)__Secure-faraway-library=([a-f0-9]{64})(?:;|$)/)?.[1] ?? '';
    const key = url.searchParams.get('song');

    if (request.method === 'POST') {
      try {
        const { code } = await readJson(request, 1024);
        if (typeof code !== 'string' || !/^[a-f0-9]{64}$/i.test(code)) return json(401, { error: 'Código incorrecto.' });
        const digest = createHash('sha256').update(code.toLowerCase()).digest('hex');
        if (!equal(digest, verifier)) return json(401, { error: 'Código incorrecto.' });
        return json(200, { connected: true }, { 'Set-Cookie': cookie(session, 60 * 60 * 24 * 90) });
      } catch {
        return json(400, { error: 'No se pudo leer el código.' });
      }
    }
    if (request.method === 'DELETE' && !key) return json(200, { connected: false }, { 'Set-Cookie': cookie('', 0) });
    if (!equal(sessionCookie, session)) return json(401, { error: 'Conecta la biblioteca en este dispositivo.' });

    if (request.method === 'GET' && !key) return json(200, { connected: true });
    if (!keyPattern.test(key ?? '')) return json(400, { error: 'Identificador de canción no válido.' });
    if (request.method === 'GET') {
      try {
        const preferred = await readSong(key, key.startsWith('file-') ? 'file' : 'full');
        const result = preferred ?? (key.startsWith('yt-') ? await readSong(key, 'partial') : null);
        if (!result || result.statusCode !== 200) return json(404, { error: 'Todavía no hay una letra guardada.' });
        return new Response(result.stream, {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
        });
      } catch {
        return json(503, { error: 'No se pudo leer la letra en la biblioteca.' });
      }
    }
    if (request.method === 'PUT') {
      let song;
      try { song = cleanSong(await readJson(request), key); }
      catch { return json(400, { error: 'No se pudo leer la letra.' }); }
      if (!song) return json(400, { error: 'La letra o sus marcas no son válidas.' });
      try {
        await put(pathFor(key, song.coverage), JSON.stringify(song), {
          access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true
        });
        return json(200, { saved: true });
      } catch {
        return json(503, { error: 'No se pudo guardar la letra en la biblioteca.' });
      }
    }
    if (request.method === 'DELETE') {
      try {
        const paths = key.startsWith('file-') ? [pathFor(key, 'file')] : [pathFor(key, 'full'), pathFor(key, 'partial')];
        await del(paths);
        return json(200, { removed: true });
      } catch {
        return json(503, { error: 'No se pudo quitar la letra de la biblioteca.' });
      }
    }
    return json(405, { error: 'Método no permitido.' }, { Allow: 'GET, POST, PUT, DELETE' });
  }
};
