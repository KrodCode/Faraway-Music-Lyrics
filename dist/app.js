import { maxLineLength, maxLyricLines, parseTimedLyrics } from './timed-lyrics.js';
import { getSavedSong, saveSong } from './karaoke-library.js';
import { libraryStatus, connectLibrary, disconnectLibrary, getCloudSong, saveCloudSong, fileSongKey } from './cloud-library.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const player = $('#sessionAudio');
const karaokeStage = $('#lyricsStage');
const displayedLines = {
  current: karaokeStage.querySelector('.current'),
  translation: karaokeStage.querySelector('.translation'),
  message: karaokeStage.querySelector('.lyric-message')
};
const analyze = $('#analyzeBtn');
const translateButton = $('#translateBtn');
const captureVideo = $('#captureVideo');
const captureFragment = $('#captureFragment');
const useFarAway = $('#useFarAway');
const saveKaraokeButton = $('#saveKaraoke');
const retryTranscription = $('#retryTranscription');
const farAwayId = 'ktOBRgCkvpo';
const farAwayCover = $('#farAwayCover');
const playerCover = $('#playerCover');
const maxAudioBytes = 32 * 1024 * 1024;
const maxAudioSeconds = 8 * 60;
const maxLrcBytes = 128 * 1024;
let capture;
let busy = false;
let sourceLanguage = 'en';
let youtubePlayer;
let youtubeApi;
let youtubeReady = false;
let youtubeSession = false;
let sessionVideoId;
let sessionAudioBlob;
let sessionTitle;
let pendingTranscription;
let libraryConnected = false;
let cloudTrack;

const state = {
  mode: 'link', lang: 'dual', lines: [], index: 0, playing: false, timer: null, elapsed: 0, secondsPerLine: 3.4,
  demo: [
    { en: 'I follow the light beyond the city', es: 'Sigo la luz más allá de la ciudad' },
    { en: 'A quiet road is calling out my name', es: 'Un camino tranquilo pronuncia mi nombre' },
    { en: 'Every mile becomes a new beginning', es: 'Cada milla se vuelve un nuevo comienzo' },
    { en: 'I breathe in deep and find my way again', es: 'Respiro profundo y vuelvo a encontrar mi rumbo' }
  ]
};

function buildWaveform(){
  const wave = $('#waveform');
  for(let i=0;i<72;i++){
    const bar=document.createElement('i');
    const height=8+Math.abs(Math.sin(i*.54)*46)+Math.random()*12;
    bar.style.height=`${height}px`; wave.appendChild(bar);
  }
}

function toast(message){ const t=$('#toast'); t.textContent=message; t.classList.add('show'); setTimeout(()=>t.classList.remove('show'),2400); }

$$('.tab').forEach(tab=>tab.addEventListener('click',()=>{
  $$('.tab').forEach(x=>{x.classList.remove('active');x.setAttribute('aria-selected','false')});
  tab.classList.add('active'); tab.setAttribute('aria-selected','true'); state.mode=tab.dataset.tab;
  $$('.tab-pane').forEach(x=>x.classList.remove('active')); $(`#pane-${state.mode}`).classList.add('active');
  updateControls();
}));

$('#lyricsInput').addEventListener('input', e=>{
  const count=e.target.value.split(/\n/).filter(x=>x.trim()).length;
  $('#lineCount').textContent=`${count} ${count===1?'línea':'líneas'}`;
});
$('#clearUrl').addEventListener('click',()=>{$('#youtubeUrl').value='';$('#youtubeUrl').focus()});
useFarAway.addEventListener('click', () => {
  if (busy || capture) return;
  $('#youtubeUrl').value = `https://www.youtube.com/watch?v=${farAwayId}`;
  $('#sourceLanguage').value = 'en';
  openYouTubeVideo(farAwayId);
});
$('#useTimedLyrics').addEventListener('click', async () => {
  if (busy || capture) return;
  const id = videoId($('#youtubeUrl').value);
  const file = $('#timedLyrics').files[0];
  if (!id || !file) { status('Pega un enlace de YouTube y elige un archivo LRC.'); return; }
  if (file.size > maxLrcBytes) { status('El archivo LRC debe pesar 128 KB o menos.'); return; }
  const language = $('#sourceLanguage').value;
  busy = true;
  updateControls();
  let rows;
  try {
    rows = parseTimedLyrics(await file.text(), language);
  } catch (error) {
    status(error.message || 'No se pudo leer el archivo LRC.');
    return;
  } finally {
    busy = false;
    updateControls();
  }
  if (!rows.some(line => line.en || line.es)) { status('El archivo LRC necesita letra y marcas como [00:27.00].'); return; }
  sourceLanguage = language;
  useYouTubeVideo(id, rows);
  cloudTrack = { key: `yt-${id}`, coverage: 'partial', offset: 0 };
  selectKaraokeLanguage('dual');
  renderResults({
    track: id === farAwayId ? videoTitle(id) : file.name.replace(/\.lrc$/i, ''),
    meta: 'Letra sincronizada importada desde un archivo LRC',
    showKaraoke: true
  });
  void syncLyrics();
});

function rowsFromText(text, language){
  return text.split(/\n/).map(x=>x.trim()).filter(Boolean).map(line=>language==='en'?{en:line,es:''}:{en:'',es:line});
}

function renderResults({track='Sesión sin título',meta='Fuente: letra pegada · Borrador local',notice=false, showKaraoke=false}={}){
  sessionTitle = track;
  $('#trackName').textContent=track; $('#trackMeta').textContent=meta; $('#playerTitle').textContent=track.toUpperCase();
  $('#translationStatus').textContent = '';
  $('#karaokeTranslationStatus').textContent = '';
  $('#backendNotice').classList.toggle('hidden',!notice);
  const grid=$('#lyricsGrid'); grid.innerHTML='';
  state.lines.forEach((line,i)=>{
    const row=document.createElement('div'); row.className='lyric-row';
    const label = Number.isFinite(line.start) ? formatTime(line.start) : youtubeSession ? 'Sin marca' : String(i+1).padStart(2,'0');
    row.innerHTML=`<span>${label}</span><p contenteditable="plaintext-only" data-i="${i}" data-key="en">${escapeHtml(line.en)}</p><p class="translated" contenteditable="plaintext-only" data-i="${i}" data-key="es">${escapeHtml(line.es)}</p>`;
    grid.appendChild(row);
  });
  grid.querySelectorAll('[contenteditable]').forEach(el=>el.addEventListener('input',()=>{
    if (el.textContent.length > maxLineLength) el.textContent = el.textContent.slice(0, maxLineLength);
    state.lines[+el.dataset.i][el.dataset.key]=el.textContent;
    if (hasMediaClock()) tick(); else renderStage();
  }));
  $('#result').classList.remove('hidden');
  updateControls();
  resetKaraoke();
  $(showKaraoke ? '#karaokePlayer' : '#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function escapeHtml(value){const d=document.createElement('div');d.textContent=value;return d.innerHTML}

function videoId(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const id = url.hostname === 'youtu.be' ? url.pathname.split('/')[1]
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)
        ? url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1]
        : null;
    return /^[\w-]{11}$/.test(id ?? '') ? id : null;
  } catch { return null; }
}

function useYouTubeVideo(id, lines = []) {
  setSessionAudio(null);
  state.lines = lines;
  youtubeSession = true;
  sessionVideoId = id;
  $('#videoKaraoke').classList.remove('hidden');
  $('#captureStatus').textContent = '';
  $('#result').classList.add('hidden');
  $('#playerTitle').textContent = videoTitle(id);
  setTrackCover(playerCover, id);
  $('#playerMode').textContent = 'VIDEO DE YOUTUBE';
  state.index = 0;
  state.elapsed = 0;
  updateControls();
  renderStage();
  void loadYouTube();
}

function videoTitle(id) {
  return id === farAwayId ? 'ASHWIN — FAR AWAY' : 'Video de YouTube';
}

function setTrackCover(image, id) {
  image.hidden = true;
  if (id) image.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  else image.removeAttribute('src');
}

for (const cover of [farAwayCover, playerCover]) {
  cover.addEventListener('load', () => { cover.hidden = cover.naturalWidth < 150; });
  cover.addEventListener('error', () => { cover.hidden = true; });
}
setTrackCover(farAwayCover, farAwayId);

async function openYouTubeVideo(id) {
  if (busy || capture) return;
  if (id === sessionVideoId && state.lines.length) {
    $('#karaokePlayer').scrollIntoView({ behavior: 'smooth' });
    return;
  }
  busy = true;
  updateControls();
  let saved;
  let remoteSong;
  try {
    saved = await getSavedSong(id);
  } catch {
    // Playback still works when the browser disallows local storage.
  }
  try {
    await libraryReady;
    if (libraryConnected && !saved?.audio) remoteSong = await getCloudSong(`yt-${id}`);
  } catch {
    status('No se pudo consultar la biblioteca. Puedes continuar con la copia local.');
  } finally {
    busy = false;
    updateControls();
  }
  if (remoteSong) {
    useYouTubeVideo(id, remoteSong.lines);
    cloudTrack = { key: `yt-${id}`, coverage: remoteSong.coverage, offset: 0 };
    sourceLanguage = remoteSong.sourceLanguage;
    selectKaraokeLanguage('dual');
    renderResults({
      track: remoteSong.track,
      meta: remoteSong.coverage === 'full' ? 'Canción recuperada de la biblioteca' : 'Fragmento recuperado de la biblioteca',
      showKaraoke: true
    });
    return;
  }
  if (saved) {
    sourceLanguage = saved.sourceLanguage;
    selectKaraokeLanguage('dual');
    if (saved.audio) {
      setSessionAudio(saved.audio, saved.duration);
      sessionVideoId = id;
      setTrackCover(playerCover, id);
      state.lines = saved.lines;
    } else {
      useYouTubeVideo(id, saved.lines);
    }
    cloudTrack = saved.cloudTrack ?? (saved.audio ? undefined : { key: `yt-${id}`, coverage: 'partial', offset: 0 });
    renderResults({ track: saved.track, meta: 'Karaoke guardado en este dispositivo', showKaraoke: true });
    return;
  }
  if (id !== sessionVideoId || !youtubeReady) useYouTubeVideo(id);
  $('#karaoke').scrollIntoView({ behavior: 'smooth' });
}

function updateControls() {
  analyze.disabled = busy;
  translateButton.disabled = busy || Boolean(capture);
  useFarAway.disabled = busy || Boolean(capture);
  const canSave = Boolean((sessionVideoId || (cloudTrack && libraryConnected)) && state.lines.length);
  $('#karaokeSave').classList.toggle('hidden', !canSave);
  saveKaraokeButton.disabled = busy || Boolean(capture) || !canSave;
  saveKaraokeButton.textContent = libraryConnected && cloudTrack ? 'Guardar cambios en la biblioteca' : 'Guardar karaoke en este dispositivo';
  retryTranscription.disabled = busy || Boolean(capture);
  captureVideo.disabled = busy || (!capture && !youtubeReady);
  captureVideo.textContent = capture ? 'Terminar y transcribir' : 'Transcribir canción completa';
  captureFragment.disabled = busy || Boolean(capture) || !youtubeReady;
  captureFragment.classList.toggle('hidden', Boolean(capture));
  $('#useTimedLyrics').disabled = busy || Boolean(capture);
  $('.settings-row').inert = busy || Boolean(capture);
  $('.mode-tabs').inert = busy || Boolean(capture);
  $('#audioFile').disabled = busy || Boolean(capture);
  analyze.querySelector('span').textContent = capture ? 'Terminar y transcribir'
    : busy ? 'Procesando…' : state.mode === 'lyrics' ? 'Preparar letra'
      : $('#audioFile').files.length ? 'Transcribir archivo' : 'Usar video de YouTube';
}

function status(message) {
  $('#audioStatus').textContent = message;
  $('#captureStatus').textContent = message;
  $('#signalState').textContent = capture ? 'CAPTURANDO' : busy ? 'PROCESANDO' : 'LISTO';
  $('#orb').classList.toggle('active', Boolean(capture) || busy);
}

function setSessionAudio(blob, duration = 0, keepYouTubeSession = false) {
  pause();
  sessionAudioBlob = blob;
  $('#saveKaraokeStatus').textContent = '';
  if (!keepYouTubeSession) {
    cloudTrack = undefined;
    sessionVideoId = undefined;
    youtubeSession = false;
    youtubeReady = false;
    youtubePlayer?.destroy();
    youtubePlayer = undefined;
    $('#videoMount').replaceChildren();
    $('#videoKaraoke').classList.add('hidden');
    $('#karaokeAudioFile').value = '';
    setTrackCover(playerCover);
  }
  if (player.src) URL.revokeObjectURL(player.src);
  player.removeAttribute('src');
  if (blob) player.src = URL.createObjectURL(blob);
  $('#audioKaraoke').classList.toggle('hidden', !blob);
  if (blob) $('#videoKaraoke').classList.add('hidden');
  $('#playerMode').textContent = blob ? 'AUDIO PARA KARAOKE' : 'KARAOKE';
  state.audioDuration = duration;
  player.load();
  player.playbackRate = Number($('#speedSelect').value);
}

saveKaraokeButton.addEventListener('click', async () => {
  if (busy || capture || (!sessionVideoId && !cloudTrack) || !state.lines.length) return;
  const id = sessionVideoId;
  const message = $('#saveKaraokeStatus');
  saveKaraokeButton.disabled = true;
  message.textContent = 'Guardando en este dispositivo…';
  try {
    if (id) await saveSong({
      videoId: id, track: sessionTitle, sourceLanguage,
      lines: state.lines, audio: sessionAudioBlob, duration: state.audioDuration, cloudTrack
    });
    if (libraryConnected && cloudTrack) await syncLyrics();
    else if (sessionVideoId === id) message.textContent = 'Guardado. La próxima vez se abrirá con «Usar».';
  } catch {
    if (sessionVideoId === id) message.textContent = 'No se pudo guardar. Comprueba el almacenamiento del navegador.';
  } finally {
    updateControls();
  }
});

function setLibraryConnected(connected) {
  libraryConnected = connected;
  $('#libraryForm').classList.toggle('hidden', connected);
  $('#disconnectLibrary').classList.toggle('hidden', !connected);
  $('#libraryStatus').textContent = connected ? 'Biblioteca conectada en este dispositivo.' : '';
  updateControls();
}

const libraryReady = libraryStatus().then(result => {
  if (result?.connected) setLibraryConnected(true);
}).catch(() => {});

$('#libraryForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || capture) return;
  const field = $('#libraryCode');
  const submit = event.currentTarget.querySelector('button');
  submit.disabled = true;
  try {
    await connectLibrary(field.value.trim());
    field.value = '';
    setLibraryConnected(true);
    await syncLyrics();
  } catch (error) {
    $('#libraryStatus').textContent = error.message || 'No se pudo conectar la biblioteca.';
  } finally {
    submit.disabled = false;
  }
});

$('#disconnectLibrary').addEventListener('click', async () => {
  try {
    await disconnectLibrary();
    setLibraryConnected(false);
  } catch (error) {
    $('#libraryStatus').textContent = error.message;
  }
});

async function syncLyrics() {
  if (!libraryConnected || !cloudTrack || !state.lines.length) return;
  const { key, coverage, offset } = cloudTrack;
  const current = cloudTrack;
  const lines = state.lines.filter(line => Number.isFinite(line.start) && Number.isFinite(line.end))
    .map(line => ({ en: line.en, es: line.es, start: line.start + offset, end: Math.max(line.start, line.end) + offset }))
    .sort((left, right) => left.start - right.start);
  if (!lines.length) return;
  const message = $('#saveKaraokeStatus');
  message.textContent = 'Sincronizando la letra…';
  try {
    await saveCloudSong(key, { track: sessionTitle, sourceLanguage, coverage, lines });
    if (cloudTrack === current) message.textContent = 'Letra guardada en la biblioteca de tus dispositivos.';
  } catch (error) {
    if (cloudTrack === current) message.textContent = `No se sincronizó la letra. ${error.message}`;
  }
}

function getYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  youtubeApi ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => fail(), 12000);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      youtubeApi = undefined;
      reject(new Error('YouTube tardó demasiado en cargar.'));
    }
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      resolve(window.YT);
    };
    script.onerror = fail;
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.append(script);
  });
  return youtubeApi;
}

async function loadYouTube() {
  const notice = $('#videoStatus');
  notice.textContent = 'Cargando el reproductor de YouTube…';
  try {
    const api = await getYouTubeApi();
    if (!youtubeSession || youtubePlayer || player.hasAttribute('src')) return;
    const mount = document.createElement('div');
    $('#videoMount').replaceChildren(mount);
    youtubePlayer = new api.Player(mount, {
      videoId: sessionVideoId,
      playerVars: { origin: location.origin, playsinline: 1 },
      events: {
        onReady({ target }) {
          if (target !== youtubePlayer || player.hasAttribute('src')) return;
          youtubeReady = true;
          notice.textContent = state.lines.length
            ? 'Pulsa reproducir para cantar con la música.'
            : 'Reproduce el video o selecciona cuánto quieres transcribir.';
          updateControls();
          tick();
        },
        onStateChange({ target, data }) {
          if (target !== youtubePlayer || !youtubeReady || player.hasAttribute('src')) return;
          if (data === 1) startTimer();
          else stopTimer();
          tick();
          if (data === 0 && capture?.state === 'recording') capture.stop();
        },
        onError({ target }) {
          if (target !== youtubePlayer || player.hasAttribute('src')) return;
          youtubeReady = false;
          stopTimer();
          updateControls();
          notice.textContent = 'YouTube no pudo reproducir el video aquí. Puedes usar un archivo de la misma versión para sincronizar el karaoke.';
        },
        onAutoplayBlocked({ target }) {
          if (target === youtubePlayer && capture) status('Pulsa reproducir en el video para comenzar la captura.');
        }
      }
    });
    youtubePlayer.getIframe().setAttribute('title', 'Video de YouTube para karaoke');
  } catch {
    if (youtubeSession && !player.hasAttribute('src')) {
      notice.textContent = 'No se pudo cargar YouTube. Puedes usar un archivo de la misma versión.';
    }
  }
}

$('#karaokeAudioFile').addEventListener('change', event => {
  const file = event.target.files[0];
  if (!youtubeSession || !file || busy || capture) return;
  if (file.size > maxAudioBytes) {
    $('#videoStatus').textContent = 'El archivo debe pesar 32 MB o menos.';
    return;
  }
  if (!state.lines.length) {
    void prepareAudioFile(file, sessionVideoId);
    return;
  }
  setSessionAudio(file, 0, true);
  youtubeReady = false;
  youtubePlayer?.destroy();
  youtubePlayer = undefined;
  $('#videoMount').replaceChildren();
  $('#videoStatus').textContent = 'Usando tu archivo para sincronizar la letra.';
});

async function decodeAudio(blob) {
  const context = new AudioContext();
  try {
    let audio;
    try {
      audio = await context.decodeAudioData(await blob.arrayBuffer());
    } catch {
      throw new Error('No se pudo leer el audio. Prueba con un archivo MP3, WAV, WebM o MP4 compatible.');
    }
    if (audio.duration > maxAudioSeconds) throw new Error('Puedes transcribir hasta 8 minutos de audio a la vez.');
    const offline = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
    const source = offline.createBufferSource();
    source.buffer = audio;
    source.connect(offline.destination);
    source.start();
    return (await offline.startRendering()).getChannelData(0);
  } finally {
    await context.close();
  }
}

function runWorker(payload, onStatus = () => {}, transfer = []) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./transcribe.js', import.meta.url), { type: 'module' });
    const end = () => { clearTimeout(timeout); worker.terminate(); };
    const timeout = setTimeout(() => {
      end();
      reject(new Error('El modelo tardó demasiado. Prueba con un fragmento más corto.'));
    }, 10 * 60 * 1000);
    worker.onmessage = ({ data }) => {
      if (data.status) { onStatus(data.status); return; }
      end();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onmessageerror = worker.onerror = event => {
      end();
      reject(new Error(event.message || 'El motor de voz no pudo iniciarse.'));
    };
    try { worker.postMessage(payload, transfer); }
    catch (error) { end(); reject(error); }
  });
}

function playbackWav(samples) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const writeTag = (offset, value) => bytes.set(new TextEncoder().encode(value), offset);
  writeTag(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

async function prepareAudioFile(file, video) {
  if (busy || capture) return;
  if (!file.size || file.size > maxAudioBytes) {
    status('El audio debe pesar entre 1 byte y 32 MB.');
    return;
  }
  const language = $('#sourceLanguage').value;
  let reference;
  let saved;
  busy = true;
  updateControls();
  status('Buscando el audio en la biblioteca…');
  try {
    reference = { key: await fileSongKey(file), coverage: 'file', offset: 0 };
    await libraryReady;
    if (libraryConnected) saved = await getCloudSong(reference.key);
  } catch {
    // The file can still be transcribed without a network connection to the library.
  } finally {
    busy = false;
    updateControls();
  }
  if (saved) {
    setSessionAudio(file);
    cloudTrack = reference;
    sessionVideoId = video;
    setTrackCover(playerCover, video);
    state.lines = saved.lines;
    sourceLanguage = saved.sourceLanguage;
    selectKaraokeLanguage('dual');
    renderResults({ track: saved.track, meta: 'Letra recuperada de la biblioteca', showKaraoke: true });
    return;
  }
  void transcribe(file, file.name, video, undefined, language, reference);
}

async function transcribe(blob, track, coverVideoId, captureDescription, language = $('#sourceLanguage').value, reference) {
  if (!blob.size || blob.size > maxAudioBytes) {
    status('El audio debe pesar entre 1 byte y 32 MB.');
    updateControls();
    return;
  }
  busy = true;
  $('#transcriptionRecovery').classList.add('hidden');
  pendingTranscription = { blob, track, coverVideoId, captureDescription, language, reference };
  updateControls();
  status('Preparando audio…');
  try {
    const samples = await decodeAudio(blob);
    const duration = samples.length / 16000;
    if (!samples.some(sample => Math.abs(sample) > 0.001)) throw new Error('La grabación quedó en silencio. Comprueba que compartiste el audio de la pestaña.');
    const playback = playbackWav(samples);
    status('Cargando el modelo de voz… La primera descarga puede tardar.');
    const result = await runWorker({ samples, language }, status, [samples.buffer]);
    const chunks = result.chunks?.length ? result.chunks : [{ text: result.text, timestamp: [0, duration] }];
    const key = language === 'es' ? 'es' : 'en';
    const rows = chunks.filter(({ text }) => text?.trim()).slice(0, maxLyricLines).map(({ text, timestamp }) => ({
      en: '', es: '', [key]: text.trim().slice(0, maxLineLength), start: timestamp?.[0] ?? 0, end: timestamp?.[1] ?? duration
    }));
    if (!rows.length) throw new Error('El modelo no encontró palabras claras en este audio.');
    pendingTranscription = undefined;
    setSessionAudio(playback, duration);
    cloudTrack = reference;
    sessionVideoId = coverVideoId;
    setTrackCover(playerCover, coverVideoId);
    sourceLanguage = key;
    state.lines = rows;
    selectKaraokeLanguage('dual');
    renderResults({
      track, meta: `${captureDescription ?? 'Transcripción del audio'} · Tiempos de la grabación · Traducción editable`,
      notice: true, showKaraoke: true
    });
    status('Transcripción lista. Reproduce la grabación en el karaoke.');
    await translateMissingLines();
    await syncLyrics();
  } catch (error) {
    status(error.message);
    $('#transcriptionError').textContent = error.message;
    $('#transcriptionRecovery').classList.remove('hidden');
  } finally {
    busy = false;
    updateControls();
    $('#orb').classList.remove('active');
    $('#signalState').textContent = 'LISTO';
  }
}

retryTranscription.addEventListener('click', () => {
  if (busy || capture || !pendingTranscription) return;
  const { blob, track, coverVideoId, captureDescription, language, reference } = pendingTranscription;
  void transcribe(blob, track, coverVideoId, captureDescription, language, reference);
});

async function startCapture(mode) {
  if (busy || capture || !youtubeReady) return;
  const id = sessionVideoId;
  const language = $('#sourceLanguage').value;
  const fullTrack = mode === 'full';
  if (fullTrack && youtubePlayer.getDuration() > maxAudioSeconds) {
    status('La canción supera los 8 minutos de esta app. Usa «Transcribir fragmento» para procesarla por partes.');
    return;
  }
  if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
    status('Abre esta página en Chrome o Edge de escritorio o elige un archivo de audio.');
    return;
  }
  let stream;
  busy = true;
  updateControls();
  try {
    pause();
    const offset = fullTrack || youtubePlayer.getPlayerState() === 0 ? 0 : youtubePlayer.getCurrentTime() || 0;
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'browser' },
      audio: { suppressLocalAudioPlayback: false },
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude',
      systemAudio: 'exclude'
    });
    const surface = stream.getVideoTracks()[0]?.getSettings().displaySurface;
    const tracks = stream.getAudioTracks();
    if ((surface && surface !== 'browser') || !tracks.length) {
      throw new Error('Selecciona esta pestaña y activa «Compartir audio de la pestaña».');
    }
    const recorder = new MediaRecorder(new MediaStream(tracks), { audioBitsPerSecond: 128000 });
    const chunks = [];
    let bytes = 0;
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return;
      bytes += data.size;
      if (bytes <= maxAudioBytes) chunks.push(data);
      else if (recorder.state !== 'inactive') recorder.stop();
    };
    recorder.onstop = () => {
      clearTimeout(captureTimeout);
      stream.getTracks().forEach(track => track.stop());
      capture = undefined;
      const complete = fullTrack && youtubePlayer?.getPlayerState() === 0;
      pause();
      if (bytes > maxAudioBytes) {
        status('La grabación superó 32 MB. Captura un fragmento más corto.');
        updateControls();
        return;
      }
      const description = complete ? 'Video completo transcrito' : 'Fragmento transcrito';
      const reference = { key: `yt-${id}`, coverage: complete ? 'full' : 'partial', offset };
      void transcribe(new Blob(chunks, { type: recorder.mimeType }), videoTitle(id), id, description, language, reference);
    };
    stream.getTracks().forEach(track => track.addEventListener('ended', () => {
      if (recorder.state !== 'inactive') recorder.stop();
    }));
    recorder.start(1000);
    const captureTimeout = setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, (maxAudioSeconds - 1) * 1000);
    capture = recorder;
    youtubePlayer.setPlaybackRate(1);
    if (fullTrack) youtubePlayer.seekTo(0, true);
    status(fullTrack
      ? 'Grabando desde el inicio. La captura se cierra al terminar el video o al llegar a 8 minutos.'
      : 'Grabando desde este punto. Pulsa «Terminar y transcribir» donde quieras cortar.');
    youtubePlayer.playVideo();
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    status(error.name === 'NotAllowedError' ? 'No se inició la captura. Puedes volver a compartir la pestaña o elegir un archivo.' : error.message);
  } finally {
    busy = false;
    updateControls();
  }
}

captureVideo.addEventListener('click', () => {
  if (capture?.state === 'recording') capture.stop();
  else if (!capture) void startCapture('full');
});
captureFragment.addEventListener('click', () => { void startCapture('fragment'); });
$('#audioFile').addEventListener('change', updateControls);
analyze.addEventListener('click', () => {
  if (busy) return;
  if (capture) {
    analyze.disabled = true;
    if (capture.state !== 'inactive') capture.stop();
    return;
  }
  if (state.mode === 'lyrics') {
    const text = $('#lyricsInput').value.trim();
    if (!text) { toast('Pega una letra para continuar'); return; }
    const language = $('#sourceLanguage').value === 'es' ? 'es' : 'en';
    const lines = rowsFromText(text, language);
    if (lines.length > maxLyricLines || lines.some(line => (line.en || line.es).length > maxLineLength)) {
      toast(`Usa hasta ${maxLyricLines} líneas de ${maxLineLength} caracteres cada una.`);
      return;
    }
    setSessionAudio(null);
    sourceLanguage = language;
    state.lines = lines;
    renderResults();
    return;
  }
  const file = $('#audioFile').files[0];
  if (file) { void prepareAudioFile(file); return; }
  const id = videoId($('#youtubeUrl').value);
  if (!id) { status('Introduce un enlace válido de YouTube.'); return; }
  openYouTubeVideo(id);
});

translateButton.addEventListener('click', async () => {
  if (busy || capture) return;
  busy = true;
  updateControls();
  try {
    await translateMissingLines();
    await syncLyrics();
  }
  finally {
    busy = false;
    updateControls();
  }
});

async function translateMissingLines() {
  const target = sourceLanguage === 'en' ? 'es' : 'en';
  const rows = state.lines.filter(line => line[sourceLanguage].trim() && !line[target].trim());
  const message = $('#translationStatus');
  if (!rows.length) { message.textContent = 'La letra ya tiene traducción.'; return; }
  message.textContent = 'Cargando el modelo y traduciendo…';
  const karaokeMessage = $('#karaokeTranslationStatus');
  karaokeMessage.textContent = 'Preparando la traducción para el karaoke…';
  try {
    const result = await runWorker({ translation: {
      direction: `${sourceLanguage}-${target}`,
      lines: rows.map(line => line[sourceLanguage])
    } });
    rows.forEach((line, index) => { if (!line[target].trim()) line[target] = result[index] ?? ''; });
    const grid = $('#lyricsGrid');
    for (const cell of grid.querySelectorAll(`[data-key="${target}"]`)) {
      const value = state.lines[+cell.dataset.i][target];
      if (cell.textContent !== value) cell.textContent = value;
    }
    if (hasMediaClock()) tick(); else renderStage();
    message.textContent = 'Traducción lista para revisar.';
    karaokeMessage.textContent = '';
  } catch (error) {
    message.textContent = `No se pudo traducir. ${error.message}`;
    karaokeMessage.textContent = 'La traducción quedó pendiente. Puedes reintentarla en «Revisar letra».';
  }
}

function loadDemo(){
  if (busy || capture) return;
  setSessionAudio(null);
  sourceLanguage = 'en';
  state.lines=state.demo.map(x=>({...x}));
  $('#lyricsInput').value=state.lines.map(x=>x.en).join('\n'); $('#lineCount').textContent='4 líneas';
  renderResults({track:'Demo de karaoke',meta:'Muestra original para probar el karaoke',notice:false}); toast('Demo bilingüe cargada');
}
$('#loadDemo').addEventListener('click',loadDemo);
$('#editBtn').addEventListener('click',()=>{$('#studio').scrollIntoView({behavior:'smooth'});$('.tab[data-tab="lyrics"]').click()});
$('#startKaraoke').addEventListener('click',()=>{$('#karaoke').scrollIntoView({behavior:'smooth'});setTimeout(()=>$('#playBtn').focus(),500)});

function showLyrics({ current = '', translation = '', message = '', language = 'en' }) {
  const text = { current, translation, message };
  for (const key of Object.keys(text)) {
    const line = displayedLines[key];
    if (line.textContent !== text[key]) line.textContent = text[key];
    const hide = !text[key];
    if (line.hidden !== hide) line.hidden = hide;
  }
  if (displayedLines.current.lang !== language) displayedLines.current.lang = language;
  displayedLines.current.classList.toggle('long-line', current.length > 100);
}

function renderStage(){
  const language = state.lang === 'es' ? 'es' : 'en';
  const i = Math.max(0, Math.min(state.index, state.lines.length - 1));
  const line = state.lines[i];
  if (!line) {
    showLyrics({
      message: youtubeSession ? 'Transcribe la canción para ver la letra' : 'Todavía no hay letra cargada'
    });
  } else {
    const current = line[language];
    const translation = state.lang === 'dual' ? line.es : '';
    showLyrics({
      current, translation, language,
      message: current || translation ? '' : 'Línea pendiente de traducción'
    });
  }
  updateTimeline();
}
function updateTimeline() {
  const duration = youtubeReady ? youtubePlayer.getDuration() : state.audioDuration;
  const total = duration || (youtubeSession ? 0 : state.lines.length * state.secondsPerLine);
  const elapsed = total ? Math.min(state.elapsed, total) : state.elapsed;
  $('#currentTime').textContent=formatTime(elapsed); $('#totalTime').textContent=formatTime(total); $('#progressBar').style.width=`${total?elapsed/total*100:0}%`;
}
function hasMediaClock() { return youtubeReady || player.hasAttribute('src'); }
function formatTime(seconds){const s=Math.floor(seconds);return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`}
function tick(){
  if (hasMediaClock()) {
    state.elapsed = youtubeReady ? youtubePlayer.getCurrentTime() || 0 : player.currentTime;
    if (!state.lines.length) { updateTimeline(); return; }
    state.index = Math.max(-1, state.lines.findLastIndex(line => line.start <= state.elapsed));
    if (state.index < 0 || state.elapsed >= state.lines[state.index].end) {
      renderGap();
      return;
    }
    renderStage();
    return;
  }
  const speed=+$(`#speedSelect`).value; state.elapsed+=.2*speed;
  const nextIndex=Math.floor(state.elapsed/state.secondsPerLine);
  if(nextIndex>=state.lines.length){pause();state.index=Math.max(0,state.lines.length-1);renderStage();return}
  state.index=nextIndex; renderStage();
}
function renderGap() {
  const message = youtubeSession && state.elapsed >= state.lines.at(-1)?.end
    ? 'No hay más letra sincronizada.' : 'Sin letra en este tramo';
  showLyrics({ message });
  updateTimeline();
}
function startTimer() {
  if (state.playing) return;
  state.playing = true;
  $('#playBtn').textContent = 'Ⅱ';
  state.timer = setInterval(tick, 200);
}
function play(){
  if (youtubeReady) { youtubePlayer.playVideo(); return; }
  if (player.hasAttribute('src')) { player.play().catch(() => toast('No se pudo reproducir el audio')); return; }
  if (youtubeSession) { toast('Espera a que cargue YouTube o elige un archivo de audio'); return; }
  if(!state.lines.length){toast('Carga una letra o transcribe un audio primero');return}
  if (state.elapsed >= state.lines.length * state.secondsPerLine) resetKaraoke();
  startTimer();
}
function stopTimer(){state.playing=false;$('#playBtn').textContent='▶';clearInterval(state.timer)}
function pause(){if(youtubeReady)youtubePlayer.pauseVideo();player.pause();stopTimer()}
function resetKaraoke(){pause();if(youtubeReady)youtubePlayer.seekTo(0,true);if(player.hasAttribute('src'))player.currentTime=0;state.index=0;state.elapsed=0;renderStage()}
player.addEventListener('play', startTimer);
player.addEventListener('pause', stopTimer);
player.addEventListener('ended', stopTimer);
player.addEventListener('seeked', () => { if (player.hasAttribute('src')) tick(); });
player.addEventListener('loadedmetadata', () => {
  if (Number.isFinite(player.duration)) state.audioDuration = player.duration;
  if (player.hasAttribute('src')) tick();
});
$('#speedSelect').addEventListener('change', event => {
  const rate = Number(event.target.value);
  player.playbackRate = rate;
  if (youtubeReady) youtubePlayer.setPlaybackRate(rate);
});
$('#playBtn').addEventListener('click',()=>state.playing?pause():play());
$('#restartBtn').addEventListener('click',resetKaraoke);
$('#nextBtn').addEventListener('click', () => {
  const index = state.index + 1;
  const next = state.lines[index];
  if (!next || (youtubeSession && !Number.isFinite(next.start))) return;
  state.index = index;
  state.elapsed = next.start ?? index * state.secondsPerLine;
  if (youtubeReady) youtubePlayer.seekTo(state.elapsed, true);
  else if (player.hasAttribute('src')) player.currentTime = state.elapsed;
  renderStage();
});
function selectKaraokeLanguage(language) {
  state.lang = language;
  $$('.language-switch button').forEach(button => {
    const selected = button.dataset.lang === language;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}
$$('.language-switch button').forEach(button => button.addEventListener('click', () => {
  selectKaraokeLanguage(button.dataset.lang);
  if (hasMediaClock()) tick(); else renderStage();
}));
selectKaraokeLanguage(state.lang);

buildWaveform(); renderStage();
