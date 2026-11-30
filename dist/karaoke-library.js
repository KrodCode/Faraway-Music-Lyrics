function withSongs(mode, operate) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('faraway-karaoke', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('songs', { keyPath: 'videoId' });
    opening.onerror = () => reject(opening.error);
    opening.onblocked = () => reject(new Error('El almacenamiento local está ocupado.'));
    opening.onsuccess = () => {
      const db = opening.result;
      db.onversionchange = () => db.close();
      try {
        const transaction = db.transaction('songs', mode);
        const request = operate(transaction.objectStore('songs'));
        transaction.oncomplete = () => { db.close(); resolve(request.result); };
        transaction.onabort = () => { db.close(); reject(transaction.error); };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}

export function getSavedSong(id) {
  return withSongs('readonly', songs => songs.get(id));
}

export function saveSong(song) {
  return withSongs('readwrite', songs => songs.put(song));
}
