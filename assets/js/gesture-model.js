/*
 * gesture-model.js — forward pass del clasificador de gestos (MPU6050) en JS puro.
 *
 * El grafo es exactamente el que corre en el ESP32-S3 con TFLite Micro:
 *   (100, 6) -> Conv1D 32 k5 same -> ReLU -> MaxPool 2
 *            -> Conv1D 64 k3 same -> ReLU -> MaxPool 2
 *            -> Flatten -> Dense 64 -> ReLU -> Dense 5 -> Softmax
 *
 * Los pesos salen de gesture_model_float32.tflite (float32, sin cuantizar) vía
 * tools/export_gesture_demo.py, que además verifica paridad 1e-7 con Keras.
 * No usa TensorFlow.js ni ningún runtime de ML: ~120 líneas de bucles.
 *
 * API:
 *   GestureModel.build(meta, weightsBuffer) -> model
 *   GestureModel.load(modelUrl, weightsUrl)  -> Promise<model>
 *   model.predict(rawFloat32Array600)        -> Float32Array(5) de probabilidades
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GestureModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPS = 1e-8;

  function build(meta, buffer) {
    var T = meta.input.window;          // 100
    var C = meta.input.axes;            // 6
    var mean = new Float32Array(meta.norm.mean);
    var std = new Float32Array(meta.norm.std);
    var t = {};
    meta.tensors.forEach(function (spec) {
      t[spec.name] = new Float32Array(buffer, spec.offset * 4, spec.count);
    });

    var c1 = { k: t['conv1/k'], b: t['conv1/b'], cin: C, cout: 32 };
    var c2 = { k: t['conv2/k'], b: t['conv2/b'], cin: 32, cout: 64 };
    var d1 = { k: t['dense1/k'], b: t['dense1/b'], in: 1600, out: 64 };
    var d2 = { k: t['dense2/k'], b: t['dense2/b'], in: 64, out: 5 };

    // Buffers reutilizados entre ventanas (una predicción a la vez)
    var x = new Float32Array(T * C);
    var h1 = new Float32Array(T * c1.cout);
    var p1 = new Float32Array((T >> 1) * c1.cout);
    var h2 = new Float32Array((T >> 1) * c2.cout);
    var p2 = new Float32Array((T >> 2) * c2.cout);
    var f = new Float32Array(d1.in);
    var h3 = new Float32Array(d1.out);
    var out = new Float32Array(d2.out);

    /* conv1d 'same', stride 1: salida[t, co] = sum_{k,ci} x[t + k - pad, ci] * w[k, ci, co] */
    function conv1d(src, srcT, cin, k, w, b, cout, dst) {
      var pad = (k - 1) >> 1;           // k impar: padding simétrico
      for (var t = 0; t < srcT; t++) {
        var base = t * cout;
        for (var co = 0; co < cout; co++) dst[base + co] = b[co];
        for (var i = 0; i < k; i++) {
          var ti = t + i - pad;
          if (ti < 0 || ti >= srcT) continue;
          var sbase = ti * cin;
          var wbase = i * cin * cout;
          for (var ci = 0; ci < cin; ci++) {
            var v = src[sbase + ci];
            if (v === 0) continue;
            var wrow = wbase + ci * cout;
            for (var co2 = 0; co2 < cout; co2++) dst[base + co2] += v * w[wrow + co2];
          }
        }
      }
    }

    function relu(a) { for (var i = 0; i < a.length; i++) if (a[i] < 0) a[i] = 0; }

    function maxpool2(src, srcT, ch, dst) {
      var outT = srcT >> 1;
      for (var t = 0; t < outT; t++) {
        var a = (2 * t) * ch, b2 = (2 * t + 1) * ch, o = t * ch;
        for (var c = 0; c < ch; c++) {
          var v = src[a + c], w = src[b2 + c];
          dst[o + c] = v > w ? v : w;
        }
      }
    }

    function dense(src, n, w, b, m, dst) {
      for (var o = 0; o < m; o++) dst[o] = b[o];
      for (var i = 0; i < n; i++) {
        var v = src[i];
        if (v === 0) continue;
        var row = i * m;
        for (var o2 = 0; o2 < m; o2++) dst[o2] += v * w[row + o2];
      }
    }

    function predict(raw) {
      var i, c;
      for (i = 0; i < T; i++) {
        for (c = 0; c < C; c++) {
          x[i * C + c] = (raw[i * C + c] - mean[c]) / (std[c] + EPS);
        }
      }

      conv1d(x, T, C, 5, c1.k, c1.b, c1.cout, h1);
      relu(h1);
      maxpool2(h1, T, c1.cout, p1);

      conv1d(p1, T >> 1, c1.cout, 3, c2.k, c2.b, c2.cout, h2);
      relu(h2);
      maxpool2(h2, T >> 1, c2.cout, p2);

      for (i = 0; i < f.length; i++) f[i] = p2[i];

      dense(f, d1.in, d1.k, d1.b, d1.out, h3);
      relu(h3);
      dense(h3, d1.out, d2.k, d2.b, d2.out, out);

      var max = -Infinity;
      for (i = 0; i < out.length; i++) if (out[i] > max) max = out[i];
      var sum = 0;
      for (i = 0; i < out.length; i++) sum += (out[i] = Math.exp(out[i] - max));
      for (i = 0; i < out.length; i++) out[i] /= sum;
      return out;
    }

    return {
      meta: meta,
      labels: meta.labels,
      predict: predict,
      /** índice de la clase ganadora */
      argmax: function (p) {
        var best = 0;
        for (var i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
        return best;
      }
    };
  }

  function load(modelUrl, weightsUrl) {
    return Promise.all([
      fetch(modelUrl).then(function (r) {
        if (!r.ok) throw new Error('model.json HTTP ' + r.status);
        return r.json();
      }),
      fetch(weightsUrl).then(function (r) {
        if (!r.ok) throw new Error('weights.bin HTTP ' + r.status);
        return r.arrayBuffer();
      })
    ]).then(function (res) {
      return build(res[0], res[1]);
    });
  }

  return { build: build, load: load };
});
