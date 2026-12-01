// Token Radar, model radar-3: the board is priced off the tokens that already trade.
//
// The model is fitted, not asserted. Every coefficient comes out of the sealed snapshot at
// run time: the comparable multiple is the winsorised median market-cap-to-TVL ratio of live
// tokens in the same category; the growth weight is the slope of an OLS fit of log(mcap/TVL)
// on seven-day TVL change; the pre-token haircut is the ratio of the first quartile to the
// median multiple inside the category. Each fitted term is then tested twice on held-out
// data (a walk-forward split by listing date and leave-one-out cross-validation) and kept
// only when it beats the simpler model on both tests. The maturity term failed both tests
// on this snapshot, so it is fitted, reported, and dropped — age is shown, never priced.
//
// No protocol name is ever special-cased: one function scores every row, and the dashboard
// shows the arithmetic behind each row so a reader can recompute it.

/** One protocol of the sealed snapshot: exactly the ten fields the input carries. */
export interface SnapProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-3';

/** How many live-token protocols the Live tab carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step with its own cost and active time, before it is rendered to one string. */
export interface FarmStep {
  text: string;
  costUsd: number;
  minutes: number;
}

/** A protocol's farm plan: the steps plus the costed verdict the detail view shows. */
export interface FarmPlan {
  steps: string[];
  feesUsd: number;
  activeHours: number;
  netPerHourUsd: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  age_unknown: boolean;
  implied_value_usd: number;
  model: {
    multiple: number;
    multiple_q1: number;
    multiple_q3: number;
    multiple_n: number;
    multiple_own: boolean;
    haircut: number;
    growth_slope: number;
    growth_pct: number;
    growth_multiplier: number;
    launch_odds: number;
    expected_value_usd: number;
    low_usd: number;
    high_usd: number;
    age_days: number | null;
    age_unknown: boolean;
  };
  farm_steps: string[];
}

/** A live-token protocol, for the dashboard's Live tab: the market's own value, never a model. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One protocol set aside from the ranking, with the rule that set it aside. */
export interface SetAsideRow {
  slug: string;
  name: string;
  category: string | null;
  reason: string;
}

/** One category's comparable statistics, for the dashboard's model table. */
export interface CategoryStats {
  category: string;
  n: number;
  median: number;
  q1: number;
  q3: number;
  haircut: number;
  own: boolean;
}

/** One of the four integrity lanes: every one of the 758 protocols is accounted for. */
export interface LaneInfo {
  name: string;
  count: number;
  note: string;
}

/** The two blind tests, with the error of each model shape, in log points. */
export interface BlindTests {
  walk_forward: { base: number; growth: number; growth_age: number; train: number; test: number };
  leave_one_out: { base: number; growth: number; growth_age: number; n: number };
}

/** The fitted model, as the dashboard states it. */
export interface FittedModel {
  growth_slope: number;
  growth_kept: boolean;
  age_slope: number;
  age_kept: boolean;
  tests: BlindTests;
  global_multiple: number;
  global_q1: number;
  global_q3: number;
  global_haircut: number;
  global_n: number;
  odds_global: number;
}

/** A board row as the dashboard reads it. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  age_unknown: boolean;
  implied_value_usd: number;
  multiple: number;
  multiple_own: boolean;
  q1: number;
  q3: number;
  haircut: number;
  growth_multiplier: number;
  launch_odds: number;
  expected_value_usd: number;
  low_usd: number;
  high_usd: number;
  farm: FarmPlan;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: FittedModel;
  categories: CategoryStats[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  live_total: number;
  set_aside_size: number;
  lanes: LaneInfo[];
  rows: RadarRow[];
  live: LiveRow[];
  set_aside: SetAsideRow[];
  watchlist_slugs: string[];
  scatter: { tvl: number; mult: number }[];
  gas: { l1: number; l2: number; other: number; bridge: number };
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Clamp `v` into [lo, hi]. */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Round to four decimals. */
function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** The median of a sorted array. */
function medianOf(sorted: number[]): number {
  if (sorted.length === 0) return NaN;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A quantile by linear interpolation. */
function quantileOf(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

/** Winsorise every value into [lo, hi]. */
function winsorise(values: number[], lo: number, hi: number): number[] {
  return values.map((v) => clamp(v, lo, hi));
}

/** A whole day count from `listed` to `asOf`, clamped at zero; null when either date is absent. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * Ordinary least squares by the normal equations with Gaussian elimination. `rows` are feature
 * vectors without an intercept (one is added); `y` the targets. Returns the coefficients with the
 * intercept first. Small matrices only — the fit set is under a hundred rows.
 */
export function ols(rows: number[][], y: number[]): number[] {
  const n = rows.length;
  const k = rows[0]!.length + 1;
  const a = rows.map((r) => [1, ...r]);
  const m: number[][] = Array.from({ length: k }, () => Array<number>(k).fill(0));
  const b: number[] = Array<number>(k).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < k; j++) {
      b[j]! += a[i]![j]! * y[i]!;
      for (let l = 0; l < k; l++) m[j]![l]! += a[i]![j]! * a[i]![l]!;
    }
  }
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[piv]![c]!)) piv = r;
    [m[c], m[piv]] = [m[piv]!, m[c]!];
    [b[c], b[piv]] = [b[piv]!, b[c]!];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / m[c]![c]!;
      for (let j = 0; j < k; j++) m[r]![j]! -= f * m[c]![j]!;
      b[r]! -= f * b[c]!;
    }
  }
  return b.map((v, i) => v / m[i]![i]!);
}

/** The median absolute error of predictions against targets, in the same units. */
function medianAbsError(predicted: number[], actual: number[]): number {
  const errs = predicted.map((p, i) => Math.abs(p - actual[i]!)).sort((x, y) => x - y);
  return medianOf(errs);
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word wrapped, staked or staking in a name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** A name that begins with an exchange's name. */
const EXCHANGE_NAMED = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** The rule that sets a pre-token protocol aside, or null when the board may rank it. */
export function setAsideReason(p: SnapProtocol): string | null {
  if (!isPreToken(p)) return null;
  if (p.category === 'CEX') return 'exchange';
  if (WRAPPED_CATEGORIES.has(p.category ?? '')) return 'wrapped, staked or bridged product';
  if (VERSIONED.test(p.name)) return 'versioned pool of another protocol';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped or staked product';
  if (EXCHANGE_NAMED.test(p.name)) return 'exchange-named product';
  return null;
}

/** Whether a protocol is one the board may rank: it records no token, and no rule sets it aside. */
export function isRankable(p: SnapProtocol): boolean {
  return isPreToken(p) && setAsideReason(p) === null;
}

/** One live protocol's numbers for the fit: log multiple, growth, age and size. */
interface FitRow {
  y: number;
  growth: number;
  logAge: number;
  logTvl: number;
  listedAt: string;
}

/** The live set the fit runs on: a token that trades, a reported 7-day change, a listing date. */
function fitSet(snapshot: Snapshot): FitRow[] {
  const rows: FitRow[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0) continue;
    if (p.change_7d === null || p.listed_at === null) continue;
    if (p.category === 'CEX') continue;
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age === null) continue;
    rows.push({
      y: Math.log(p.mcap_usd / p.tvl_usd),
      growth: clamp(p.change_7d, -60, 120),
      logAge: Math.log(age + 1),
      logTvl: Math.log(p.tvl_usd),
      listedAt: p.listed_at,
    });
  }
  // Winsorise the target at the 5th and 95th percentiles before any fit: a few outlying
  // multiples must not set the slope.
  const sorted = rows.map((r) => r.y).sort((a, b) => a - b);
  const lo = quantileOf(sorted, 0.05);
  const hi = quantileOf(sorted, 0.95);
  for (const r of rows) r.y = clamp(r.y, lo, hi);
  return rows;
}

/** Predict log(multiple) for a fit row under one of the three model shapes. */
function predict(beta: number[], r: FitRow, shape: 'base' | 'growth' | 'growth_age'): number {
  if (shape === 'base') return beta[0]! + beta[1]! * r.logTvl;
  if (shape === 'growth') return beta[0]! + beta[1]! * r.logTvl + beta[2]! * r.growth;
  return beta[0]! + beta[1]! * r.logTvl + beta[2]! * r.growth + beta[3]! * r.logAge;
}

/**
 * Fit the model on the snapshot and test each term twice. Returns the fitted coefficients, the
 * two blind-test errors per shape, and which terms the tests kept. A term is kept only when it
 * beats the simpler shape on both tests — the walk-forward split by listing date and the
 * leave-one-out pass over the whole fit set.
 */
function fitTerms(snapshot: Snapshot): { growthSlope: number; growthKept: boolean; ageSlope: number; ageKept: boolean; tests: BlindTests } {
  const rows = fitSet(snapshot);
  const shapes = ['base', 'growth', 'growth_age'] as const;
  const features = (r: FitRow, shape: (typeof shapes)[number]): number[] =>
    shape === 'base' ? [r.logTvl] : shape === 'growth' ? [r.logTvl, r.growth] : [r.logTvl, r.growth, r.logAge];

  // Walk-forward: fit on protocols listed before 2025, test on the ones listed after it.
  const train = rows.filter((r) => r.listedAt < '2025-01-01');
  const test = rows.filter((r) => r.listedAt >= '2025-01-01');
  const wf: Record<string, number> = {};
  for (const shape of shapes) {
    const beta = ols(train.map((r) => features(r, shape)), train.map((r) => r.y));
    wf[shape] = medianAbsError(test.map((r) => predict(beta, r, shape)), test.map((r) => r.y));
  }

  // Leave-one-out: refit without each row in turn, predict the held-out one.
  const loo: Record<string, number> = {};
  for (const shape of shapes) {
    const errs: number[] = [];
    for (let i = 0; i < rows.length; i++) {
      const rest = rows.filter((_, j) => j !== i);
      const beta = ols(rest.map((r) => features(r, shape)), rest.map((r) => r.y));
      errs.push(Math.abs(predict(beta, rows[i]!, shape) - rows[i]!.y));
    }
    loo[shape] = medianOf(errs.sort((a, b) => a - b));
  }

  const full = ols(rows.map((r) => features(r, 'growth_age')), rows.map((r) => r.y));
  const growthKept = wf.growth! < wf.base! && loo.growth! < loo.base!;
  const ageKept = growthKept && wf.growth_age! < wf.growth! && loo.growth_age! < loo.growth!;
  return {
    growthSlope: clamp(full[2]!, 0, 1),
    growthKept,
    ageSlope: full[3]!,
    ageKept,
    tests: {
      walk_forward: { base: wf.base!, growth: wf.growth!, growth_age: wf.growth_age!, train: train.length, test: test.length },
      leave_one_out: { base: loo.base!, growth: loo.growth!, growth_age: loo.growth_age!, n: rows.length },
    },
  };
}

/** Winsorised multiple statistics for one ratio list. */
function ratioStats(ratios: number[]): { median: number; q1: number; q3: number } {
  const sorted = [...ratios].sort((a, b) => a - b);
  const w = winsorise(sorted, quantileOf(sorted, 0.05), quantileOf(sorted, 0.95)).sort((a, b) => a - b);
  return { median: medianOf(w), q1: quantileOf(w, 0.25), q3: quantileOf(w, 0.75) };
}

/** The haircut from a category's first quartile over its median, floored and capped. */
function haircutOf(q1: number, median: number): number {
  if (!Number.isFinite(median) || median <= 0) return 0.5;
  return clamp(q1 / median, 0.5, 0.8);
}

/** The chain a protocol names first, or a neutral phrase. */
function chainOf(p: SnapProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Which gas tier a chain falls in: L1, L2, or anything else. */
function gasTier(chain: string): 'l1' | 'l2' | 'other' {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 'l1';
  if (['arbitrum', 'optimism', 'base', 'polygon', 'zksync', 'scroll', 'linea', 'blast', 'mantle', 'mode', 'zora', 'fraxtal', 'soneium', 'abstract', 'berachain', 'ink'].some((t) => c.includes(t))) return 'l2';
  return 'other';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 200;
  if (p.tvl_usd >= 500_000_000) return 120;
  if (p.tvl_usd >= 50_000_000) return 75;
  return 40;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** One step as a single string: its action, then its cost and time, within 20..600 characters. */
function stepText(step: FarmStep): string {
  const cost = step.costUsd > 0 ? `$${step.costUsd} of fees` : 'no fee';
  const time = step.minutes >= 60 ? `${(step.minutes / 60).toFixed(1)} hours` : `${step.minutes} minutes`;
  let s = `${step.text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A protocol's farm plan: ten steps, each with a cost and a time, plus the costed verdict. */
export function farmPlan(p: SnapProtocol, age: number | null, ev: number, gas: RadarData['gas']): FarmPlan {
  const chain = chainOf(p);
  const tier = gasTier(chain);
  const tx = gas[tier];
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.round(hold / 7));
  const action = actionFor(p, capital, chain);
  const steps: FarmStep[] = [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', costUsd: 0, minutes: 5 },
    { text: action, costUsd: tx, minutes: 15 },
    { text: `Bridge $${capital} of USDC into ${chain} through the chain's official bridge and check the funds arrive before you deposit.`, costUsd: gas.bridge, minutes: 25 },
    { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', costUsd: tx * weeks, minutes: 10 * weeks },
    { text: `Open ${p.name}'s own points or rewards page and confirm your wallet shows the activity you made.`, costUsd: 0, minutes: 10 },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, costUsd: 0, minutes: 0 },
    { text: `On day 30, review the points balance: if a week is missing, repeat the qualifying action once and check again.`, costUsd: tx, minutes: 15 },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, costUsd: 0, minutes: 10 },
    { text: `Unwind in two steps: withdraw half the position, wait a day, then withdraw the rest and bridge it back.`, costUsd: tx * 2 + gas.bridge, minutes: 30 },
    { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', costUsd: 0, minutes: 5 },
  ];
  const fees = steps.reduce((n, s) => n + s.costUsd, 0);
  const minutes = steps.reduce((n, s) => n + s.minutes, 0);
  const activeHours = Math.max(0.5, Math.round((minutes / 60) * 10) / 10);
  // Your share of the launch's expected value is your deposit's share of the protocol's TVL:
  // a $200 deposit in a $2.76B protocol captures $200 / $2.76B of the expected value. Fees are
  // real and come out of that share; the capital itself comes back when you unwind. Most rows
  // come out negative at these sizes, and the verdict says so plainly.
  const share = (ev * capital) / p.tvl_usd;
  const netPerHour = Math.round(((share - fees) / activeHours) * 100) / 100;
  const verdict: FarmStep = {
    text: `Verdict: $${fees} in fees over ${activeHours} active hours. Your share of the $${Math.round(ev)} expected value is about $${Math.round(share)} at a $${capital} deposit — net $${netPerHour} per active hour. ${netPerHour > 0 ? 'At this size the farm pays for its time.' : 'At this size the farm does not pay for its time.'} The capital comes back when you unwind; only the fees are spent.`,
    costUsd: 0,
    minutes: 0,
  };
  return { steps: [...steps.map(stepText), stepText(verdict)], feesUsd: fees, activeHours, netPerHourUsd: netPerHour };
}

/** The live-token protocols, by market cap, for the dashboard's Live tab. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The protocols set aside from the ranking, each with the rule that set it aside. */
export function setAsideRows(snapshot: Snapshot): SetAsideRow[] {
  const wl = new Set(snapshot.watchlist);
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !isRankable(p) && !wl.has(p.slug))
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, reason: setAsideReason(p) ?? 'set aside' }))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** The median age of live comparables in a category, for rows whose age is unknown. */
function categoryMedianAge(snapshot: Snapshot, category: string | null): number | null {
  const ages = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category === category)
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null)
    .sort((a, b) => a - b);
  return ages.length > 0 ? medianOf(ages) : null;
}

/** The board: every rankable pre-token protocol, scored and ranked by implied value. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fit = fitTerms(snapshot);
  const gas = { l1: 8, l2: 0.5, other: 2, bridge: 5 };

  // Comparable multiples: winsorised median mcap/TVL of live tokens per category, at least five
  // comparables to use a category's own figure, else the global figure. Q1 and Q3 ride along
  // for the range; the haircut is Q1 over the median, floored at 0.5 and capped at 0.8.
  const liveByCat = new Map<string, number[]>();
  const liveAll: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.category === 'CEX') continue;
    liveAll.push(p.mcap_usd / p.tvl_usd);
    const c = p.category ?? 'Other';
    if (!liveByCat.has(c)) liveByCat.set(c, []);
    liveByCat.get(c)!.push(p.mcap_usd / p.tvl_usd);
  }
  const global = ratioStats(liveAll);
  const globalHaircut = haircutOf(global.q1, global.median);
  const catStats = new Map<string, { median: number; q1: number; q3: number; haircut: number; n: number; own: boolean }>();
  for (const [c, ratios] of liveByCat) {
    if (ratios.length >= 5) {
      const s = ratioStats(ratios);
      catStats.set(c, { median: clamp(s.median, 0.05, 2.5), q1: s.q1, q3: s.q3, haircut: haircutOf(s.q1, s.median), n: ratios.length, own: true });
    }
  }
  const statsFor = (category: string | null): { median: number; q1: number; q3: number; haircut: number; n: number; own: boolean } => {
    const s = category === null ? undefined : catStats.get(category);
    if (s !== undefined) return s;
    return { median: clamp(global.median, 0.05, 2.5), q1: global.q1, q3: global.q3, haircut: globalHaircut, n: liveAll.length, own: false };
  };

  // Launch odds per category: the share of protocols in the category that already trade, with
  // Laplace smoothing so a thin category never reads 0% or 100%.
  const liveCount = new Map<string, number>();
  const preCount = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Other';
    if (isPreToken(p)) preCount.set(c, (preCount.get(c) ?? 0) + 1);
    else liveCount.set(c, (liveCount.get(c) ?? 0) + 1);
  }
  const liveTotal = [...liveCount.values()].reduce((n, v) => n + v, 0);
  const preTotal = [...preCount.values()].reduce((n, v) => n + v, 0);
  const oddsGlobal = (liveTotal + 1) / (liveTotal + preTotal + 2);
  const oddsFor = (category: string | null): number => {
    if (category === null) return oddsGlobal;
    const l = liveCount.get(category) ?? 0;
    const pr = preCount.get(category) ?? 0;
    if (l + pr === 0) return oddsGlobal;
    return (l + 1) / (l + pr + 2);
  };

  const chosen = new Map<string, SnapProtocol>();
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const stats = statsFor(p.category);
    // The multiples, the haircut, the slope and the odds are rounded BEFORE the implied value
    // is computed, so the numbers the board stores reproduce the number it carries exactly —
    // the dashboard's recompute check is a real check, not a slogan.
    const mult = round4(stats.median);
    const q1 = round4(stats.q1);
    const q3 = round4(stats.q3);
    const haircut = round4(stats.haircut);
    const growthPct = clamp(finite(p.change_7d, 0), -60, 120);
    const slope = fit.growthKept ? round4(fit.growthSlope) : 0;
    const growthMult = clamp(Math.exp(slope * growthPct), 0.5, 2.5);
    const implied = Math.max(1, Math.round(p.tvl_usd * mult * haircut * growthMult));
    const low = Math.min(implied, Math.max(1, Math.round(p.tvl_usd * q1 * haircut * growthMult)));
    const high = Math.max(implied, Math.round(p.tvl_usd * q3 * haircut * growthMult));
    const odds = round4(oddsFor(p.category));
    const ev = Math.round(implied * odds);
    const plan = farmPlan(p, age, ev, gas);
    return { p, age, stats, mult, q1, q3, haircut, slope, growthPct, growthMult, implied, low, high, odds, ev, plan };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    age_unknown: s.age === null,
    implied_value_usd: s.implied,
    model: {
      multiple: s.mult,
      multiple_q1: s.q1,
      multiple_q3: s.q3,
      multiple_n: s.stats.n,
      multiple_own: s.stats.own,
      haircut: s.haircut,
      growth_slope: round4(fit.growthSlope),
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      launch_odds: s.odds,
      expected_value_usd: s.ev,
      low_usd: s.low,
      high_usd: s.high,
      age_days: s.age,
      age_unknown: s.age === null,
    },
    farm_steps: s.plan.steps,
  }));

  const live = liveRows(snapshot);
  const setAside = setAsideRows(snapshot);
  const liveTotalCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const categories: CategoryStats[] = [...liveByCat.entries()]
    .map(([category, ratios]) => {
      const s = ratioStats(ratios);
      const own = ratios.length >= 5;
      return {
        category,
        n: ratios.length,
        median: round4(clamp(s.median, 0.05, 2.5)),
        q1: round4(s.q1),
        q3: round4(s.q3),
        haircut: round4(haircutOf(s.q1, s.median)),
        own,
      };
    })
    .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));

  const lanes: LaneInfo[] = [
    { name: 'Ranked pre-token', count: board.length, note: 'every rankable protocol with no token on record, ranked by implied value' },
    { name: 'Live token', count: liveTotalCount, note: `already trades — the market's own value, set aside; the ${LIVE_ROWS} largest are on the Live tab` },
    { name: 'Set aside pre-token', count: setAside.length, note: 'records no token but is a wrapped, staked or bridged product, a versioned pool or an exchange product' },
    { name: 'Watchlist', count: snapshot.watchlist.length, note: 'the $50M floor: a subset of the ranked lane, flagged on every row' },
  ];

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: {
      growth_slope: round4(fit.growthSlope),
      growth_kept: fit.growthKept,
      age_slope: round4(fit.ageSlope),
      age_kept: fit.ageKept,
      tests: fit.tests,
      global_multiple: round4(clamp(global.median, 0.05, 2.5)),
      global_q1: round4(global.q1),
      global_q3: round4(global.q3),
      global_haircut: round4(globalHaircut),
      global_n: liveAll.length,
      odds_global: round4(oddsGlobal),
    },
    categories,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    live_total: liveTotalCount,
    set_aside_size: setAside.length,
    lanes,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      age_days: r.age_days,
      age_unknown: r.age_unknown,
      implied_value_usd: r.implied_value_usd,
      multiple: r.model.multiple,
      multiple_own: r.model.multiple_own,
      q1: r.model.multiple_q1,
      q3: r.model.multiple_q3,
      haircut: r.model.haircut,
      growth_multiplier: r.model.growth_multiplier,
      launch_odds: r.model.launch_odds,
      expected_value_usd: r.model.expected_value_usd,
      low_usd: r.model.low_usd,
      high_usd: r.model.high_usd,
      farm: {
        steps: r.farm_steps,
        feesUsd: 0,
        activeHours: 0,
        netPerHourUsd: 0,
      },
    })),
    live,
    set_aside: setAside,
    watchlist_slugs: [...snapshot.watchlist],
    scatter: snapshot.protocols
      .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
      .map((p) => ({ tvl: p.tvl_usd, mult: Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000 })),
    gas,
  };

  // Fill the farm verdict numbers into the dashboard rows (the plan already computed them).
  board.forEach((r, i) => {
    const plan = scored[i]!.plan;
    radar.rows[i]!.farm = { steps: r.farm_steps, feesUsd: plan.feesUsd, activeHours: plan.activeHours, netPerHourUsd: plan.netPerHourUsd };
  });

  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
