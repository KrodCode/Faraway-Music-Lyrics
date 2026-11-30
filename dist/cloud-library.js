async function api(method, { key, body } = {}) {
  const url = key ? `/api/library?song=${encodeURIComponent(key)}` : '/api/library';
  const response = await fetch(url, {
    method, cache: 'no-store', signal: AbortSignal.timeout(12000),
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  });
  if (method === 'GET' && (response.status === 401 || response.status === 404)) return null;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'No se pudo acceder a la biblioteca.');
  return result;
}

export const libraryStatus = () => api('GET');
export const connectLibrary = code => api('POST', { body: { code } });
export const disconnectLibrary = () => api('DELETE');
export const getCloudSong = key => api('GET', { key });
export const saveCloudSong = (key, song) => api('PUT', { key, body: song });

export async function fileSongKey(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `file-${hash}`;
}
