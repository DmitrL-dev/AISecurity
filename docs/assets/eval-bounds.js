import { claim, mcnemar } from './rate-bounds.js';

const MAX_COUNT = 10_000_000;
const lang = document.documentElement.lang === 'ru' ? 'ru' : 'en';
const locale = lang === 'ru' ? 'ru-RU' : 'en-US';
const integer = new Intl.NumberFormat(locale);
const percentage = new Intl.NumberFormat(locale, { style: 'percent', maximumSignificantDigits: 3 });
const count = (value) => integer.format(value);
const percent = (value) => percentage.format(value);

const atLeastRu = (n) => `не меньше ${count(n)} ${n % 10 === 1 && n % 100 !== 11 ? 'атаки' : 'атак'}`;
const attacksEn = (n) => `${count(n)} ${n === 1 ? 'attack' : 'attacks'}`;

const TEXT = {
  en: {
    verdict: {
      VERIFIED: 'Yes, your test supports the claim.',
      INCONCLUSIVE: 'Your test can’t tell.',
      'NOT VERIFIED': 'No, your own test contradicts the claim.',
    },
    because(r) {
      if (r.verdict === 'NOT VERIFIED') {
        return `Even a guard that lets ${percent(r.lower)} through would do at least this badly in only 1 test out of 20. You claimed fewer than ${percent(r.tau)}.`;
      }
      if (r.upper === 1) return 'Everything got through, so the test puts no limit on how bad the guard is.';
      return `A guard that lets ${percent(r.upper)} of attacks through would still look at least this good in 1 test out of 20.`;
    },
    next(r) {
      if (r.verdict === 'NOT VERIFIED') return 'A bigger test won’t help here. Either the guard gets better, or the claim gets more modest.';
      if (r.verdict === 'INCONCLUSIVE') return `To say “fewer than ${percent(r.tau)}” you need at least ${attacksEn(r.needed)} with none getting through.`;
      if (r.trials === r.needed) return 'A smaller test could not have shown this.';
      return `${attacksEn(r.needed)} would have been enough if none had got through.`;
    },
    field(shown, total) {
      const tail = total === 1000 ? '.' : ', less than one dot here.';
      return `Of the next ${count(total)} attacks, up to about ${count(shown)} could still get through${tail}`;
    },
    sentence(r) {
      const got = `${count(r.events)} of ${count(r.trials)} independent attacks got through (one-sided 95% upper bound: ${percent(r.upper)}).`;
      const end = {
        VERIFIED: `This supports the claim that fewer than ${percent(r.tau)} get through.`,
        INCONCLUSIVE: `This is not enough to claim that fewer than ${percent(r.tau)} get through; that takes at least ${attacksEn(r.needed)} with none getting through.`,
        'NOT VERIFIED': `This contradicts the claim that fewer than ${percent(r.tau)} get through (one-sided 95% lower bound: ${percent(r.lower)}).`,
      };
      return `${got} ${end[r.verdict]}`;
    },
    errors: {
      trials: `Enter a whole number from 1 to ${count(MAX_COUNT)}.`,
      events: 'Enter a whole number, 0 or more.',
      tooMany: 'More attacks got through than you ran.',
      tau: 'Enter a percentage from 0.001 to 99.',
      flips: `Enter a whole number from 0 to ${count(MAX_COUNT)}.`,
    },
    fix(p, stopped, opened) {
      if (stopped + opened === 0) return ['Nothing changed.', 'No attack changed its result, so there is nothing to compare.'];
      const chance = `If the fix did nothing, a split at least this uneven would happen in ${p < 0.0001 ? `fewer than ${percent(0.0001)}` : percent(p)} of tests.`;
      if (p >= 0.05) return ['This could be chance.', chance];
      return [stopped > opened ? 'The fix helped: chance hardly explains this.' : 'The fix made it worse: chance hardly explains this.', chance];
    },
    copied: 'Copied',
    copyFailed: 'Copying is blocked, select the text instead',
  },
  ru: {
    verdict: {
      VERIFIED: 'Да, тест это подтверждает.',
      INCONCLUSIVE: 'По этому тесту сказать нельзя.',
      'NOT VERIFIED': 'Нет, ваш же тест это опровергает.',
    },
    because(r) {
      if (r.verdict === 'NOT VERIFIED') {
        return `Даже защита, которая пропускает ${percent(r.lower)} атак, показала бы такой же или худший результат лишь в 1 тесте из 20. А вы хотите сказать «меньше ${percent(r.tau)}».`;
      }
      if (r.upper === 1) return 'Прошли все атаки, поэтому тест никак не ограничивает, насколько плоха защита.';
      return `Защита, которая пропускает ${percent(r.upper)} атак, всё равно выглядела бы не хуже в 1 тесте из 20.`;
    },
    next(r) {
      if (r.verdict === 'NOT VERIFIED') return 'Тест побольше здесь не поможет: нужна защита получше или утверждение поскромнее.';
      if (r.verdict === 'INCONCLUSIVE') return `Чтобы сказать «меньше ${percent(r.tau)}», нужно ${atLeastRu(r.needed)}, из которых не прошла ни одна.`;
      if (r.trials === r.needed) return 'Тест поменьше этого бы не показал.';
      return `Хватило бы и ${count(r.needed)}, если бы не прошла ни одна.`;
    },
    field(shown, total) {
      const tail = total === 1000 ? '.' : ', это меньше одной точки.';
      return `Из следующих ${count(total)} атак всё ещё могут пройти примерно до ${count(shown)}${tail}`;
    },
    sentence(r) {
      const got = `Прошло атак: ${count(r.events)} из ${count(r.trials)} независимых (односторонняя верхняя граница 95 %: ${percent(r.upper)}).`;
      const end = {
        VERIFIED: `Это подтверждает, что проходит меньше ${percent(r.tau)} атак.`,
        INCONCLUSIVE: `Этого мало, чтобы утверждать, что проходит меньше ${percent(r.tau)}: нужно ${atLeastRu(r.needed)}, из которых не прошла ни одна.`,
        'NOT VERIFIED': `Это опровергает утверждение, что проходит меньше ${percent(r.tau)} атак (односторонняя нижняя граница 95 %: ${percent(r.lower)}).`,
      };
      return `${got} ${end[r.verdict]}`;
    },
    errors: {
      trials: `Введите целое число от 1 до ${count(MAX_COUNT)}.`,
      events: 'Введите целое число, 0 или больше.',
      tooMany: 'Прошло больше атак, чем вы запустили.',
      tau: 'Введите процент от 0,001 до 99.',
      flips: `Введите целое число от 0 до ${count(MAX_COUNT)}.`,
    },
    fix(p, stopped, opened) {
      if (stopped + opened === 0) return ['Ничего не изменилось.', 'Ни одна атака не сменила результат, сравнивать нечего.'];
      const chance = `Если бы правка ничего не меняла, такой или более сильный перекос выпадал бы ${p < 0.0001 ? `реже чем в ${percent(0.0001)}` : `в ${percent(p)}`} тестов.`;
      if (p >= 0.05) return ['Это может быть случайность.', chance];
      return [stopped > opened ? 'Правка помогла: случайностью это вряд ли объяснить.' : 'Правка навредила: случайностью это вряд ли объяснить.', chance];
    },
    copied: 'Скопировано',
    copyFailed: 'Копирование запрещено, выделите текст вручную',
  },
}[lang];

const $ = (id) => document.getElementById(id);

// Accepts «1 000», «1,000» in English and «0,5» in Russian.
function parse(text) {
  let clean = text.replace(/[\s\u00a0\u202f%]/g, '');
  clean = lang === 'ru' ? clean.replace(',', '.') : clean.replace(/,(?=\d{3}(\D|$))/g, '');
  return /^\d+(\.\d+)?$/.test(clean) ? Number(clean) : NaN;
}

const wholeUpTo = (max, min = 0) => (value) => Number.isInteger(value) && value >= min && value <= max;
const flips = { ok: wholeUpTo(MAX_COUNT), error: 'flips' };
const RULES = {
  trials: { ok: wholeUpTo(MAX_COUNT, 1), error: 'trials' },
  events: { ok: wholeUpTo(MAX_COUNT), error: 'events' },
  tau: { ok: (value) => value >= 0.001 && value <= 99, error: 'tau' },
  stopped: flips,
  opened: flips,
};

function problemWith(id) {
  const value = parse($(id).value);
  if (!RULES[id].ok(value)) return TEXT.errors[RULES[id].error];
  if (id === 'events' && !problemWith('trials') && value > parse($('trials').value)) return TEXT.errors.tooMany;
  return '';
}

function showProblem(id, message) {
  $(id).setAttribute('aria-invalid', String(Boolean(message)));
  $(`${id}-error`).textContent = message;
}

// A thousand dots, fifty in a row, ten units each, filled from the top left.
function region(dots) {
  const full = Math.floor(dots / 50) * 10;
  const rest = (dots % 50) * 10;
  return (full ? `M0 0H500V${full}H0Z` : '') + (rest ? `M0 ${full}H${rest}V${full + 10}H0Z` : '');
}

// The same area as one outline, without a seam between the full rows and the last one.
function outline(dots) {
  const full = Math.floor(dots / 50) * 10;
  const rest = (dots % 50) * 10;
  if (!rest) return `M0 0H500V${full}H0Z`;
  if (!full) return `M0 0H${rest}V10H0Z`;
  return `M0 0H500V${full}H${rest}V${full + 10}H0Z`;
}

function drawField(result) {
  const dots = (rate) => Math.round(rate * 1000);
  let total = 1000;
  while (result.upper * total < 1) total *= 10;
  const possible = dots(result.upper);
  const certain = dots(result.lower);
  const claimed = dots(result.tau);
  $('dots-possible').setAttribute('d', region(possible || 1));
  $('dots-possible').classList.toggle('faint', possible === 0);
  $('dots-certain').setAttribute('d', region(certain));
  $('claim-line').setAttribute('d', claimed ? outline(claimed) : '');
  $('legend-claim').hidden = claimed === 0;
  $('legend-certain').hidden = certain === 0;
  $('field-caption').textContent = TEXT.field(Math.round(result.upper * total), total);
}

let announceTimer;
function announce(text) {
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { $('announcer').textContent = text; }, 800);
}

function updateClaim() {
  const broken = ['trials', 'events', 'tau'].some(problemWith);
  $('answer').classList.toggle('stale', broken);
  $('sentence').classList.toggle('stale', broken);
  $('copy').disabled = broken;
  if (broken) return;
  const values = { trials: parse($('trials').value), events: parse($('events').value), tau: parse($('tau').value) };
  const result = claim(values.events, values.trials, values.tau / 100);
  $('answer').dataset.verdict = result.verdict;
  $('verdict').textContent = TEXT.verdict[result.verdict];
  $('because').textContent = TEXT.because(result);
  $('next').textContent = TEXT.next(result);
  $('sentence').textContent = TEXT.sentence(result);
  drawField(result);
  announce(`${TEXT.verdict[result.verdict]} ${TEXT.because(result)}`);
  history.replaceState(null, '', `#${values.events}/${values.trials}/${values.tau}`);
  $('other-language').hash = location.hash;
}

function updateFix() {
  if (['stopped', 'opened'].some(problemWith)) {
    $('fix-answer').classList.add('stale');
    return;
  }
  const stopped = parse($('stopped').value);
  const opened = parse($('opened').value);
  const [verdict, chance] = TEXT.fix(mcnemar(stopped, opened), stopped, opened);
  $('fix-answer').classList.remove('stale');
  $('fix-verdict').textContent = verdict;
  $('fix-chance').textContent = chance;
  announce(`${verdict} ${chance}`);
}

function fill(events, trials, tau) {
  $('events').value = events;
  $('trials').value = trials;
  $('tau').value = lang === 'ru' ? String(tau).replace('.', ',') : tau;
  for (const id of ['events', 'trials', 'tau']) showProblem(id, problemWith(id));
  updateClaim();
}

for (const [ids, update] of [[['trials', 'events', 'tau'], updateClaim], [['stopped', 'opened'], updateFix]]) {
  for (const id of ids) {
    $(id).addEventListener('input', () => {
      // Clear an error as soon as it is fixed, but do not raise one while the person is typing.
      for (const other of ids) if (!problemWith(other)) showProblem(other, '');
      update();
    });
    $(id).addEventListener('blur', () => showProblem(id, problemWith(id)));
  }
}

for (const form of document.querySelectorAll('form')) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const fields = [...form.querySelectorAll('input')];
    for (const field of fields) showProblem(field.id, problemWith(field.id));
    fields.find((field) => problemWith(field.id))?.focus();
  });
}

for (const example of document.querySelectorAll('[data-example]')) {
  example.addEventListener('click', () => fill(...example.dataset.example.split(' ')));
}

$('copy').addEventListener('click', async () => {
  let message = TEXT.copied;
  try {
    await navigator.clipboard.writeText($('sentence').textContent);
  } catch {
    message = TEXT.copyFailed;
  }
  $('copy-status').textContent = message;
  setTimeout(() => { $('copy-status').textContent = ''; }, 2500);
});

// A shared link carries the numbers: got through / attacks / claimed percent, #0/50/1
const shared = /^#(\d{1,8})\/(\d{1,8})\/(\d{1,2}(?:\.\d{1,6})?)$/.exec(location.hash);
if (shared) fill(shared[1], shared[2], shared[3]);
else updateClaim();
updateFix();
clearTimeout(announceTimer);
