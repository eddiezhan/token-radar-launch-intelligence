// token-radar-01：一份冻结 snapshot 进去，一份可复核的发射雷达出来。
//
// 这个模型只使用 snapshot 自带的 TVL、7 日变化、首次收录日期、链数量和类别。
// 没有协议名白名单，也没有手工指定某个项目“更值得发币”。watchlist 全部保留；
// watchlist 之外再选 120 个没有代币记录的协议，让读者能看到地板线以下的早期项目。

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface LaunchModel {
  version: string;
  early_rows: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_breadth_weight: number;
  category_multiple: Record<string, number>;
}

export const MODEL: LaunchModel = {
  version: 'launch-lens-2',
  early_rows: 120,
  growth_weight: 0.32,
  growth_floor: -40,
  growth_cap: 80,
  maturity_floor: 0.72,
  maturity_range: 0.28,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_breadth_weight: 0.012,
  category_multiple: {
    'Chain': 1.65,
    'Payments': 1.18,
    'RWA': 1.12,
    'Lending': 1.05,
    'Uncollateralized Lending': 1.02,
    'CDP': 1.02,
    'Dexs': 1.0,
    'Derivatives': 0.98,
    'Interest Rate Derivatives': 0.96,
    'Prediction Market': 0.95,
    'Yield': 0.92,
    'Yield Aggregator': 0.9,
    'Basis Trading': 0.9,
    'CeDeFi': 0.9,
    'Leveraged Farming': 0.88,
    'Liquidity Manager': 0.86,
    'Onchain Capital Allocator': 0.82,
    'Risk Curators': 0.80,
    'Indexes': 0.86,
    'Farm': 0.78,
    'Governance Incentives': 0.76,
  },
};

export interface ScoreBreakdown {
  tvl_usd: number;
  category_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  age_days: number | null;
  age_used_days: number;
  maturity_multiplier: number;
  chain_multiplier: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: null;
  listed_at: string | null;
  age_days: number | null;
  gecko_id: null;
  symbol: null;
  token_status: 'no-token-record';
  radar_segment: 'watchlist' | 'early';
  signal_score: number;
  conviction: 'Prime' | 'Strong' | 'Watch' | 'Early';
  implied_value_usd: number;
  model: ScoreBreakdown;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: LaunchModel;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  early_below_floor: number;
  eligible_pool_size: number;
  live_size: number;
  top_implied_usd: number;
  median_implied_usd: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const MAX_IMPLIED_USD = 100_000_000_000_000;
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const BRIDGE_WORD = /\b(bridge|gateway)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

// 这些类别代表已有资产或现有链的包装品，不应排在“未来协议代币”雷达里。
const PRODUCT_CATEGORIES = new Set([
  'Anchor BTC',
  'Bridge',
  'Canonical Bridge',
  'CEX',
  'Cross Chain Bridge',
  'Liquid Restaking',
  'Liquid Staking',
  'Restaked BTC',
  'Stablecoin Wrapper',
  'Staking Pool',
]);

const finite = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/** snapshot 日期减去首次收录日期；日期缺失或无效时返回 null。 */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/** 三个字段都为空，才表示 DefiLlama 的记录里没有代币。 */
export function isPreToken(protocol: SnapshotProtocol): boolean {
  return protocol.mcap_usd === null && protocol.gecko_id === null && protocol.symbol === null;
}

/** watchlist 之外，排除明显的桥、质押凭证、包装资产和版本池。 */
export function isLaunchSubject(protocol: SnapshotProtocol): boolean {
  if (!isPreToken(protocol)) return false;
  if (protocol.category !== null && PRODUCT_CATEGORIES.has(protocol.category)) return false;
  if (VERSIONED_NAME.test(protocol.name)) return false;
  if (WRAPPED_WORD.test(protocol.name) || BRIDGE_WORD.test(protocol.name)) return false;
  if (EXCHANGE_PREFIX.test(protocol.name)) return false;
  return true;
}

function categoryMultiple(protocol: SnapshotProtocol, model: LaunchModel): number {
  return model.category_multiple[protocol.category ?? ''] ?? 0.84;
}

function growthPct(protocol: SnapshotProtocol, model: LaunchModel): number {
  return clamp(finite(protocol.change_7d, 0), model.growth_floor, model.growth_cap);
}

function growthMultiplier(protocol: SnapshotProtocol, model: LaunchModel): number {
  return 1 + (growthPct(protocol, model) / 100) * model.growth_weight;
}

function maturityMultiplier(age: number | null, model: LaunchModel): number {
  const used = age ?? model.unknown_age_days;
  const normalized = clamp(used, 0, model.maturity_days) / model.maturity_days;
  return model.maturity_floor + normalized * model.maturity_range;
}

function chainMultiplier(protocol: SnapshotProtocol, model: LaunchModel): number {
  const extraChains = Math.max(0, protocol.chains.length - 1);
  return 1 + Math.min(extraChains, 10) * model.chain_breadth_weight;
}

function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: LaunchModel,
): { implied: number; category: number; growth: number; maturity: number; chains: number; age: number | null; ageUsed: number; growthPct: number } {
  const age = ageDays(asOf, protocol.listed_at);
  const category = categoryMultiple(protocol, model);
  const growth = growthMultiplier(protocol, model);
  const maturity = maturityMultiplier(age, model);
  const chains = chainMultiplier(protocol, model);
  const raw = protocol.tvl_usd * category * growth * maturity * chains;
  // 四舍五入到千美元，避免虚假精度；仍保证正常数据的值互不相同。
  const implied = clamp(Math.round(raw / 1_000) * 1_000, 1, MAX_IMPLIED_USD);
  return {
    implied,
    category,
    growth,
    maturity,
    chains,
    age,
    ageUsed: age ?? model.unknown_age_days,
    growthPct: growthPct(protocol, model),
  };
}

function candidatePrior(protocol: SnapshotProtocol, asOf: string, model: LaunchModel): number {
  const score = impliedValue(protocol, asOf, model);
  const ageBonus = 1 + clamp(score.ageUsed, 0, model.maturity_days) / model.maturity_days;
  return score.implied * ageBonus;
}

function signalScore(protocol: SnapshotProtocol, score: ReturnType<typeof impliedValue>, model: LaunchModel): number {
  const scale = clamp(Math.log10(Math.max(protocol.tvl_usd, 1) / 1_000_000) / 4, 0, 1);
  const growth = clamp((score.growthPct + 20) / 80, 0, 1);
  const age = clamp(score.ageUsed, 0, model.maturity_days) / model.maturity_days;
  const category = clamp((score.category - 0.72) / 0.9, 0, 1);
  // 顶层加分可能把极值组合推到 112；界面把分数表达为百分制，因此统一封顶 100。
  return Math.min(
    100,
    Math.round(12 + 100 * (0.34 * scale + 0.22 * growth + 0.24 * age + 0.20 * category)),
  );
}

function conviction(score: number): BoardRow['conviction'] {
  if (score >= 70) return 'Prime';
  if (score >= 52) return 'Strong';
  if (score >= 38) return 'Watch';
  return 'Early';
}

function primaryChain(protocol: SnapshotProtocol): string {
  return protocol.chains[0] ?? 'its main chain';
}

function capitalFor(protocol: SnapshotProtocol): number {
  if (protocol.tvl_usd >= 1_000_000_000) return 250;
  if (protocol.tvl_usd >= 250_000_000) return 175;
  if (protocol.tvl_usd >= 75_000_000) return 125;
  if (protocol.tvl_usd >= 25_000_000) return 75;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 56;
  if (age < 365) return 42;
  return 35;
}

function categoryAction(protocol: SnapshotProtocol, capital: number, chain: string): string {
  const category = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  if (category.includes('lending')) {
    return `On ${chain}, supply a small USDC position to ${name}, borrow no more than 20% of it, then repay before the campaign snapshot.`;
  }
  if (category.includes('cdp')) {
    return `On ${chain}, open one ${name} vault with conservative collateral and mint only a small share of what the position allows.`;
  }
  if (category.includes('dex')) {
    return `On ${chain}, place a narrow $${capital} stablecoin liquidity position in ${name}'s main pool, then collect or compound fees weekly.`;
  }
  if (category.includes('rwa')) {
    return `On ${chain}, complete only ${name}'s required eligibility checks, deposit the smallest eligible stable asset, and retain the receipt.`;
  }
  if (category.includes('prediction')) {
    return `On ${chain}, fund ${name} with a small amount and make one liquid market position rather than one long-shot bet.`;
  }
  if (category.includes('derivative') || category.includes('perpetual')) {
    return `On ${chain}, deposit $${capital} of USDC margin to ${name}, open a tiny hedge, and keep leverage below 2x.`;
  }
  if (category.includes('curator') || category.includes('allocator')) {
    return `On ${chain}, deposit $${capital} into a transparent ${name} vault, verify its stated asset and fee, and keep the vault shares.`;
  }
  if (category.includes('chain')) {
    return `On ${chain}, use ${name}'s canonical app, swap a small amount through its native venue, and keep all activity on the official chain.`;
  }
  if (category.includes('payment')) {
    return `On ${chain}, send one small official-network transfer through ${name}, then keep a small working balance there for repeated activity.`;
  }
  if (category.includes('yield') || category.includes('basis')) {
    return `On ${chain}, deposit $${capital} into ${name}'s primary vault or pool, verify the underlying asset, and leave a reserve for exits.`;
  }
  return `On ${chain}, use ${name}'s primary app in one small, reversible transaction and keep the confirmation and receipt.`;
}

function boundedStep(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length < 20) return `${trimmed} Cost: $0. Time: 5 minutes.`.slice(0, 600);
  return trimmed.length <= 600 ? trimmed : `${trimmed.slice(0, 596)}...`;
}

/** 每个项目六步，成本与时间写在步骤内；所有内容只由 snapshot 字段推导。 */
export function farmSteps(protocol: SnapshotProtocol, age: number | null): string[] {
  const chain = primaryChain(protocol);
  const capital = capitalFor(protocol);
  const hold = holdDaysFor(age);
  const action = categoryAction(protocol, capital, chain);
  const gas = capital >= 175 ? 10 : capital >= 100 ? 6 : 4;
  return [
    boundedStep(
      `Open ${protocol.name}'s canonical app on ${chain}, confirm the category and that the snapshot records no token, then bookmark the official page. Cost: $0. Time: 10 minutes.`,
    ),
    boundedStep(
      `Create a fresh wallet for this farm, keep the recovery phrase offline, and fund only $${capital} plus about $${gas} for fees. Cost: $${capital + gas}. Time: 15 minutes.`,
    ),
    boundedStep(`${action} Cost: about $${gas} of fees plus the $${capital} position. Time: 20 minutes.`),
    boundedStep(
      `Repeat one meaningful deposit, borrow, swap, vote or repayment every 7 to 10 days for at least ${hold} days, rotating activity instead of looping wash trades. Cost: $2 to $5 weekly. Time: 10 minutes weekly.`,
    ),
    boundedStep(
      `Review TVL and the protocol's own status page each week; stop adding funds if TVL falls more than 20% or the app changes custody or chain. Cost: no transaction fee. Time: 10 minutes weekly.`,
    ),
    boundedStep(
      `Keep wallet, date and transaction receipts in one log. Before any token claim, verify the announcement in official docs and never pay a wallet-draining claim fee. Cost: $0. Time: 5 minutes weekly.`,
    ),
  ];
}

function sortBySlug(a: SnapshotProtocol, b: SnapshotProtocol): number {
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/** 所有行按同一模型打分，watchlist 全覆盖，watchlist 外补足早期候选。 */
export function buildBoard(snapshot: Snapshot, model: LaunchModel = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((protocol) => [protocol.slug, protocol]));
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();

  for (const slug of snapshot.watchlist) {
    const protocol = index.get(slug);
    if (protocol !== undefined) chosen.set(slug, protocol);
  }

  const early = snapshot.protocols
    .filter((protocol) => !watchlist.has(protocol.slug) && isLaunchSubject(protocol))
    .sort(
      (a, b) =>
        candidatePrior(b, snapshot.as_of, model) - candidatePrior(a, snapshot.as_of, model) ||
        b.tvl_usd - a.tvl_usd ||
        sortBySlug(a, b),
    )
    .slice(0, model.early_rows);
  for (const protocol of early) chosen.set(protocol.slug, protocol);

  return [...chosen.values()]
    .map((protocol) => {
      const score = impliedValue(protocol, snapshot.as_of, model);
      const signal = signalScore(protocol, score, model);
      return {
        protocol,
        score,
        signal,
        segment: watchlist.has(protocol.slug) ? ('watchlist' as const) : ('early' as const),
      };
    })
    .sort((a, b) => b.score.implied - a.score.implied || sortBySlug(a.protocol, b.protocol))
    .map(({ protocol, score, signal, segment }, position) => ({
      rank: position + 1,
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      change_7d: protocol.change_7d,
      mcap_usd: null,
      listed_at: protocol.listed_at,
      age_days: score.age,
      gecko_id: null,
      symbol: null,
      token_status: 'no-token-record',
      radar_segment: segment,
      signal_score: signal,
      conviction: conviction(signal),
      implied_value_usd: score.implied,
      model: {
        tvl_usd: protocol.tvl_usd,
        category_multiple: round4(score.category),
        growth_pct: score.growthPct,
        growth_multiplier: round4(score.growth),
        age_days: score.age,
        age_used_days: score.ageUsed,
        maturity_multiplier: round4(score.maturity),
        chain_multiplier: round4(score.chains),
      },
      farm_steps: farmSteps(protocol, score.age),
    }));
}

function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((protocol) => !isPreToken(protocol) && protocol.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || sortBySlug(a, b))
    .slice(0, 18)
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      chains: protocol.chains,
      tvl_usd: protocol.tvl_usd,
      mcap_usd: protocol.mcap_usd,
      change_7d: protocol.change_7d,
    }));
}

export function buildRadar(snapshot: Snapshot, model: LaunchModel = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const watchlist = new Set(snapshot.watchlist);
  const earlyRows = board.filter((row) => !watchlist.has(row.slug));
  const values = board.map((row) => row.implied_value_usd).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median =
    values.length % 2 === 0
      ? Math.round((values[middle - 1]! + values[middle]!) / 2)
      : values[middle]!;
  const live = liveRows(snapshot);
  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model,
      model_version: model.version,
      watchlist_size: snapshot.watchlist.length,
      board_size: board.length,
      early_size: earlyRows.length,
      early_below_floor: earlyRows.filter((row) => row.tvl_usd < snapshot.floor_usd).length,
      eligible_pool_size: snapshot.protocols.filter(isLaunchSubject).length,
      live_size: live.length,
      top_implied_usd: board[0]?.implied_value_usd ?? 0,
      median_implied_usd: median,
      rows: board,
      live,
    },
  };
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not an object');
  }
  const document = raw as Record<string, unknown>;
  if (typeof document.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(document.as_of)) {
    throw new SnapshotError('snapshot.json has no valid as_of date');
  }
  if (typeof document.source !== 'string' || document.source.length === 0) {
    throw new SnapshotError('snapshot.json has no source');
  }
  if (
    typeof document.floor_usd !== 'number' ||
    !Number.isSafeInteger(document.floor_usd) ||
    document.floor_usd <= 0
  ) {
    throw new SnapshotError('snapshot.json has no valid floor_usd');
  }
  if (!Array.isArray(document.protocols)) {
    throw new SnapshotError('snapshot.json has no protocols array');
  }
  if (!Array.isArray(document.watchlist) || document.watchlist.some((slug) => typeof slug !== 'string')) {
    throw new SnapshotError('snapshot.json has no valid watchlist');
  }
  const protocols = document.protocols.map((value, index) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new SnapshotError(`protocol ${index} is not an object`);
    }
    const record = value as Record<string, unknown>;
    if (
      typeof record.slug !== 'string' ||
      typeof record.name !== 'string' ||
      typeof record.tvl_usd !== 'number' ||
      !Number.isFinite(record.tvl_usd)
    ) {
      throw new SnapshotError(`protocol ${index} lacks slug, name or TVL`);
    }
    return {
      slug: record.slug,
      name: record.name,
      category: typeof record.category === 'string' ? record.category : null,
      chains: Array.isArray(record.chains)
        ? record.chains.filter((chain): chain is string => typeof chain === 'string')
        : [],
      tvl_usd: record.tvl_usd,
      change_7d:
        typeof record.change_7d === 'number' && Number.isFinite(record.change_7d)
          ? record.change_7d
          : null,
      mcap_usd:
        typeof record.mcap_usd === 'number' && Number.isFinite(record.mcap_usd)
          ? record.mcap_usd
          : null,
      listed_at: typeof record.listed_at === 'string' ? record.listed_at : null,
      gecko_id: typeof record.gecko_id === 'string' ? record.gecko_id : null,
      symbol: typeof record.symbol === 'string' ? record.symbol : null,
    };
  });
  return {
    as_of: document.as_of,
    source: document.source,
    floor_usd: document.floor_usd,
    protocols,
    watchlist: document.watchlist as string[],
  };
}

/** 和 sealed gate 相同的关键约束，在写文件之前先自行拒绝坏板。 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4_000) return `board has ${board.length} rows`;
  const slugs = new Set<string>();
  const known = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  for (const row of board) {
    if (slugs.has(row.slug)) return `duplicate slug ${row.slug}`;
    slugs.add(row.slug);
    if (!known.has(row.slug)) return `unknown slug ${row.slug}`;
  }
  const missing = snapshot.watchlist.filter((slug) => !slugs.has(slug));
  if (missing.length > 0) return `board misses watchlist slugs ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((row) => row.rank).sort((a, b) => a - b);
  for (let index = 0; index < ranks.length; index++) {
    if (ranks[index] !== index + 1) return `rank ${index + 1} is ${String(ranks[index])}`;
  }
  for (let index = 1; index < board.length; index++) {
    if (board[index]!.implied_value_usd > board[index - 1]!.implied_value_usd) {
      return `rank ${index + 1} has a higher implied value than rank ${index}`;
    }
  }
  if (new Set(board.map((row) => row.implied_value_usd)).size === 1) return 'all implied values are equal';
  for (const row of board) {
    if (row.name.trim().length === 0) return `${row.slug} has an empty name`;
    if (
      !Number.isSafeInteger(row.implied_value_usd) ||
      row.implied_value_usd <= 0 ||
      row.implied_value_usd > MAX_IMPLIED_USD
    ) {
      return `${row.slug} has invalid implied value`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `${row.slug} has ${row.farm_steps.length} farm steps`;
    }
    for (const step of row.farm_steps) {
      const length = step.trim().length;
      if (length < 20 || length > 600) return `${row.slug} has a farm step of ${length} characters`;
    }
  }
  return null;
}
