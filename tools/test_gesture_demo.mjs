// Paridad del forward pass en JS contra las predicciones de Keras.
//   node tools/test_gesture_demo.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const site = dirname(here);
const assets = join(site, 'assets', 'demo', 'gesture');

const GestureModel = require(join(site, 'assets', 'js', 'gesture-model.js'));

const meta = JSON.parse(readFileSync(join(assets, 'model.json'), 'utf8'));
const weights = readFileSync(join(assets, 'weights.bin'));
const replay = JSON.parse(readFileSync(join(assets, 'replay.json'), 'utf8'));
const windows = readFileSync(join(assets, 'replay.bin'));
const reference = JSON.parse(readFileSync(join(here, 'gesture_demo_reference.json'), 'utf8'));

// Buffers alineados (buffer.buffer puede tener byteOffset)
const wBuf = weights.buffer.slice(weights.byteOffset, weights.byteOffset + weights.byteLength);
const model = GestureModel.build(meta, wBuf);

const rBuf = windows.buffer.slice(windows.byteOffset, windows.byteOffset + windows.byteLength);

const T = meta.input.window, C = meta.input.axes;
const stride = T * C * 4;
const f32 = new Float32Array(rBuf);

let maxDiff = 0, wrongArgmax = 0, correct = 0;
const t0 = performance.now();

for (let i = 0; i < replay.count; i++) {
  const raw = f32.subarray(i * T * C, (i + 1) * T * C);
  const p = Array.from(model.predict(raw));
  const ref = reference[i].p;

  for (let k = 0; k < p.length; k++) maxDiff = Math.max(maxDiff, Math.abs(p[k] - ref[k]));

  const pred = meta.labels[model.argmax(p)];
  const refPred = meta.labels[ref.indexOf(Math.max(...ref))];
  if (pred !== refPred) wrongArgmax++;
  if (pred === replay.windows[i].label) correct++;
  if (pred !== replay.windows[i].label) {
    console.log(`  miss #${i} ${replay.windows[i].src}: real ${replay.windows[i].label} -> ${pred}`);
  }
}

const ms = (performance.now() - t0) / replay.count;

console.log(`ventanas          : ${replay.count} (${stride * replay.count} bytes)`);
console.log(`max |Δp| vs Keras : ${maxDiff.toExponential(2)}`);
console.log(`argmax distinto   : ${wrongArgmax}`);
console.log(`aciertos          : ${correct}/${replay.count}`);
console.log(`tiempo medio      : ${ms.toFixed(2)} ms/ventana`);

const ok = maxDiff < 1e-4 && wrongArgmax === 0;
console.log(ok ? 'PARIDAD OK' : 'PARIDAD FALLIDA');
process.exit(ok ? 0 : 1);
