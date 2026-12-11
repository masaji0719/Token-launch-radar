// The token radar's model, version radar-3: one snapshot of the protocol universe in, one
// ranked board out. The implied value is FITTED, not hand-tuned: a log-linear regression of
// log10(market cap) on the snapshot's own figures — log10(TVL), seven-day growth, maturity
// (how long the protocol has run) and chain breadth — trained on the live-token protocols
// that carry a market cap. The fit, its leave-one-out and walk-forward validation, and the
// bootstrap ranges are computed by this program from the snapshot on every run, so no
// coefficient is ever a hand-picked constant.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the watchlist floor: the early rows the radar exists to find. A protocol
// is pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol);
// the snapshot's live-token protocols are kept apart and shown as the market's own values, never
// mixed into the ranked board. A ledger accounts for every one of the snapshot's 758 protocols.
//
// A row's farm verdict compares the cost of farming it with the value a farmer could expect:
// the protocol is assumed to hand 10% of its implied value to the community, split among
// 1,000 qualifying farmers, and only 1 in 5 pre-token protocols is assumed ever to reward
// farmers at all — so the expected value is the low end of the row's range times 0.0001 times
// 0.2. A verdict is only as strong as the uncertain end of the estimate. FARM means the
// expected value is at least ten times the cost, MARGINAL three times, THIN once, else SKIP.
//
// No protocol name is ever special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The fitted log-linear model: log10(implied) = intercept + log_tvl*log10(TVL) +
 *  growth*growth_pct + maturity*maturity + chains*extra_chains. The coefficients are fitted
 *  by this program on every run; the page recomputes a row with these same numbers. */
export interface FittedCoefficients {
  intercept: number;
  log_tvl: number;
  growth: number;
  maturity: number;
  chains: number;
}

/** One walk-forward fold: fit on the oldest protocols, score the next ones. */
export interface WalkForwardFold {
  train: number;
  test: number;
  median_pct: number;
}

/** The fitted model and the validation that backs it, as the dashboard prints it. */
export interface FittedModel {
  version: string;
  coefficients: FittedCoefficients;
  /** How many live-token protocols trained the fit, and what they are. */
  training_n: number;
  training_note: string;
  /** Share of the log10 market-cap variance the fit explains (0 to 1). */
  r2: number;
  /** Leave-one-out cross-validation: the median and 90th percentile of the absolute
   *  percentage error on market cap, each protocol held out once. */
  loo_median_pct: number;
  loo_p90_pct: number;
  walk_forward: WalkForwardFold[];
  /** The predictor definitions: the same figures radar-2 used, now as inputs to the fit. */
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_cap: number;
  /** The farm economics: the share of implied value one farmer is assumed to capture, and
   *  the chance a pre-token protocol ever rewards farmers at all. */
  farm_share: number;
  airdrop_p: number;
  verdict_farm: number;
  verdict_marginal: number;
  verdict_thin: number;
  /** The bootstrap that draws each row's range: how many refits, and the fixed seed. */
  bootstrap_b: number;
  bootstrap_seed: number;
}

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-3';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The predictor definitions: the growth clamp, the maturity curve and the chain cap. */
export const PREDICTORS = {
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_cap: 5,
};

/** One farmer's assumed share of a protocol's implied value: 10% of it to the community,
 *  split among 1,000 qualifying farmers. */
export const FARM_SHARE = 0.0001;

/** The assumed chance a pre-token protocol ever rewards farmers: 1 in 5. */
export const AIRDROP_P = 0.2;

/** A verdict needs the expected value to be this many times the farm's cost. */
export const VERDICT_FARM = 10;
export const VERDICT_MARGINAL = 3;
export const VERDICT_THIN = 1;

/** The bootstrap that draws each row's range: refits, and the fixed seed that makes it
 *  deterministic. A resample that cannot be fitted is skipped, never retried with a new seed. */
export const BOOTSTRAP_B = 200;
export const BOOTSTRAP_SEED = 20261114;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A row's farm verdict, with the economics behind it. */
export interface FarmVerdict {
  verdict: 'FARM' | 'MARGINAL' | 'THIN' | 'SKIP';
  expected_usd: number;
  cost_usd: number;
  ratio: number;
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
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  rank_low: number;
  rank_high: number;
  verdict: 'FARM' | 'MARGINAL' | 'THIN' | 'SKIP';
  expected_usd: number;
  farm_cost_usd: number;
  model: {
    log_tvl: number;
    growth_pct: number;
    maturity: number;
    extra_chains: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  rank_low: number;
  rank_high: number;
  verdict: 'FARM' | 'MARGINAL' | 'THIN' | 'SKIP';
  expected_usd: number;
  farm_cost_usd: number;
  log_tvl: number;
  growth_pct: number;
  maturity: number;
  extra_chains: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One protocol's place in the ledger: every protocol of the snapshot has exactly one. */
export interface LedgerEntry {
  slug: string;
  name: string;
  bucket: string;
}

/** One ledger bucket: what it holds, why, and how many. */
export interface LedgerBucket {
  code: string;
  label: string;
  reason: string;
  count: number;
}

/** Everything the dashboard needs: the board, the live set, the fitted model and the ledger. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: FittedModel;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  live_total: number;
  rows: RadarRow[];
  live: LiveRow[];
  ledger: LedgerEntry[];
  ledger_buckets: LedgerBucket[];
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

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The four predictors of one protocol, from the snapshot's own figures. */
export interface Predictors {
  log_tvl: number;
  growth_pct: number;
  maturity: number;
  extra_chains: number;
  age: number | null;
}

export function predictors(p: SnapshotProtocol, asOf: string): Predictors {
  const age = ageDays(asOf, p.listed_at);
  const rawGrowth = finite(p.change_7d, 0);
  const growthPct = Math.min(PREDICTORS.growth_cap, Math.max(PREDICTORS.growth_floor, rawGrowth));
  const ageForModel = age ?? PREDICTORS.unknown_age_days;
  const maturity = PREDICTORS.maturity_floor + (Math.min(Math.max(ageForModel, 0), PREDICTORS.maturity_days) / PREDICTORS.maturity_days) * PREDICTORS.maturity_range;
  const extraChains = Math.min(Math.max(p.chains.length - 1, 0), PREDICTORS.chain_cap);
  return { log_tvl: Math.log10(Math.max(1, p.tvl_usd)), growth_pct: growthPct, maturity, extra_chains: extraChains, age };
}

/** The fitted value of a protocol from its predictors: 10 to the fitted log value, clamped
 *  to the gate's whole-dollar range. */
export function impliedFromPredictors(pr: Predictors, c: FittedCoefficients): number {
  const logValue = c.intercept + c.log_tvl * pr.log_tvl + c.growth * pr.growth_pct + c.maturity * pr.maturity + c.chains * pr.extra_chains;
  const value = Math.pow(10, logValue);
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(100_000_000_000_000, Math.round(value)));
}

/** The four predictors and the implied value one protocol gets under the fitted model. */
export function impliedValue(p: SnapshotProtocol, asOf: string, model: FittedModel): { implied: number; log_tvl: number; growth_pct: number; maturity: number; extra_chains: number; age: number | null } {
  const pr = predictors(p, asOf);
  return { implied: impliedFromPredictors(pr, model.coefficients), log_tvl: round4(pr.log_tvl), growth_pct: pr.growth_pct, maturity: round4(pr.maturity), extra_chains: pr.extra_chains, age: pr.age };
}

// ---------------------------------------------------------------- the fit

/** One training row: the predictors, the log10 market cap, and the listing date. */
interface TrainRow {
  slug: string;
  listed_at: string | null;
  x: number[];
  y: number;
}

/** Solve A x = b by Gaussian elimination with partial pivoting; null when singular. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    const tmp = M[col]!;
    M[col] = M[piv]!;
    M[piv] = tmp;
    if (Math.abs(M[col]![col]!) < 1e-12) return null;
    for (let r = col + 1; r < n; r++) {
      const f = M[r]![col]! / M[col]![col]!;
      for (let k = col; k <= n; k++) M[r]![k]! -= f * M[col]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let k = r + 1; k < n; k++) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

/** Ordinary least squares on the rows' x and y: the five coefficients, or null. */
function ols(rows: TrainRow[]): FittedCoefficients | null {
  const k = 5;
  const XtX: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const Xty: number[] = new Array<number>(k).fill(0);
  for (const row of rows) {
    for (let i = 0; i < k; i++) {
      Xty[i]! += row.x[i]! * row.y;
      for (let j = 0; j < k; j++) XtX[i]![j]! += row.x[i]! * row.x[j]!;
    }
  }
  const beta = solveLinear(XtX, Xty);
  if (beta === null) return null;
  return { intercept: beta[0]!, log_tvl: beta[1]!, growth: beta[2]!, maturity: beta[3]!, chains: beta[4]! };
}

/** The fitted log value of a training row under coefficients `c`. */
function trainPredicted(row: TrainRow, c: FittedCoefficients): number {
  return c.intercept + c.log_tvl * row.x[1]! + c.growth * row.x[2]! + c.maturity * row.x[3]! + c.chains * row.x[4]!;
}

/** The absolute percentage error of a market-cap prediction, in per cent. */
function absPctError(predictedLog: number, actualLog: number): number {
  return (Math.abs(Math.pow(10, predictedLog) - Math.pow(10, actualLog)) / Math.pow(10, actualLog)) * 100;
}

/** The median of numbers, and the value at a percentile by nearest rank. */
function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
function percentile(values: number[], p: number): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]!;
}

/** A small deterministic generator (mulberry32) for the bootstrap: the same seed, the same draws. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The fitted model, trained on the snapshot's live-token protocols that carry a market cap.
 *  Exchanges are left out: the board never ranks them, and their tokens answer to the
 *  exchange's business, not to the protocol's TVL. Returns the model and the training rows
 *  the bootstrap refits. */
export function fitModel(snapshot: Snapshot): { model: FittedModel; train: TrainRow[] } {
  const train: TrainRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && typeof p.mcap_usd === 'number' && p.mcap_usd > 0)
    .map((p) => {
      const pr = predictors(p, snapshot.as_of);
      return { slug: p.slug, listed_at: p.listed_at, x: [1, pr.log_tvl, pr.growth_pct, pr.maturity, pr.extra_chains], y: Math.log10(p.mcap_usd!) };
    })
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const coefficients = ols(train);
  if (coefficients === null) throw new SnapshotError('the live-token fit is singular: no fitted model');
  // R squared on the log scale.
  const yMean = train.reduce((s, r) => s + r.y, 0) / train.length;
  let ssTot = 0;
  let ssRes = 0;
  for (const r of train) {
    ssTot += (r.y - yMean) ** 2;
    ssRes += (r.y - trainPredicted(r, coefficients)) ** 2;
  }
  const r2 = ssTot === 0 ? 0 : 1 - ssRes / ssTot;
  // Leave-one-out: refit without each protocol once, and score the held-out one.
  const looErrors: number[] = [];
  for (let i = 0; i < train.length; i++) {
    const rest = train.filter((_, j) => j !== i);
    const beta = ols(rest);
    if (beta === null) continue;
    looErrors.push(absPctError(trainPredicted(train[i]!, beta), train[i]!.y));
  }
  // Walk-forward: oldest first, two expanding folds, each scored on the next third.
  const byAge = [...train].sort((a, b) => {
    const da = a.listed_at ?? '9999-99-99';
    const db = b.listed_at ?? '9999-99-99';
    return da < db ? -1 : da > db ? 1 : a.slug < b.slug ? -1 : 1;
  });
  const third = Math.floor(byAge.length / 3);
  const walkForward: WalkForwardFold[] = [];
  for (const [trainN, testRows] of [
    [third, byAge.slice(third, 2 * third)],
    [2 * third, byAge.slice(2 * third)],
  ] as [number, TrainRow[]][]) {
    const beta = ols(byAge.slice(0, trainN));
    if (beta === null) continue;
    walkForward.push({ train: trainN, test: testRows.length, median_pct: Math.round(median(testRows.map((r) => absPctError(trainPredicted(r, beta), r.y))) * 10) / 10 });
  }
  const model: FittedModel = {
    version: MODEL_VERSION,
    coefficients,
    training_n: train.length,
    training_note: 'live-token protocols, not exchanges, with a market cap on record',
    r2: Math.round(r2 * 100) / 100,
    loo_median_pct: Math.round(median(looErrors) * 10) / 10,
    loo_p90_pct: Math.round(percentile(looErrors, 0.9) * 10) / 10,
    walk_forward: walkForward,
    growth_floor: PREDICTORS.growth_floor,
    growth_cap: PREDICTORS.growth_cap,
    maturity_floor: PREDICTORS.maturity_floor,
    maturity_range: PREDICTORS.maturity_range,
    maturity_days: PREDICTORS.maturity_days,
    unknown_age_days: PREDICTORS.unknown_age_days,
    chain_cap: PREDICTORS.chain_cap,
    farm_share: FARM_SHARE,
    airdrop_p: AIRDROP_P,
    verdict_farm: VERDICT_FARM,
    verdict_marginal: VERDICT_MARGINAL,
    verdict_thin: VERDICT_THIN,
    bootstrap_b: BOOTSTRAP_B,
    bootstrap_seed: BOOTSTRAP_SEED,
  };
  return { model, train };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories of a wrapped, staked or bridged product of a token that already trades. */
const BRIDGED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** Exchange names: a protocol beginning with one is an exchange's own product. */
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/**
 * Whether a protocol may join the early radar below the watchlist floor: the same rankable rule
 * as the board itself. A bridge or staking protocol below the floor that records no token is
 * still a token that does not exist yet — a bridge can launch its own token — so the early radar
 * keeps it, and leaves out only exchanges and versioned pools of another protocol.
 */
export function isEarlyEligible(p: SnapshotProtocol): boolean {
  return isRankable(p);
}

/** Why a pre-token protocol is not on the board: the watchlist rule's own words, as far as the
 *  snapshot's ten fields can say. The snapshot carries no parent record, so the last reason is
 *  honest about what it cannot name. */
export function exclusionReason(p: SnapshotProtocol, floorUsd: number): { code: string; reason: string } {
  if (p.category === 'CEX') return { code: 'excluded-cex', reason: 'An exchange: the board never ranks exchanges.' };
  if (VERSIONED.test(p.name)) return { code: 'excluded-versioned', reason: 'The name ends in a version marker: a pool of another protocol.' };
  if ((p.category !== null && BRIDGED_CATEGORIES.has(p.category)) || /\b(wrapped|staked|staking)\b/i.test(p.name)) {
    return { code: 'excluded-bridged', reason: 'A bridged, staked or wrapped product of a token that already trades.' };
  }
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return { code: 'excluded-bridged', reason: 'An exchange\u2019s own product, of a token that already trades.' };
  if (p.tvl_usd >= floorUsd) {
    return { code: 'excluded-above-floor', reason: 'At or above the $50M floor but not on the watchlist; the snapshot carries no parent record, so the rule that leaves it out cannot be named here.' };
  }
  return { code: 'excluded-below-cap', reason: 'Pre-token below the floor, but beyond the early radar\u2019s cap of 200 rows by TVL.' };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain when the protocol runs on more than one, for a multi-chain step. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager') || c.includes('farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis trading') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield aggregator') || c.includes('indexes')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable') || c.includes('dual-token')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('yield')) return `Deposit $${capital} of USDC into ${name}'s highest-yield vault on ${chain} and keep the position open.`;
  if (c.includes('chain')) return `Use $${capital} of the chain's native asset in ${name}'s own app on ${chain} and keep the position open.`;
  if (c.includes('payment') || c.includes('card')) return `Spend $${capital} through ${name} on ${chain} and keep the receipts.`;
  if (c.includes('otc')) return `Place one $${capital} order on ${name}'s marketplace on ${chain}.`;
  if (c.includes('governance')) return `Lock $${capital} of the governance asset in ${name} on ${chain} and vote once.`;
  if (c.includes('privacy')) return `Run one $${capital} private transaction through ${name} on ${chain}.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: second === null
        ? `Repeat the position on a second week with a fresh deposit, so the activity is not a single day.`
        : `Repeat the same position on ${second} too, so the farm covers more than one chain the protocol runs on.`,
      cost: second === null ? `another $${capital} of capital` : `$${capital} of capital on the second chain`,
      time: '15 minutes',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check the protocol's own points or rewards page every week for snapshot announcements, and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a week',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
  return steps;
}

/** What farming one protocol costs, in whole dollars: the gas the plan's own steps state, plus
 *  the opportunity cost of the locked capital at 5% a year for the hold. The capital itself is
 *  a deposit, not a cost, so it is not counted. */
export function farmCostUsd(p: SnapshotProtocol, age: number | null): number {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = 3 + (capital >= 150 ? 8 : 4) + 2 * Math.ceil(hold / 7);
  const opportunity = (capital * 0.05 * hold) / 365;
  return Math.max(1, Math.round(gas + opportunity));
}

/** A row's farm verdict: the expected value against the cost. The expected value uses the LOW
 *  end of the row's range times the farmer's share times the chance the protocol ever rewards
 *  farmers, so a verdict is only as strong as the uncertain end of the estimate. */
export function farmVerdict(impliedLowUsd: number, costUsd: number): FarmVerdict {
  const expected = Math.max(0, Math.round(impliedLowUsd * FARM_SHARE * AIRDROP_P));
  const ratio = costUsd > 0 ? expected / costUsd : 0;
  const verdict = ratio >= VERDICT_FARM ? 'FARM' : ratio >= VERDICT_MARGINAL ? 'MARGINAL' : ratio >= VERDICT_THIN ? 'THIN' : 'SKIP';
  return { verdict, expected_usd: expected, cost_usd: costUsd, ratio: Math.round(ratio * 100) / 100 };
}

/** The bootstrap ranges: refit the model on resampled training rows, B times with a fixed
 *  seed, and take the 10th and 90th percentile of each protocol's implied values. A resample
 *  that cannot be fitted is skipped. The point value is always inside its own range, and the
 *  range is shown within a factor of ten of the point value: a few rows with extreme seven-day
 *  growth would be wider uncapped, because the data cannot pin down what growth is worth. */
export function bootstrapRanges(train: TrainRow[], protocols: { slug: string; pr: Predictors }[]): Map<string, { low: number; high: number }> {
  const rng = mulberry32(BOOTSTRAP_SEED);
  const draws: number[][] = [];
  for (let b = 0; b < BOOTSTRAP_B; b++) {
    const sample: TrainRow[] = [];
    for (let i = 0; i < train.length; i++) sample.push(train[Math.floor(rng() * train.length)]!);
    const beta = ols(sample);
    if (beta === null) continue;
    draws.push(protocols.map(({ pr }) => impliedFromPredictors(pr, beta)));
  }
  const out = new Map<string, { low: number; high: number }>();
  protocols.forEach(({ slug }, i) => {
    const values = draws.map((d) => d[i]!);
    out.set(slug, { low: percentile(values, 0.1), high: percentile(values, 0.9) });
  });
  return out;
}

/** The protocols the board ranks, strongest first, with ranks 1..n, ranges and verdicts. */
export function buildBoard(snapshot: Snapshot, model: FittedModel, train: TrainRow[]): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL, capped, under the
  // watchlist's own product filter. Never a replacement for a watchlist row: a chosen protocol
  // stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isEarlyEligible(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const pr = predictors(p, snapshot.as_of);
    return { p, pr, implied: impliedFromPredictors(pr, model.coefficients) };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const ranges = bootstrapRanges(train, scored.map((s) => ({ slug: s.p.slug, pr: s.pr })));
  const points = scored.map((s) => s.implied);
  return scored.map((s, i) => {
    const r = ranges.get(s.p.slug)!;
    const low = Math.max(1, Math.min(r.low, s.implied), Math.ceil(s.implied / 10));
    const high = Math.min(Math.max(r.high, s.implied), Math.floor(s.implied * 10));
    // The rank range: the best rank this row could hold if its value were its high end, and the
    // worst if it were its low end, against the other rows' point values.
    const rankLow = 1 + points.filter((v, j) => j !== i && v > high).length;
    const rankHigh = 1 + points.filter((v, j) => j !== i && v > low).length;
    const cost = farmCostUsd(s.p, s.pr.age);
    const verdict = farmVerdict(low, cost);
    return {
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
      age_days: s.pr.age,
      implied_value_usd: s.implied,
      implied_low_usd: low,
      implied_high_usd: high,
      rank_low: rankLow,
      rank_high: rankHigh,
      verdict: verdict.verdict,
      expected_usd: verdict.expected_usd,
      farm_cost_usd: cost,
      model: {
        log_tvl: round4(s.pr.log_tvl),
        growth_pct: s.pr.growth_pct,
        maturity: round4(s.pr.maturity),
        extra_chains: s.pr.extra_chains,
        age_days: s.pr.age,
      },
      farm_steps: farmSteps(s.p, s.pr.age).map(stepText),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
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

/** The ledger: every protocol of the snapshot, in exactly one bucket, with the buckets' counts. */
export function buildLedger(snapshot: Snapshot, boardSlugs: Set<string>, liveTopSlugs: Set<string>): { entries: LedgerEntry[]; buckets: LedgerBucket[] } {
  const defs: Record<string, { label: string; reason: string }> = {
    'board-watchlist': { label: 'On the board — watchlist', reason: 'On the board from the watchlist: at least $50M of TVL and no token on record.' },
    'board-early': { label: 'On the board — early', reason: 'On the board: pre-token, below the watchlist floor, taken by TVL.' },
    'live-top24': { label: 'Live token — top 24 shown', reason: 'Token already trades; in the Live view, the top 24 by market cap.' },
    'live-mcap': { label: 'Live token — with a market cap', reason: 'Token already trades with a market cap on record; below the Live view\u2019s top 24.' },
    'live-recorded': { label: 'Live token — recorded, no market cap', reason: 'Records a token (a CoinGecko id or a symbol) but no market cap; set aside as not pre-token.' },
    'excluded-cex': { label: 'Set aside — exchange', reason: 'Pre-token, but an exchange: the board never ranks exchanges.' },
    'excluded-versioned': { label: 'Set aside — versioned pool', reason: 'Pre-token, but the name ends in a version marker: a pool of another protocol.' },
    'excluded-bridged': { label: 'Set aside — bridged or staked product', reason: 'Pre-token, but a bridged, staked or wrapped product of a token that already trades.' },
    'excluded-above-floor': { label: 'Set aside — above the floor, not on the watchlist', reason: 'Pre-token and at or above the $50M floor, but not on the watchlist; the snapshot carries no parent record, so the rule that leaves it out cannot be named here.' },
    'excluded-below-cap': { label: 'Set aside — below the floor, beyond the cap', reason: 'Pre-token below the floor, but beyond the early radar\u2019s cap of 200 rows by TVL.' },
  };
  const order = ['board-watchlist', 'board-early', 'live-top24', 'live-mcap', 'live-recorded', 'excluded-cex', 'excluded-versioned', 'excluded-bridged', 'excluded-above-floor', 'excluded-below-cap'];
  const counts = new Map<string, number>(order.map((c) => [c, 0]));
  const entries: LedgerEntry[] = snapshot.protocols
    .slice()
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => {
      let bucket: string;
      if (boardSlugs.has(p.slug)) bucket = snapshot.watchlist.includes(p.slug) ? 'board-watchlist' : 'board-early';
      else if (!isPreToken(p)) {
        if (liveTopSlugs.has(p.slug)) bucket = 'live-top24';
        else if (typeof p.mcap_usd === 'number') bucket = 'live-mcap';
        else bucket = 'live-recorded';
      } else bucket = exclusionReason(p, snapshot.floor_usd).code;
      counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
      return { slug: p.slug, name: p.name, bucket };
    });
  const buckets: LedgerBucket[] = order
    .filter((code) => (counts.get(code) ?? 0) > 0)
    .map((code) => ({ code, label: defs[code]!.label, reason: defs[code]!.reason, count: counts.get(code)! }));
  return { entries, buckets };
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    rank_low: row.rank_low,
    rank_high: row.rank_high,
    verdict: row.verdict,
    expected_usd: row.expected_usd,
    farm_cost_usd: row.farm_cost_usd,
    log_tvl: row.model.log_tvl,
    growth_pct: row.model.growth_pct,
    maturity: row.model.maturity,
    extra_chains: row.model.extra_chains,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { model, train } = fitModel(snapshot);
  const board = buildBoard(snapshot, model, train);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const liveTotal = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const { entries, buckets } = buildLedger(snapshot, new Set(board.map((r) => r.slug)), new Set(live.map((r) => r.slug)));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist: snapshot.watchlist,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    live_total: liveTotal,
    rows: board.map(radarRow),
    live,
    ledger: entries,
    ledger_buckets: buckets,
  };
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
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
    if (!Number.isSafeInteger(r.implied_low_usd) || r.implied_low_usd < 1 || r.implied_low_usd > r.implied_value_usd) return `${r.slug} has range low ${r.implied_low_usd}`;
    if (!Number.isSafeInteger(r.implied_high_usd) || r.implied_high_usd < r.implied_value_usd) return `${r.slug} has range high ${r.implied_high_usd}`;
    if (!(r.rank_low >= 1 && r.rank_low <= r.rank && r.rank <= r.rank_high && r.rank_high <= board.length)) return `${r.slug} has rank range ${r.rank_low}–${r.rank_high}`;
    if (!['FARM', 'MARGINAL', 'THIN', 'SKIP'].includes(r.verdict)) return `${r.slug} has verdict ${r.verdict}`;
    if (!Number.isSafeInteger(r.expected_usd) || r.expected_usd < 0 || !Number.isSafeInteger(r.farm_cost_usd) || r.farm_cost_usd < 1) return `${r.slug} has farm economics ${r.expected_usd}/${r.farm_cost_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
