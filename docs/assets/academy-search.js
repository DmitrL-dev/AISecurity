// Finds lessons by the beginnings of words. A lesson needs every word of the query, or at least one
// of them in its title.
const plain = (text) => text.toLowerCase().replaceAll('ё', 'е');
const words = (text) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];
// «Скрытого» and «скрытый», «инъекции» and «инъекция» share a beginning once the ending is gone.
const ending = /(?:ого|его|ому|ему|ыми|ими|ами|ями|ах|ях|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ом|ем|ам|ям|ию|ии|ия|ью|[аяоеыиуюь])$/;
const stem = (word) => (/^[а-я]{5,}$/.test(word) ? word.replace(ending, (cut) => (word.length - cut.length < 4 ? cut : '')) : word);
const small = new Set('a an and for in is of on or the to в во для и из к на не о от по с со у'.split(' '));
const cached = new WeakMap();

const prepare = (lesson) => {
  if (!cached.has(lesson)) {
    const heads = lesson.heads.split('¦').filter(Boolean);
    cached.set(lesson, { heads, title: words(`${lesson.title}`), place: words(lesson.place), headWords: heads.map(words), text: words(lesson.text) });
  }
  return cached.get(lesson);
};
const has = (list, start) => list.some((word) => word.startsWith(start));

/** Text cut into [piece, isHit], so the page can mark hits without building HTML from strings. */
export const pieces = (text, starts) => text.split(/([\p{L}\p{N}]+)/u).filter(Boolean)
  .map((piece) => [piece, starts.some((start) => plain(piece).startsWith(start))]);

export function search(lessons, query, limit = 30) {
  const asked = words(query);
  const telling = asked.filter((word) => !small.has(word));
  const starts = [...new Set((telling.length ? telling : asked).map(stem))];
  if (!starts.length) return [];
  const hits = [];
  for (const lesson of lessons) {
    const ready = prepare(lesson);
    let score = 0;
    const matched = starts.filter((start) => {
      const heading = ready.headWords.filter((list) => has(list, start)).length;
      const points = (has(ready.title, start) ? 20 : 0) + (has(ready.place, start) ? 4 : 0) + Math.min(heading, 3) * 4
        + Math.min(ready.text.filter((word) => word.startsWith(start)).length, 5);
      score += points;
      return points > 0;
    });
    const complete = matched.length === starts.length;
    if (!complete && !starts.some((start) => has(ready.title, start))) continue;
    const best = ready.heads.filter((_, i) => starts.some((start) => has(ready.headWords[i], start)));
    hits.push({ url: lesson.url, place: lesson.place, score: score + (complete ? 10 : 0), title: pieces(lesson.title, starts), snippet: pieces(best.slice(0, 3).join(' · '), starts) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
