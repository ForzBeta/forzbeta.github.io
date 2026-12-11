// Paridad de la demo de wake word: MFCC y modelo en JS contra la referencia
// generada por tools/export_wakeword.py (TF + intérprete TFLite).
//   node tools/test_wakeword_demo.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const site = dirname(here);
const base = join(site, 'assets', 'wakeword');

const Mfcc = require(join(site, 'assets', 'js', 'wakeword-mfcc.js'));
const Model = require(join(site, 'assets', 'js', 'wakeword-model.js'));

const meta = JSON.parse(readFileSync(join(base, 'model.json'), 'utf8'));
const weights = readFileSync(join(base, 'weights.bin'));
const filterbank = readFileSync(join(base, 'filterbank.bin'));
const reference = JSON.parse(readFileSync(join(base, 'reference.json'), 'utf8'));
const refFeatures = new Float32Array(
  readFileSync(join(here, 'wakeword_features_ref.bin')).buffer.slice(0)
);

const wbuf = weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength);
const fbuf = filterbank.buffer.slice(filterbank.byteOffset, filterbank.byteOffset + filterbank.byteLength);

const mfcc = Mfcc.build(fbuf);
const model = Model.build(meta, wbuf);

const N = meta.input.frames * meta.input.coeffs;
let featDiff = 0, scoreDiff = 0, wrong = 0, msFeat = 0, msModel = 0;

for (let i = 0; i < reference.clips.length; i++) {
  const clip = reference.clips[i];
  const wav = readFileSync(join(base, 'clips', clip.file));
  const parsed = Mfcc.parseWav(wav);
  if (parsed.pcm.length !== meta.input.samples) throw new Error(`${clip.file}: ${parsed.pcm.length} samples`);

  let t0 = performance.now();
  const feats = mfcc.extract(parsed.pcm);
  msFeat += performance.now() - t0;

  if (i === 0) {
    for (let k = 0; k < N; k++) featDiff = Math.max(featDiff, Math.abs(feats[k] - refFeatures[k]));
  }

  t0 = performance.now();
  const p = Array.from(model.predict(feats));
  msModel += performance.now() - t0;

  for (let k = 0; k < p.length; k++) scoreDiff = Math.max(scoreDiff, Math.abs(p[k] - clip.scores[k]));

  const pred = meta.labels[model.argmax(p)];
  if (pred !== clip.label) { wrong++; console.log(`  fallo ${clip.file}: ${clip.label} -> ${pred}`); }
  console.log(`  ${clip.file.padEnd(14)} p(hola_neo)=${p[0].toFixed(4)}  ${pred}`);
}

const n = reference.clips.length;
console.log(`\nmax |Δ features| : ${featDiff.toExponential(2)}`);
console.log(`max |Δ score|    : ${scoreDiff.toExponential(2)}`);
console.log(`etiquetas mal    : ${wrong}/${n}`);
console.log(`tiempo           : ${(msFeat / n).toFixed(1)} ms MFCC + ${(msModel / n).toFixed(1)} ms modelo`);

const ok = featDiff < 1e-3 && scoreDiff < 1e-4 && wrong === 0;
console.log(ok ? 'PARIDAD OK' : 'PARIDAD FALLIDA');
process.exit(ok ? 0 : 1);
