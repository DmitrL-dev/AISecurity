// Lesson search and copy buttons. No dependencies; the index is a file of this site and nothing is sent.
import { search } from './academy-search.js';

const ru = document.documentElement.lang === 'ru';
const say = ru
  ? { loading: 'Загружаю уроки…', failed: 'Поиск не загрузился. Все уроки перечислены ниже.', none: 'Ничего не нашлось. Попробуйте другое слово.', copy: 'Копировать', copied: 'Скопировано', refused: 'Не вышло' }
  : { loading: 'Loading the lessons…', failed: 'Search did not load. All lessons are listed below.', none: 'Nothing found. Try another word.', copy: 'Copy', copied: 'Copied', refused: 'Failed' };
const lessons = new Intl.PluralRules(ru ? 'ru' : 'en');
const found = (n) => ru
  ? `${{ one: 'Нашёлся', few: 'Нашлось', many: 'Нашлось' }[lessons.select(n)]} ${n} ${{ one: 'урок', few: 'урока', many: 'уроков' }[lessons.select(n)]}`
  : `${n} ${n === 1 ? 'lesson' : 'lessons'} found`;

const input = document.querySelector('#q');
if (input) {
  const results = document.querySelector('#results');
  const count = document.querySelector('#count');
  const contents = document.querySelector('#contents');
  let index;
  const load = () => (index ??= fetch(input.dataset.index).then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).catch((error) => { index = undefined; throw error; }));

  const node = (tag, text, name) => {
    const made = document.createElement(tag);
    if (name) made.className = name;
    made.append(...[text].flat());
    return made;
  };
  const marked = (pieces) => pieces.map(([text, hit]) => (hit ? node('mark', text) : text));

  const show = async () => {
    const query = input.value.trim();
    history.replaceState(null, '', query ? `?q=${encodeURIComponent(query)}` : location.pathname);
    document.querySelector('#other-language').search = query ? `?q=${encodeURIComponent(query)}` : '';
    if (query.length < 2) {
      results.hidden = true; contents.hidden = false; count.textContent = '';
      return;
    }
    if (!index) count.textContent = say.loading;
    try {
      const hits = search(await load(), query);
      if (query !== input.value.trim()) return; // a newer query is already on its way
      results.replaceChildren(...hits.map((hit) => {
        const link = node('a', marked(hit.title));
        link.href = hit.url;
        const item = node('li', [link, node('p', hit.place, 'place')]);
        if (hit.snippet.length) item.append(node('p', marked(hit.snippet)));
        return item;
      }));
      results.hidden = !hits.length;
      contents.hidden = hits.length > 0;
      count.textContent = hits.length ? found(hits.length) : say.none;
    } catch {
      results.hidden = true; contents.hidden = false; count.textContent = say.failed;
    }
  };

  let timer;
  input.addEventListener('focus', () => load().catch(() => {}), { once: true });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(show, 150); });
  input.form.addEventListener('submit', (event) => { event.preventDefault(); clearTimeout(timer); show(); });
  const asked = new URLSearchParams(location.search).get('q');
  if (asked) { input.value = asked; show(); }
}

// Diagrams come without a language, so only real code gets a button.
for (const block of document.querySelectorAll('article div[class*="language-"]:not(.language-plaintext)')) {
  const code = block.querySelector('pre');
  if (!code || !navigator.clipboard) continue;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = say.copy;
  let timer;
  button.addEventListener('click', async () => {
    const text = code.textContent;
    try { await navigator.clipboard.writeText(text); button.textContent = say.copied; } catch { button.textContent = say.refused; }
    clearTimeout(timer);
    timer = setTimeout(() => { button.textContent = say.copy; }, 2000);
  });
  button.setAttribute('aria-live', 'polite');
  block.classList.add('code');
  block.append(button);
}

// Keep the current lesson in view in a long menu, without moving the page.
const menu = document.querySelector('.menu');
const here = menu?.querySelector('[aria-current]');
if (here && menu.scrollHeight > menu.clientHeight) menu.scrollTop = here.offsetTop - menu.clientHeight / 3;
