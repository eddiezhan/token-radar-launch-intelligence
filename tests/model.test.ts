import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  boardIssue,
  buildBoard,
  buildRadar,
  categoryComps,
  dataScript,
  MODEL,
  parseSnapshot,
  type Snapshot,
} from '../lib/model.ts';

const fixturePath = new URL('./fixtures/snapshot.json', import.meta.url);
const snapshot = parseSnapshot(readFileSync(fixturePath, 'utf8'));
const board = buildBoard(snapshot);
const dashboardScript = readFileSync(new URL('../dashboard/app.js', import.meta.url), 'utf8');

test('watchlist is covered exactly from the snapshot', () => {
  const slugs = new Set(board.map((row) => row.slug));
  for (const slug of snapshot.watchlist) assert.ok(slugs.has(slug), `missing ${slug}`);
  assert.equal(snapshot.watchlist.length, 40);
  assert.equal(boardIssue(board, snapshot), null);
});

test('the board has enough early rows but stays curated', () => {
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((row) => !watchlist.has(row.slug));
  assert.equal(board.length, 160);
  assert.equal(early.length, 120);
  assert.ok(early.filter((row) => row.tvl_usd < snapshot.floor_usd).length >= 60);
  for (const row of board) {
    assert.equal(row.mcap_usd, null);
    assert.equal(row.gecko_id, null);
    assert.equal(row.symbol, null);
  }
});

test('top-level age is populated for the dashboard and follows the snapshot date', () => {
  const row = board.find((candidate) => candidate.slug === 'steakhouse-financial');
  assert.ok(row);
  assert.equal(row.age_days, 543);
  assert.equal(row.age_days, row.model.age_days);
  const unknown = board.find((candidate) => candidate.slug === 'lightning-network');
  assert.ok(unknown);
  assert.equal(unknown.age_days, null);
});

test('obvious wrapped, staked, bridged and versioned products stay out of early rows', () => {
  const watchlist = new Set(snapshot.watchlist);
  const names = board
    .filter((row) => !watchlist.has(row.slug))
    .map((row) => row.name);
  assert.equal(names.some((name) => /\b(wrapped|staked|staking)\b/i.test(name)), false);
  assert.equal(names.some((name) => /\b(bridge|gateway)\b/i.test(name)), false);
  assert.equal(names.some((name) => /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/.test(name)), false);
});

test('farm steps satisfy the sealed gate and contain cost and time', () => {
  for (const row of board) {
    assert.ok(row.farm_steps.length >= 3 && row.farm_steps.length <= 12);
    for (const step of row.farm_steps) {
      assert.ok(step.trim().length >= 20 && step.trim().length <= 600, `${row.slug}: ${step.length}`);
      assert.match(step, /Cost:/i);
      assert.match(step, /Time:|weekly|days/i);
    }
  }
});

test('ranking is purely value-driven and does not special-case protocol names', () => {
  const renamed: Snapshot = {
    ...snapshot,
    protocols: snapshot.protocols.map((protocol) => ({
      ...protocol,
      name: `Renamed ${protocol.name}`,
    })),
  };
  const renamedBoard = buildBoard(renamed);
  assert.deepEqual(
    board.map((row) => [row.slug, row.implied_value_usd, row.signal_score]),
    renamedBoard.map((row) => [row.slug, row.implied_value_usd, row.signal_score]),
  );
});

test('dashboard growth formula keeps seven-day percentages on the same scale as the model', () => {
  assert.match(
    dashboardScript,
    /clamp\(7d, .*\) \/ 100 × /,
    'the method panel must divide percentage growth by 100 before applying its weight',
  );
});

test('signal score remains a percentage for extreme but valid snapshots', () => {
  const targetSlug = snapshot.watchlist[0]!;
  const bestCategory = Object.entries(MODEL.category_multiple)
    .sort((left, right) => right[1] - left[1])[0]![0];
  const extreme: Snapshot = {
    ...snapshot,
    protocols: snapshot.protocols.map((protocol) =>
      protocol.slug === targetSlug
        ? {
            ...protocol,
            category: bestCategory,
            chains: Array.from({ length: 11 }, (_, index) => `chain-${index}`),
            tvl_usd: 100_000_000_000,
            change_7d: 80,
            listed_at: '2000-01-01',
          }
        : protocol,
    ),
  };
  const row = buildBoard(extreme).find((candidate) => candidate.slug === targetSlug);
  assert.ok(row);
  assert.equal(row.signal_score, 100);
});

test('output data is deterministic', () => {
  const first = buildRadar(snapshot);
  const second = buildRadar(snapshot);
  assert.equal(
    JSON.stringify({ rows: first.board }),
    JSON.stringify({ rows: second.board }),
  );
  assert.equal(dataScript(first.radar), dataScript(second.radar));
  assert.equal(first.radar.watchlist_size, 40);
  assert.equal(first.radar.board_size, 160);
});

test('category multiples are anchored to live peer comps from the snapshot', () => {
  const comps = categoryComps(snapshot);
  assert.ok(comps.global > 0 && comps.global < 2);
  for (const row of board) {
    assert.ok(row.model.comp_multiple >= MODEL.comp_floor);
    assert.ok(row.model.comp_multiple <= MODEL.comp_cap);
    assert.ok(row.model.category_multiple >= MODEL.comp_floor);
    assert.ok(row.model.category_multiple <= MODEL.comp_cap);
    assert.equal(row.peers.length, Math.min(4, row.model.comp_peers));
    for (const peer of row.peers) assert.ok(peer.ratio > 0 && peer.mcap_usd > 0);
  }
  const withPeers = board.filter((row) => row.model.comp_peers > 0);
  assert.ok(withPeers.length > 0, 'rows in categories with live peers carry comps');
});

test('every row carries confidence, an ordered value band and a rationale', () => {
  for (const row of board) {
    assert.ok(row.confidence >= 5 && row.confidence <= 97);
    assert.ok(row.value_low_usd < row.implied_value_usd);
    assert.ok(row.value_high_usd > row.implied_value_usd);
    assert.ok(row.rationale.length > 60 && row.rationale.includes('implied launch pool'));
    assert.ok(row.farm_plan.capital_usd > 0 && row.farm_plan.hold_days >= 30);
    assert.equal(row.farm_steps.length, 7);
    assert.match(row.farm_steps[0]!, /^\[Verify\]/);
    assert.match(row.farm_steps[5]!, /^\[At launch\]/);
  }
});

test('radar summary aggregates match the board', () => {
  const { radar } = buildRadar(snapshot);
  assert.equal(radar.total_implied_usd, board.reduce((sum, row) => sum + row.implied_value_usd, 0));
  assert.equal(radar.category_summary.reduce((sum, c) => sum + c.count, 0), board.length);
  assert.ok(radar.chain_summary.length > 0 && radar.chain_summary.length <= 12);
  assert.ok(radar.global_comp_multiple > 0);
});
