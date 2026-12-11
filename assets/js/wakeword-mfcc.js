/*
 * wakeword-mfcc.js — MFCC de NEO en JS puro.
 *
 * Réplica de firmware/src/audio/mfcc.cpp + la normalización por clip de
 * tools/train_model.py (c0 relativo con piso −40 y CMN en c1..):
 *
 *   PCM int16 16 kHz → Hann(400) → zero-pad 512 → FFT 512 → |X| (257)
 *   → banco mel 40 (matriz del firmware) → log(·+1e-6) → DCT-II ortonormal
 *   → c0/CMN → 148 × 40 floats
 *
 * Las matrices (mel 257×40, Hann 400, DCT 40×40) se cargan del binario que
 * genera tools/export_wakeword.py a partir de mel_filterbank.h, así que no
 * hay constantes duplicadas: son las mismas que corre el ESP32.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WakewordMfcc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var N_MEL = 40, N_COEF = 40, FRAME_LEN = 400, FRAME_STEP = 160,
      FFT_LEN = 512, N_BINS = FFT_LEN / 2 + 1, N_FRAMES = 148, C0_FLOOR = -40.0;

  function build(filterbankBuffer) {
    var f32 = new Float32Array(filterbankBuffer);
    var mel = f32.subarray(0, N_BINS * N_MEL);
    var hann = f32.subarray(N_BINS * N_MEL, N_BINS * N_MEL + FRAME_LEN);
    var dct = f32.subarray(N_BINS * N_MEL + FRAME_LEN, N_BINS * N_MEL + FRAME_LEN + N_MEL * N_MEL);

    var re = new Float32Array(FFT_LEN);
    var im = new Float32Array(FFT_LEN);
    var mag = new Float32Array(N_BINS);
    var logmel = new Float32Array(N_MEL);
    var out = new Float32Array(N_FRAMES * N_COEF);

    function fft() {
      var N = FFT_LEN, i, j, bit, len, half, k, t;
      for (i = 1, j = 0; i < N; i++) {
        bit = N >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
          t = re[i]; re[i] = re[j]; re[j] = t;
          t = im[i]; im[i] = im[j]; im[j] = t;
        }
      }
      for (len = 2; len <= N; len <<= 1) {
        var ang = -6.283185307179586 / len;
        var wr = Math.cos(ang), wi = Math.sin(ang);
        half = len >> 1;
        for (i = 0; i < N; i += len) {
          var ur = 1, ui = 0;
          for (k = 0; k < half; k++) {
            var evr = re[i + k], evi = im[i + k];
            var odr = re[i + k + half], odi = im[i + k + half];
            var tr = odr * ur - odi * ui;
            var ti = odr * ui + odi * ur;
            re[i + k] = evr + tr;
            im[i + k] = evi + ti;
            re[i + k + half] = evr - tr;
            im[i + k + half] = evi - ti;
            var nu = ur * wr - ui * wi;
            ui = ur * wi + ui * wr;
            ur = nu;
          }
        }
      }
    }

    /** pcm: Int16Array de al menos 24000 muestras → Float32Array(148*40) crudo. */
    function features(pcm) {
      var frames = 0, f, n, k, m;
      for (f = 0; f < N_FRAMES; f++) {
        var off = f * FRAME_STEP;
        if (off + FRAME_LEN > pcm.length) break;
        for (n = 0; n < FRAME_LEN; n++) {
          re[n] = (pcm[off + n] / 32768) * hann[n];
        }
        for (n = FRAME_LEN; n < FFT_LEN; n++) re[n] = 0;
        for (n = 0; n < FFT_LEN; n++) im[n] = 0;

        fft();

        for (k = 0; k < N_BINS; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);

        for (m = 0; m < N_MEL; m++) logmel[m] = 0;
        for (k = 0; k < N_BINS; k++) {
          var v = mag[k];
          if (v === 0) continue;
          var base = k * N_MEL;
          for (m = 0; m < N_MEL; m++) logmel[m] += v * mel[base + m];
        }
        for (m = 0; m < N_MEL; m++) logmel[m] = Math.log(logmel[m] + 1e-6);

        var o = f * N_COEF;
        for (k = 0; k < N_COEF; k++) {
          var acc = 0, dbase = k * N_MEL;
          for (m = 0; m < N_MEL; m++) acc += logmel[m] * dct[dbase + m];
          out[o + k] = acc;
        }
        frames++;
      }
      return { data: out, frames: frames };
    }

    /**
     * Normalización por clip (normalizar_c0 en train_model.py):
     *  - c0 pasa a ser relativo al frame más fuerte, con piso −40;
     *  - los frames por debajo del piso se tratan como relleno;
     *  - a c1.. se les resta su media sobre los frames con audio (CMN).
     */
    function normalise(feat, frames) {
      var f, k, c0max = -1e30;
      for (f = 0; f < frames; f++) if (feat[f * N_COEF] > c0max) c0max = feat[f * N_COEF];

      var media = new Float64Array(N_COEF);
      var nAudio = 0, pad = new Uint8Array(N_FRAMES);

      for (f = 0; f < N_FRAMES; f++) {
        var o = f * N_COEF;
        var isPad = f >= frames || (feat[o] - c0max <= C0_FLOOR);
        pad[f] = isPad ? 1 : 0;
        if (isPad) {
          feat[o] = C0_FLOOR;
          for (k = 1; k < N_COEF; k++) feat[o + k] = 0;
        } else {
          feat[o] = feat[o] - c0max;
          for (k = 1; k < N_COEF; k++) media[k] += feat[o + k];
          nAudio++;
        }
      }
      if (nAudio > 0) {
        for (k = 1; k < N_COEF; k++) media[k] /= nAudio;
        for (f = 0; f < N_FRAMES; f++) {
          if (pad[f]) continue;
          var o2 = f * N_COEF;
          for (k = 1; k < N_COEF; k++) feat[o2 + k] -= media[k];
        }
      }
      return feat;
    }

    /** Atajo: PCM int16 → features normalizadas listas para el modelo. */
    function extract(pcm) {
      var r = features(pcm);
      return normalise(r.data, r.frames);
    }

    return { extract: extract, features: features, normalise: normalise, N_FRAMES: N_FRAMES, N_COEF: N_COEF };
  }

  /** WAV PCM 16-bit mono → Int16Array (lanza si el formato no es el esperado). */
  function parseWav(input) {
    // Acepta ArrayBuffer (fetch) o cualquier vista (Buffer de Node).
    var buffer = input instanceof ArrayBuffer
      ? input
      : input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    var dv = new DataView(buffer);
    function tag(off) {
      return String.fromCharCode(dv.getUint8(off), dv.getUint8(off + 1), dv.getUint8(off + 2), dv.getUint8(off + 3));
    }
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV');
    var pos = 12, fmt = null, dataOff = -1, dataLen = 0;
    while (pos + 8 <= dv.byteLength) {
      var id = tag(pos), size = dv.getUint32(pos + 4, true), body = pos + 8;
      if (id === 'fmt ') fmt = { format: dv.getUint16(body, true), channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
      else if (id === 'data') { dataOff = body; dataLen = size; }
      pos = body + size + (size & 1);
    }
    if (!fmt || dataOff < 0) throw new Error('WAV without fmt/data');
    if (fmt.format !== 1 || fmt.bits !== 16 || fmt.channels !== 1) throw new Error('expected PCM16 mono, got ' + JSON.stringify(fmt));
    var n = Math.min(dataLen, dv.byteLength - dataOff) >> 1;
    var pcm = new Int16Array(n);
    for (var i = 0; i < n; i++) pcm[i] = dv.getInt16(dataOff + i * 2, true);
    return { pcm: pcm, rate: fmt.rate };
  }

  return { build: build, parseWav: parseWav, N_FRAMES: N_FRAMES, N_COEF: N_COEF };
});
