export const maxLyricLines = 500;
export const maxLineLength = 1000;

export function parseTimedLyrics(text, language) {
  const rows = [];
  const other = language === 'en' ? 'es' : 'en';
  for (const line of text.split(/\r?\n/)) {
    if (line.length > 2 * maxLineLength + 100) throw new Error('El LRC contiene una línea demasiado larga.');
    const tags = [...line.matchAll(/\[(\d{1,3}):([0-5]?\d(?:\.\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const [original, translated = ''] = line.slice(tags.at(-1).index + tags.at(-1)[0].length).split('|');
    if (original.trim().length > maxLineLength || translated.trim().length > maxLineLength) {
      throw new Error('El LRC contiene una línea demasiado larga.');
    }
    for (const [, minutes, seconds] of tags) {
      if (rows.length >= maxLyricLines) throw new Error(`El LRC admite hasta ${maxLyricLines} marcas.`);
      rows.push({ start: Number(minutes) * 60 + Number(seconds), [language]: original.trim(), [other]: translated.trim() });
    }
  }
  rows.sort((left, right) => left.start - right.start);
  return rows.map((line, index) => ({ ...line, end: rows[index + 1]?.start ?? line.start + 5 }));
}
