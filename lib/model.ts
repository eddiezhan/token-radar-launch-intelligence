// token-radar-01：一份冻结 snapshot 进去，一份可复核的发射雷达出来。
//
// 这个模型只使用 snapshot 自带的数据：TVL、7 日变化、首次收录日期、链数量、
// 类别，以及已经发币的同类协议的市值/TVL 中位数（comps）。类别倍数不再是
// 纯手工常数，而是先验表与同类已上市协议真实倍数的几何混合，样本越少越向
// 全局中位数收缩。没有协议名白名单。watchlist 全部保留；watchlist 之外再选
// 120 个没有代币记录的协议，让读者能看到地板线以下的早期项目。每行还带
// 置信度、估值区间、一句可复核的排名理由和结构化 farm 计划。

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
  comp_weight: number;
  comp_shrink_k: number;
  comp_floor: number;
  comp_cap: number;
  category_multiple: Record<string, number>;
}

export const MODEL: LaunchModel = {
  version: 'launch-lens-3',
  early_rows: 120,
  growth_weight: 0.32,
  growth_floor: -40,
  growth_cap: 80,
  maturity_floor: 0.72,
  maturity_range: 0.28,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_breadth_weight: 0.012,
  comp_weight: 0.65,
  comp_shrink_k: 4,
  comp_floor: 0.05,
  comp_cap: 1.8,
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

export interface PeerComp {
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  ratio: number;
}

export interface FarmPlan {
  capital_usd: number;
  fee_budget_usd: number;
  hold_days: number;
  weekly_minutes: number;
  cadence: string;
  exit_trigger: string;
}

export interface ScoreBreakdown {
  tvl_usd: number;
  category_multiple: number;
  prior_multiple: number;
  comp_multiple: number;
  comp_peers: number;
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
  value_low_usd: number;
  value_high_usd: number;
  confidence: number;
  confidence_label: 'High' | 'Medium' | 'Low';
  rationale: string;
  peers: PeerComp[];
  model: ScoreBreakdown;
  farm_plan: FarmPlan;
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
  total_implied_usd: number;
  prime_count: number;
  global_comp_multiple: number;
  category_summary: { category: string; count: number; total_implied_usd: number; median_signal: number }[];
  chain_summary: { chain: string; count: number; total_implied_usd: number }[];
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

export interface CategoryComp {
  multiple: number;
  peers: number;
  top_peers: PeerComp[];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/**
 * 同类已上市协议的市值/TVL 中位数。只用 snapshot 内 mcap 与 TVL 都记录、
 * TVL 不低于 500 万美元的协议；类别样本越少，越向全局中位数收缩。
 */
export function categoryComps(
  snapshot: Snapshot,
  model: LaunchModel = MODEL,
): { byCategory: Map<string, CategoryComp>; global: number } {
  const ratios = new Map<string, { ratio: number; peer: PeerComp }[]>();
  const all: number[] = [];
  for (const protocol of snapshot.protocols) {
    if (protocol.mcap_usd === null || protocol.mcap_usd <= 0) continue;
    if (protocol.tvl_usd < 5_000_000 || protocol.category === 'CEX') continue;
    const ratio = protocol.mcap_usd / protocol.tvl_usd;
    if (!Number.isFinite(ratio) || ratio <= 0) continue;
    const key = protocol.category ?? '';
    const list = ratios.get(key) ?? [];
    list.push({
      ratio,
      peer: { name: protocol.name, mcap_usd: protocol.mcap_usd, tvl_usd: protocol.tvl_usd, ratio: round4(ratio) },
    });
    ratios.set(key, list);
    all.push(ratio);
  }
  const global = clamp(all.length > 0 ? median(all) : 0.84, model.comp_floor, model.comp_cap);
  const byCategory = new Map<string, CategoryComp>();
  for (const [key, list] of ratios) {
    const weight = list.length / (list.length + model.comp_shrink_k);
    const shrunk = Math.exp(weight * Math.log(median(list.map((item) => item.ratio))) + (1 - weight) * Math.log(global));
    byCategory.set(key, {
      multiple: round4(clamp(shrunk, model.comp_floor, model.comp_cap)),
      peers: list.length,
      top_peers: [...list]
        .sort((a, b) => b.peer.mcap_usd - a.peer.mcap_usd)
        .slice(0, 4)
        .map((item) => item.peer),
    });
  }
  return { byCategory, global: round4(global) };
}

function blendedMultiple(prior: number, comp: number, model: LaunchModel): number {
  const blended = Math.exp(model.comp_weight * Math.log(comp) + (1 - model.comp_weight) * Math.log(prior));
  return clamp(blended, model.comp_floor, model.comp_cap);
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
  comp: CategoryComp,
): { implied: number; category: number; prior: number; growth: number; maturity: number; chains: number; age: number | null; ageUsed: number; growthPct: number } {
  const age = ageDays(asOf, protocol.listed_at);
  const prior = categoryMultiple(protocol, model);
  const category = blendedMultiple(prior, comp.multiple, model);
  const growth = growthMultiplier(protocol, model);
  const maturity = maturityMultiplier(age, model);
  const chains = chainMultiplier(protocol, model);
  const raw = protocol.tvl_usd * category * growth * maturity * chains;
  // 四舍五入到千美元，避免虚假精度；仍保证正常数据的值互不相同。
  const implied = clamp(Math.round(raw / 1_000) * 1_000, 1, MAX_IMPLIED_USD);
  return {
    implied,
    category,
    prior,
    growth,
    maturity,
    chains,
    age,
    ageUsed: age ?? model.unknown_age_days,
    growthPct: growthPct(protocol, model),
  };
}

function candidatePrior(protocol: SnapshotProtocol, asOf: string, model: LaunchModel, comp: CategoryComp): number {
  const score = impliedValue(protocol, asOf, model, comp);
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

/** 结构化 farm 计划摘要：资金、费用预算、持有期、节奏与退出触发。 */
export function farmPlan(protocol: SnapshotProtocol, age: number | null): FarmPlan {
  const capital = capitalFor(protocol);
  return {
    capital_usd: capital,
    fee_budget_usd: capital >= 175 ? 10 : capital >= 100 ? 6 : 4,
    hold_days: holdDaysFor(age),
    weekly_minutes: 20,
    cadence: 'one meaningful action every 7 to 10 days',
    exit_trigger: 'TVL down more than 20% in a week, custody or chain change, or an official token announcement',
  };
}

const usd = (value: number): string =>
  value >= 1_000_000_000
    ? `$${(value / 1_000_000_000).toFixed(2)}B`
    : value >= 1_000_000
      ? `$${(value / 1_000_000).toFixed(1)}M`
      : `$${Math.round(value / 1_000)}k`;

/** 置信度只看数据完整度：同类样本数、年龄是否已知、增长是否极端、TVL 规模。 */
export function confidenceOf(
  protocol: SnapshotProtocol,
  score: ReturnType<typeof impliedValue>,
  comp: CategoryComp,
): number {
  let points = 30;
  points += Math.min(30, comp.peers * 5);
  points += score.age === null ? 0 : 15;
  points += protocol.change_7d === null ? 0 : Math.abs(protocol.change_7d) > 40 ? 3 : 10;
  points += protocol.tvl_usd >= 100_000_000 ? 15 : protocol.tvl_usd >= 25_000_000 ? 10 : 5;
  return clamp(Math.round(points), 5, 97);
}

/** 一句可复核的排名理由，全部数字来自 snapshot 与模型因子。 */
export function rationaleOf(
  protocol: SnapshotProtocol,
  score: ReturnType<typeof impliedValue>,
  comp: CategoryComp,
  implied: number,
): string {
  const ageText =
    score.age === null
      ? 'no listing date on record'
      : `${(score.age / 365.25).toFixed(1)} years recorded with no token`;
  const growthText =
    protocol.change_7d === null
      ? '7-day TVL change unreported'
      : `7-day TVL ${protocol.change_7d >= 0 ? '+' : ''}${protocol.change_7d.toFixed(1)}%`;
  const compText =
    comp.peers > 0
      ? `${comp.peers} live ${protocol.category ?? 'peer'} comp${comp.peers === 1 ? '' : 's'} ${comp.peers === 1 ? 'trades' : 'trade'} at a shrunk median ${comp.multiple.toFixed(2)}x TVL`
      : `no live ${protocol.category ?? 'category'} comps, so the global median ${comp.multiple.toFixed(2)}x applies`;
  return `${usd(protocol.tvl_usd)} TVL, ${ageText}, ${growthText}; ${compText}. Blended ${score.category.toFixed(2)}x category multiple gives a ${usd(implied)} implied launch pool.`;
}

/** 每行七步：分阶段、带成本与时间、含退出与发币后动作；只由 snapshot 字段推导。 */
export function farmSteps(protocol: SnapshotProtocol, age: number | null): string[] {
  const chain = primaryChain(protocol);
  const plan = farmPlan(protocol, age);
  const capital = plan.capital_usd;
  const gas = plan.fee_budget_usd;
  const action = categoryAction(protocol, capital, chain);
  return [
    boundedStep(
      `[Verify] Open ${protocol.name}'s canonical app and docs on ${chain}; confirm the category, the official domain, and that no token is announced. Bookmark only official links. Cost: $0. Time: 10 minutes.`,
    ),
    boundedStep(
      `[Set up] Create a fresh wallet for this farm, store the recovery phrase offline, and fund only $${capital} plus about $${gas} for fees. Never reuse a wallet that holds your savings. Cost: $${capital + gas}. Time: 15 minutes.`,
    ),
    boundedStep(
      `[Position] ${action} Keep the position small enough to exit in one transaction. Cost: about $${gas} of fees plus the $${capital} position. Time: 20 minutes.`,
    ),
    boundedStep(
      `[Maintain] Repeat one meaningful deposit, borrow, swap, vote or repayment every 7 to 10 days for at least ${plan.hold_days} days. Vary amounts and timing; do not wash-trade in loops. Cost: $2 to $5 weekly. Time: 10 minutes weekly.`,
    ),
    boundedStep(
      `[Review] Each week check TVL, the status page and governance or points announcements. Stop adding funds and prepare to exit if TVL falls more than 20% in a week or custody, chain or terms change. Cost: no transaction fee. Time: 10 minutes weekly.`,
    ),
    boundedStep(
      `[At launch] If a token is announced, verify the claim only in official docs, check eligibility from your own log, and never pay a claim fee or sign an unlimited approval. Cost: $0 to verify. Time: 15 minutes.`,
    ),
    boundedStep(
      `[Log] Keep wallet, dates, amounts and transaction hashes in one log from day one; it is your proof if a snapshot or points dispute happens. Cost: $0. Time: 5 minutes weekly.`,
    ),
  ];
}

function sortBySlug(a: SnapshotProtocol, b: SnapshotProtocol): number {
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/** 所有行按同一模型打分，watchlist 全覆盖，watchlist 外补足早期候选。 */
export function buildBoard(snapshot: Snapshot, model: LaunchModel = MODEL): BoardRow[] {
  const comps = categoryComps(snapshot, model);
  const compOf = (protocol: SnapshotProtocol): CategoryComp =>
    comps.byCategory.get(protocol.category ?? '') ?? {
      multiple: comps.global,
      peers: 0,
      top_peers: [],
    };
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
        candidatePrior(b, snapshot.as_of, model, compOf(b)) - candidatePrior(a, snapshot.as_of, model, compOf(a)) ||
        b.tvl_usd - a.tvl_usd ||
        sortBySlug(a, b),
    )
    .slice(0, model.early_rows);
  for (const protocol of early) chosen.set(protocol.slug, protocol);

  return [...chosen.values()]
    .map((protocol) => {
      const comp = compOf(protocol);
      const score = impliedValue(protocol, snapshot.as_of, model, comp);
      const signal = signalScore(protocol, score, model);
      return {
        protocol,
        score,
        signal,
        comp,
        segment: watchlist.has(protocol.slug) ? ('watchlist' as const) : ('early' as const),
      };
    })
    .sort((a, b) => b.score.implied - a.score.implied || sortBySlug(a.protocol, b.protocol))
    .map(({ protocol, score, signal, comp, segment }, position) => {
      const confidence = confidenceOf(protocol, score, comp);
      const spread = 0.55 - (confidence / 100) * 0.35;
      return {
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
      value_low_usd: Math.max(1_000, Math.round((score.implied * (1 - spread)) / 1_000) * 1_000),
      value_high_usd: Math.round((score.implied * (1 + spread)) / 1_000) * 1_000,
      confidence,
      confidence_label: confidence >= 70 ? 'High' : confidence >= 50 ? 'Medium' : 'Low',
      rationale: rationaleOf(protocol, score, comp, score.implied),
      peers: comp.top_peers,
      model: {
        tvl_usd: protocol.tvl_usd,
        category_multiple: round4(score.category),
        prior_multiple: round4(score.prior),
        comp_multiple: comp.multiple,
        comp_peers: comp.peers,
        growth_pct: score.growthPct,
        growth_multiplier: round4(score.growth),
        age_days: score.age,
        age_used_days: score.ageUsed,
        maturity_multiplier: round4(score.maturity),
        chain_multiplier: round4(score.chains),
      },
      farm_plan: farmPlan(protocol, score.age),
      farm_steps: farmSteps(protocol, score.age),
      };
    });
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
  const medianImplied =
    values.length % 2 === 0
      ? Math.round((values[middle - 1]! + values[middle]!) / 2)
      : values[middle]!;
  const live = liveRows(snapshot);
  const comps = categoryComps(snapshot, model);
  const byCategory = new Map<string, BoardRow[]>();
  const byChain = new Map<string, { count: number; total: number }>();
  for (const row of board) {
    const key = row.category ?? 'Other';
    byCategory.set(key, [...(byCategory.get(key) ?? []), row]);
    for (const chain of row.chains) {
      const entry = byChain.get(chain) ?? { count: 0, total: 0 };
      entry.count += 1;
      entry.total += row.implied_value_usd;
      byChain.set(chain, entry);
    }
  }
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
      median_implied_usd: medianImplied,
      total_implied_usd: board.reduce((sum, row) => sum + row.implied_value_usd, 0),
      prime_count: board.filter((row) => row.conviction === 'Prime').length,
      global_comp_multiple: comps.global,
      category_summary: [...byCategory.entries()]
        .map(([category, rows]) => ({
          category,
          count: rows.length,
          total_implied_usd: rows.reduce((sum, row) => sum + row.implied_value_usd, 0),
          median_signal: median(rows.map((row) => row.signal_score)),
        }))
        .sort((a, b) => b.total_implied_usd - a.total_implied_usd),
      chain_summary: [...byChain.entries()]
        .map(([chain, entry]) => ({ chain, count: entry.count, total_implied_usd: entry.total }))
        .sort((a, b) => b.count - a.count || b.total_implied_usd - a.total_implied_usd)
        .slice(0, 12),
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
