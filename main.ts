// token-radar-01 official program.
//
// The sealed runner starts this file as `node main.ts`, with the frozen data at
// /input/snapshot.json and a writable /output. Outside the runner:
//   mkdir -p out
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input tests/fixtures/snapshot.json
//
// All output is derived from the snapshot at run time. No network request,
// clock value, random source or environment-dependent ordering reaches the
// board or dossier, so two clean runs must produce identical bytes.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function argument(name: string, fallback: string): string {
  const direct = process.argv.indexOf(`--${name}`);
  if (direct >= 0 && direct + 1 < process.argv.length) return process.argv[direct + 1]!;
  const prefixed = process.argv.find((value) => value.startsWith(`--${name}=`));
  return prefixed === undefined ? fallback : prefixed.slice(name.length + 3);
}

function copyRegularFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    copied.push(name);
  }
  return copied;
}

const inputArgument = argument('input', '/input');
const snapshotPath = inputArgument.endsWith('.json')
  ? inputArgument
  : join(inputArgument, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(
    `token radar: no snapshot at ${snapshotPath}; pass --input <json|directory>\n`,
  );
  process.exit(2);
}

const outputDirectory = argument('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: generated board would fail the gate: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outputDirectory, { recursive: true });
writeFileSync(join(outputDirectory, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDirectory, 'data.js'), dataScript(radar));

const dashboardNames = copyRegularFiles(join(here, 'dashboard'), join(outputDirectory, 'dashboard'));
const screenshotNames = copyRegularFiles(
  join(here, 'screenshots'),
  join(outputDirectory, 'screenshots'),
);
if (dashboardNames.length === 0) {
  process.stderr.write('token radar: dashboard/ is empty\n');
  process.exit(1);
}
if (screenshotNames.length < 3 || screenshotNames.length > 4) {
  process.stderr.write(
    `token radar: screenshots/ holds ${screenshotNames.length} files; the gate requires 3 or 4\n`,
  );
  process.exit(1);
}
for (const name of screenshotNames) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: invalid image name\n`);
    process.exit(1);
  }
}

// buildDossier is the kit's byte-for-byte scorer copy. It must be written last,
// after dashboard/ and screenshots/ exist, so the dossier can hash both trees.
writeFileSync(
  join(outputDirectory, 'dossier.json'),
  buildDossier(outputDirectory, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: DASHBOARD_CAPS,
  }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols read; ` +
    `${snapshot.watchlist.length} watchlist rows covered; ` +
    `${board.length} launch candidates ranked ` +
    `(${radar.early_size} outside the watchlist)\n`,
);
process.stdout.write(
  `token radar: wrote board.json, data.js, ${dashboardNames.length} dashboard files, ` +
    `${screenshotNames.length} screenshots and dossier.json to ${outputDirectory}\n`,
);
