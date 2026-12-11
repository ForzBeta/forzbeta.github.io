/*
 * wakeword-model.js — clasificador de wake word de NEO en JS puro.
 *
 * El grafo del modelo float32 (modelo_float.tflite), tal cual:
 *   [148,40,1] → Conv2D 3×3 ×8 + ReLU → MaxPool2
 *              → Conv2D 3×3 ×16 + ReLU → MaxPool2
 *              → Conv2D 3×3 ×32 + ReLU → MaxPool2
 *              → GlobalAveragePool → Dense 32 + ReLU → Dense 3 → Softmax
 *
 * TFLite guarda las convoluciones como [Cout,kh,kw,Cin]; el exportador las
 * transpone a [kh,kw,Cin,Cout] y las escribem en weights.bin en ese orden.
 *
 * Sin TensorFlow.js: ~90 líneas de bucles. La paridad con TFLite se comprueba
 * en tools/test_wakeword_demo.mjs contra las predicciones guardadas.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WakewordModel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function build(meta, weightsBuffer) {
    var t = {};
    meta.tensors.forEach(function (spec) {
      t[spec.name] = new Float32Array(weightsBuffer, spec.offset * 4, spec.count);
    });

    var H0 = meta.input.frames, W0 = meta.input.coeffs;
    var spec = {};
    meta.tensors.forEach(function (s) { spec[s.name] = s; });
    var n1 = spec.c1.shape[3], n2 = spec.c2.shape[3], n3 = spec.c3.shape[3];
    var d1in = spec.d1.shape[0], d1out = spec.d1.shape[1];
    var d2in = spec.d2.shape[0], d2out = spec.d2.shape[1];

    var a1 = new Float32Array(H0 * W0 * n1);
    var p1 = new Float32Array((H0 >> 1) * (W0 >> 1) * n1);
    var a2 = new Float32Array((H0 >> 1) * (W0 >> 1) * n2);
    var p2 = new Float32Array((H0 >> 2) * (W0 >> 2) * n2);
    var a3 = new Float32Array((H0 >> 2) * (W0 >> 2) * n3);
    var p3 = new Float32Array((H0 >> 3) * (W0 >> 3) * n3);
    var pooled = new Float32Array(d1out);
    var hidden = new Float32Array(d1out);
    var logits = new Float32Array(d2out);

    /* Conv2D 3×3, stride 1, padding same, ReLU fundida. */
    function conv3(src, H, W, cin, k, b, cout, dst) {
      for (var y = 0; y < H; y++) {
        for (var x = 0; x < W; x++) {
          var o = (y * W + x) * cout;
          for (var co = 0; co < cout; co++) dst[o + co] = b[co];
          for (var i = 0; i < 3; i++) {
            var yy = y + i - 1;
            if (yy < 0 || yy >= H) continue;
            for (var j = 0; j < 3; j++) {
              var xx = x + j - 1;
              if (xx < 0 || xx >= W) continue;
              var sbase = (yy * W + xx) * cin;
              var kbase = ((i * 3 + j) * cin) * cout;
              for (var ci = 0; ci < cin; ci++) {
                var v = src[sbase + ci];
                if (v === 0) continue;
                var row = kbase + ci * cout;
                for (var c2 = 0; c2 < cout; c2++) dst[o + c2] += v * k[row + c2];
              }
            }
          }
          for (var c3 = 0; c3 < cout; c3++) if (dst[o + c3] < 0) dst[o + c3] = 0;
        }
      }
    }

    /* MaxPool 2×2 stride 2, valid. */
    function pool2(src, H, W, ch, dst) {
      var oh = H >> 1, ow = W >> 1;
      for (var y = 0; y < oh; y++) {
        for (var x = 0; x < ow; x++) {
          var o = (y * ow + x) * ch;
          var a = ((2 * y) * W + 2 * x) * ch;
          var b2 = ((2 * y) * W + 2 * x + 1) * ch;
          var c = ((2 * y + 1) * W + 2 * x) * ch;
          var d = ((2 * y + 1) * W + 2 * x + 1) * ch;
          for (var k = 0; k < ch; k++) {
            var m = src[a + k];
            if (src[b2 + k] > m) m = src[b2 + k];
            if (src[c + k] > m) m = src[c + k];
            if (src[d + k] > m) m = src[d + k];
            dst[o + k] = m;
          }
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

    /** features: Float32Array(148*40) normalizadas → Float32Array(3) de probabilidades. */
    function predict(features) {
      conv3(features, H0, W0, 1, t.c1, t.b1, n1, a1);
      pool2(a1, H0, W0, n1, p1);

      var h1 = H0 >> 1, w1 = W0 >> 1;
      conv3(p1, h1, w1, n1, t.c2, t.b2, n2, a2);
      pool2(a2, h1, w1, n2, p2);

      var h2 = H0 >> 2, w2 = W0 >> 2;
      conv3(p2, h2, w2, n2, t.c3, t.b3, n3, a3);
      pool2(a3, h2, w2, n3, p3);

      var cells = (H0 >> 3) * (W0 >> 3);
      for (var c = 0; c < n3; c++) {
        var s = 0;
        for (var i = 0; i < cells; i++) s += p3[i * n3 + c];
        pooled[c] = s / cells;
      }

      dense(pooled, d1in, t.d1, t.b4, d1out, hidden);
      for (var h = 0; h < d1out; h++) if (hidden[h] < 0) hidden[h] = 0;
      dense(hidden, d2in, t.d2, t.b5, d2out, logits);

      var max = -Infinity, sum = 0, j;
      for (j = 0; j < d2out; j++) if (logits[j] > max) max = logits[j];
      for (j = 0; j < d2out; j++) sum += (logits[j] = Math.exp(logits[j] - max));
      for (j = 0; j < d2out; j++) logits[j] /= sum;
      return logits;
    }

    return {
      labels: meta.labels,
      threshold: meta.threshold,
      predict: predict,
      argmax: function (p) {
        var best = 0;
        for (var i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
        return best;
      }
    };
  }

  function load(metaUrl, weightsUrl) {
    return Promise.all([
      fetch(metaUrl).then(function (r) { if (!r.ok) throw new Error('model.json ' + r.status); return r.json(); }),
      fetch(weightsUrl).then(function (r) { if (!r.ok) throw new Error('weights.bin ' + r.status); return r.arrayBuffer(); })
    ]).then(function (res) { return build(res[0], res[1]); });
  }

  return { build: build, load: load };
});
