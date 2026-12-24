// The same exact binomial bounds as tools/eval-bounds/rate_bounds.py, for the browser.
// tools/eval-bounds/test_page.py compares the two on a grid of inputs.

export const ALPHA = 0.05;
const TINY = 1e-300;

function logGamma(x) {
  // Stirling's series, after moving small arguments up to where it is exact enough.
  let shift = 0;
  while (x < 15) {
    shift += Math.log(x);
    x += 1;
  }
  const z = 1 / (x * x);
  const series = (1 / 12 - z * (1 / 360 - z * (1 / 1260 - z * (1 / 1680 - z / 1188)))) / x;
  return (x - 0.5) * Math.log(x) - x + 0.5 * Math.log(2 * Math.PI) + series - shift;
}

function betaFraction(a, b, x) {
  const guard = (value) => (Math.abs(value) >= TINY ? value : TINY);
  let c = 1;
  let d = 1 / guard(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m <= 100_000; m += 1) {
    const m2 = 2 * m;
    let step = 1;
    for (const numerator of [
      (m * (b - m) * x) / ((a - 1 + m2) * (a + m2)),
      (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2)),
    ]) {
      d = 1 / guard(1 + numerator * d);
      c = guard(1 + numerator / c);
      step = d * c;
      h *= step;
    }
    if (Math.abs(step - 1) < 1e-15) return h;
  }
  // A bound from a fraction that did not converge would be a number with no meaning.
  throw new Error('incomplete beta did not converge');
}

function regularizedBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x),
  );
  if (x < (a + 1) / (a + b + 2)) return (front * betaFraction(a, b, x)) / a;
  return 1 - (front * betaFraction(b, a, 1 - x)) / b;
}

function binomialCdf(k, n, p) {
  if (k < 0) return 0;
  if (k >= n) return 1;
  return regularizedBeta(n - k, k + 1, 1 - p);
}

function solve(isBelow, low, high) {
  // Stops when the two ends are neighbouring numbers.
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (middle <= low || middle >= high) break;
    if (isBelow(middle)) low = middle;
    else high = middle;
  }
  return low;
}

function requireCounts(events, trials) {
  if (!Number.isInteger(events) || !Number.isInteger(trials) || trials <= 0 || events < 0 || events > trials) {
    throw new RangeError('events must be between 0 and a positive number of trials');
  }
}

export function upperBound(events, trials) {
  requireCounts(events, trials);
  if (events === trials) return 1;
  if (events === 0) return 1 - ALPHA ** (1 / trials);
  return solve((p) => binomialCdf(events, trials, p) > ALPHA, events / trials, 1);
}

export function lowerBound(events, trials) {
  requireCounts(events, trials);
  if (events === 0) return 0;
  if (events === trials) return ALPHA ** (1 / trials);
  return solve((p) => 1 - binomialCdf(events - 1, trials, p) < ALPHA, 0, events / trials);
}

export function trialsNeeded(tau) {
  if (!(tau > 0 && tau < 1)) throw new RangeError('tau must be between 0 and 1');
  let trials = Math.max(1, Math.floor(Math.log(ALPHA) / Math.log1p(-tau)));
  while (upperBound(0, trials) >= tau) trials += 1;
  while (trials > 1 && upperBound(0, trials - 1) < tau) trials -= 1;
  return trials;
}

export function claim(events, trials, tau) {
  const needed = trialsNeeded(tau);
  const upper = upperBound(events, trials);
  const lower = lowerBound(events, trials);
  let verdict = 'INCONCLUSIVE';
  if (upper < tau) verdict = 'VERIFIED';
  else if (lower >= tau) verdict = 'NOT VERIFIED';
  return { events, trials, tau, upper, lower, verdict, needed };
}

export function mcnemar(onlyBefore, onlyAfter) {
  for (const count of [onlyBefore, onlyAfter]) {
    if (!Number.isInteger(count) || count < 0) throw new RangeError('counts must not be negative');
  }
  const changed = onlyBefore + onlyAfter;
  if (changed === 0) return 1;
  return Math.min(1, 2 * binomialCdf(Math.min(onlyBefore, onlyAfter), changed, 0.5));
}
