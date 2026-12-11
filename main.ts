// Token Radar's entrypoint (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores
// every pre-token protocol with the model in lib/model.ts, writes the ranked board to
// /output/board.json, and copies this repository's dashboard/ to /output. The screenshots are
// stored in the repository as base64 text (screenshots/*.png.b64) because the repo holds text;
// this program decodes them back into real PNGs in /output/screenshots. Last, it writes
// /output/dossier.json, the summary the judge reads, with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html, dashboard/app.css
// and dashboard/app.js read /output/data.js, which this program writes from the same board. The page
// recomputes every row's implied value from the snapshot figures, so the screenshots and the code agree.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// The program is deterministic: two runs on the same snapshot write the same bytes.

import { Buffer } from 'node:buffer';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));

/**
 * Write the screenshots into `to`: every `*.png.b64` in the repo is base64-decoded into
 * the real PNG it names, and any plain image file already there is copied as-is.
 * As a fallback, plain PNG/JPEG files sitting at the repository root are copied too
 * (handy when the images were uploaded to the repo root from a phone).
 * Returns the output image names. The gate and the dossier read these decoded PNGs.
 */
function writeScreenshots(from: string, to: string): string[] {
  mkdirSync(to, { recursive: true });
  const shots: string[] = [];
  // The screenshots/ folder may not exist at all (phone uploads go to the
  // repo root instead); that must not skip the root fallback below.
  if (existsSync(from)) {
    const names = readdirSync(from);
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const path = join(from, name);
      if (!statSync(path).isFile()) continue;
      if (name.endsWith('.b64')) {
        const outName = name.slice(0, -4);
        writeFileSync(join(to, outName), Buffer.from(readFileSync(path, 'utf8').replace(/\s+/g, ''), 'base64'));
        shots.push(outName);
      } else if (!names.includes(`${name}.b64`)) {
        // A plain image is copied only when no base64 twin of it exists.
        copyFileSync(path, join(to, name));
        shots.push(name);
      }
    }
  }
  // Fallback: plain images uploaded to the repository root.
  for (const name of readdirSync(here)) {
    if (name.startsWith('.')) continue;
    if (!/\.(png|jpe?g)$/i.test(name)) continue;
    if (shots.includes(name)) continue;
    const path = join(here, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    shots.push(name);
  }
  // Phone uploads get random names (IMG-...WA....jpg), so alphabetical order
  // is not the intended order, and the dossier takes the first screenshot by
  // name as the cover. An optional screenshots-order.txt at the repo root
  // pins it: one file name per line, board first, then detail, then
  // filtered. Each listed file is renamed in the output to `<n>-<name>` so
  // name order is the intended order. Names not listed keep their name.
  const orderFile = join(here, 'screenshots-order.txt');
  if (existsSync(orderFile)) {
    const wanted = readFileSync(orderFile, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < wanted.length; i++) {
      const name = wanted[i]!;
      const at = shots.indexOf(name);
      if (at < 0) continue;
      const outName = `${i + 1}-${name}`;
      renameSync(join(to, name), join(to, outName));
      shots[at] = outName;
    }
  }
  return shots;
}

const shots = writeScreenshots(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: ${radar.model.version} fitted on ${radar.model.training_n} live-token protocols: R2 ${radar.model.r2}, leave-one-out median error ${radar.model.loo_median_pct}%, walk-forward ${radar.model.walk_forward.map((f) => `${f.median_pct}%`).join('/')}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
