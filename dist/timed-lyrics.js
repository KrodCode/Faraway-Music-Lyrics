export function parseTimedLyrics(text, language) {
  const rows = [];
  const other = language === 'en' ? 'es' : 'en';
  for (const line of text.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):([0-5]?\d(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const [original, translated = ''] = line.slice(tags.at(-1).index + tags.at(-1)[0].length).split('|');
    for (const [, minutes, seconds] of tags) {
      rows.push({ start: Number(minutes) * 60 + Number(seconds), [language]: original.trim(), [other]: translated.trim() });
    }
  }
  rows.sort((left, right) => left.start - right.start);
  return rows.map((line, index) => ({ ...line, end: rows[index + 1]?.start ?? line.start + 5 }));
}
