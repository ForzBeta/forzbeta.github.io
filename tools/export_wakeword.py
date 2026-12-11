# =============================================================================
# export_wakeword.py — Prepara la demo "wake word en el navegador" de NEO.
#
# Lee del repo de NEO:
#   firmware/models/modelo_float.tflite        pesos float32 del clasificador
#   firmware/src/audio/mel_filterbank.h        mel(257x40) + Hann(400) + DCT(40x40)
#   firmware/dataset/<clase>/*.wav             clips reales (16 kHz, 1.5 s)
#
# Y escribe en el sitio:
#   assets/wakeword/model.json, weights.bin, filterbank.bin
#   assets/wakeword/clips/*.wav
#   assets/wakeword/reference.json             huella de features + scores (fixture)
#
# Comprueba que su propia referencia (numpy) reproduce el intérprete TFLite antes
# de escribir nada; si no coincide, falla.
#
# Uso: python tools/export_wakeword.py [--probe] [--neck 4.0]
# =============================================================================

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import wave

import numpy as np

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
NEO = os.path.abspath(os.path.join(os.path.dirname(SITE), "neo"))
FW = os.path.join(NEO, "firmware")

SR = 16000
FRAME_LEN, FRAME_STEP, FFT_LEN = 400, 160, 512
N_MEL, N_COEF, N_FRAMES = 40, 40, 148
N_SAMPLES = 24000
C0_FLOOR = -40.0

# Clips publicados: nombre en el sitio -> (carpeta, archivo, etiqueta)
CLIPS = [
    ("hola-1.wav", "hola_neo", "0001.wav"),
    ("hola-2.wav", "hola_neo", "0002.wav"),
    ("hola-3.wav", "hola_neo", "0003.wav"),
    ("similar-1.wav", "neg_similares", None),
    ("similar-2.wav", "neg_similares", None),
    ("silencio-1.wav", "silencio", None),
]


# ── 1. Matrices desde el header de C ──────────────────────────────────────────
def parse_header(path: str):
    txt = open(path, encoding="utf-8", errors="replace").read()

    def block(name: str) -> np.ndarray:
        i = txt.index(name)
        j = txt.index("};", i)
        nums = re.findall(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?f", txt[i:j])
        return np.array([float(x[:-1]) for x in nums], dtype=np.float32)

    mel = block("g_mel_w[257][40]").reshape(257, 40)
    hann = block("g_hann_win[400]")
    dct = block("g_dct_m[40][40]").reshape(40, 40)
    assert hann.size == 400 and dct.size == 1600 and mel.size == 257 * 40
    return mel, hann, dct


# ── 2. Referencia TF (lo que se usó en entrenamiento) ─────────────────────────
def features_tf(audio: np.ndarray, mel: np.ndarray, dct: np.ndarray) -> np.ndarray:
    """MFCC + normalizar_c0, replicando train_model.py con las matrices del firmware."""
    import tensorflow as tf

    t = tf.constant(audio, dtype=tf.float32)
    stft = tf.signal.stft(t, frame_length=FRAME_LEN, frame_step=FRAME_STEP, fft_length=FFT_LEN)
    mag = tf.abs(stft).numpy()                       # (148, 257)
    logmel = np.log(mag @ mel + 1e-6)                # (148, 40)
    mfcc = logmel @ dct.T                            # (148, 40)

    out = mfcc.astype(np.float32).copy()
    pad = out[:, 0] - out[:, 0].max() <= C0_FLOOR
    out[:, 0] = np.maximum(out[:, 0] - out[:, 0].max(), C0_FLOOR)
    if not pad.all():
        out[~pad, 1:] -= out[~pad, 1:].mean(axis=0)
        out[pad, 1:] = 0.0
    return out


# ── 3. Referencia numpy del grafo (independiente de TFLite) ───────────────────
def conv2d_same(x, w, b):
    """x: [H,W,Cin] · w: [3,3,Cin,Cout] · padding same, stride 1."""
    H, W, _ = x.shape
    xp = np.pad(x, ((1, 1), (1, 1), (0, 0)))
    out = np.zeros((H, W, w.shape[3]), dtype=np.float32)
    for i in range(3):
        for j in range(3):
            out += xp[i:i + H, j:j + W] @ w[i, j]
    return out + b


def pool2(x):
    """MaxPool 2x2 stride 2, padding valid (descarta la fila/columna impar)."""
    H, Wd = x.shape[0] // 2 * 2, x.shape[1] // 2 * 2
    x = x[:H, :Wd]
    return x.reshape(H // 2, 2, Wd // 2, 2, x.shape[2]).max(axis=(1, 3))


def ref_forward(feats, W):
    x = feats[:, :, None]
    x = np.maximum(conv2d_same(x, W["c1"], W["b1"]), 0)
    x = pool2(x)
    x = np.maximum(conv2d_same(x, W["c2"], W["b2"]), 0)
    x = pool2(x)
    x = np.maximum(conv2d_same(x, W["c3"], W["b3"]), 0)
    x = pool2(x)
    x = x.mean(axis=(0, 1))
    x = np.maximum(x @ W["d1"] + W["b4"], 0)
    z = x @ W["d2"] + W["b5"]
    e = np.exp(z - z.max())
    return (e / e.sum()).astype(np.float32)


# ── 4. Utilidades ─────────────────────────────────────────────────────────────
def read_wav(path: str) -> np.ndarray:
    with wave.open(path, "rb") as w:
        assert w.getnchannels() == 1 and w.getframerate() == SR and w.getsampwidth() == 2
        data = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    if data.size < N_SAMPLES:
        data = np.concatenate([data, np.zeros(N_SAMPLES - data.size, dtype=np.int16)])
    return data[:N_SAMPLES].astype(np.float32) / 32768.0, data[:N_SAMPLES]


def sha(arr: np.ndarray) -> str:
    return hashlib.sha256(np.ascontiguousarray(arr, dtype="<f4").tobytes()).hexdigest()


def pick(folder: str, name: str | None):
    d = os.path.join(FW, "dataset", folder)
    if name:
        return os.path.join(d, name)
    files = sorted(f for f in os.listdir(d) if f.endswith(".wav"))
    h1 = [f for f in files if f.startswith("h1")]
    return os.path.join(d, (h1 or files)[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true", help="solo imprime scores de los clips")
    ap.add_argument("--out", default=os.path.join(SITE, "assets", "wakeword"))
    args = ap.parse_args()

    print("[1/5] Matrices del firmware")
    mel, hann, dct = parse_header(os.path.join(FW, "src", "audio", "mel_filterbank.h"))
    print(f"      mel {mel.shape} · hann {hann.shape} · dct {dct.shape}")

    print("[2/5] Modelo float32")
    import tensorflow as tf
    interp = tf.lite.Interpreter(model_path=os.path.join(FW, "models", "modelo_float.tflite"))
    interp.allocate_tensors()

    def ten(i):
        return np.array(interp.get_tensor(i), dtype=np.float32)

    # TFLite guarda Conv2D como [Cout, kh, kw, Cin] y FC como [Cout, Cin]:
    # se transpone aquí a la forma que usa el forward (kh,kw,Cin,Cout) y (Cin,Cout).
    W = {"c1": ten(10).transpose(1, 2, 3, 0), "b1": ten(11),
         "c2": ten(6).transpose(1, 2, 3, 0), "b2": ten(3),
         "c3": ten(5).transpose(1, 2, 3, 0), "b3": ten(2),
         "d1": ten(8).T, "b4": ten(1),
         "d2": ten(7).T, "b5": ten(4)}
    print(f"      conv {W['c1'].shape} {W['c2'].shape} {W['c3'].shape} · dense {W['d1'].shape} {W['d2'].shape}")

    print("[3/5] Features y scores de referencia")
    results = []
    for out_name, folder, name in CLIPS:
        path = pick(folder, name)
        audio, pcm = read_wav(path)
        feats = features_tf(audio, mel, dct)

        interp.set_tensor(interp.get_input_details()[0]["index"], feats[None, :, :, None])
        interp.invoke()
        scores = interp.get_tensor(interp.get_output_details()[0]["index"])[0]

        ref = ref_forward(feats, W)
        d = float(np.max(np.abs(scores - ref)))
        results.append({
            "file": out_name,
            "src": os.path.relpath(path, NEO).replace("\\", "/"),
            "label": "hola_neo" if folder == "hola_neo" else ("silencio" if folder == "silencio" else "desconocido"),
            "scores": [round(float(s), 6) for s in scores],
            "featuresSha": sha(feats),
            "pcmSha": hashlib.sha256(pcm.astype("<i2").tobytes()).hexdigest(),
            "path": path,
            "worst": d,
        })
        print(f"      {out_name:14s} p(hola_neo)={scores[0]:.4f}  "
              f"argmax={['hola_neo','desconocido','silencio'][int(np.argmax(scores))]:12s} |Δref|={d:.2e}")

    if args.probe:
        return 0

    worst = max(r["worst"] for r in results)
    print(f"      peor |Δ| numpy vs TFLite: {worst:.2e}")
    if worst > 1e-4:
        print("      [FATAL] la referencia numpy no reproduce el modelo")
        return 1

    print("[4/5] Escribiendo pesos y filterbank")
    out = args.out
    os.makedirs(os.path.join(out, "clips"), exist_ok=True)

    order = ["c1", "b1", "c2", "b2", "c3", "b3", "d1", "b4", "d2", "b5"]
    blob, tensors = b"", []
    for k in order:
        a = np.ascontiguousarray(W[k], dtype="<f4")
        tensors.append({"name": k, "shape": list(a.shape), "offset": len(blob) // 4, "count": int(a.size)})
        blob += a.tobytes()
    open(os.path.join(out, "weights.bin"), "wb").write(blob)

    fb = np.concatenate([mel.ravel(), hann.ravel(), dct.ravel()]).astype("<f4")
    open(os.path.join(out, "filterbank.bin"), "wb").write(fb.tobytes())

    model_json = {
        "input": {"frames": N_FRAMES, "coeffs": N_COEF, "samples": N_SAMPLES,
                  "sampleRate": SR, "frameLength": FRAME_LEN, "frameStep": FRAME_STEP,
                  "fftLength": FFT_LEN, "melBins": N_MEL, "c0Floor": C0_FLOOR},
        "labels": ["hola_neo", "desconocido", "silencio"],
        "threshold": 0.7618,
        "tensors": tensors,
        "params": int(sum(t["count"] for t in tensors)),
        "weightsBytes": len(blob),
    }
    json.dump(model_json, open(os.path.join(out, "model.json"), "w", newline="\n"), indent=2)

    print("[5/5] Copiando clips y fixture")
    for r in results:
        shutil.copyfile(r["path"], os.path.join(out, "clips", r["file"]))
        r.pop("path")
        r.pop("featuresSha", None)   # el hash exacto no es alcanzable desde JS (float64)
    ref_json = {"clips": results}
    json.dump(ref_json, open(os.path.join(out, "reference.json"), "w", newline="\n"), indent=1)

    # Features del primer clip como binario float32, para el test de paridad en Node
    first = os.path.join(out, "clips", results[0]["file"])
    ref_feats = features_tf(read_wav(first)[0], mel, dct)
    ref_feats.astype("<f4").tofile(os.path.join(HERE, "wakeword_features_ref.bin"))
    print(f"      {len(results)} clips · weights {len(blob)/1024:.1f} KB · "
          f"filterbank {len(fb.tobytes())/1024:.1f} KB · fixture features 23.1 KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
