# =============================================================================
# export_gesture_demo.py — Prepara los activos de la demo de inferencia en
# navegador del sitio (projects/gesture-recognition).
#
# Genera, en <site>/assets/demo/gesture/:
#   model.json   — arquitectura, labels, media/std de normalización y offsets
#   weights.bin  — pesos float32 little-endian en el orden que espera el JS
#   replay.bin   — ventanas reales (100 × 6 float32) del split de test
#   replay.json  — etiqueta real + origen de cada ventana
#
# Y verifica que una implementación numpy independiente reproduce las
# predicciones de Keras (paridad antes de portar a JS).
#
# Uso:
#   python tools/export_gesture_demo.py [--gesture-root RUTA] [--per-class 8]
# =============================================================================

from __future__ import annotations

import argparse
import csv
import json
import os
import struct
import sys

import numpy as np

try:  # consola Windows en cp1252
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

LABELS = ["arriba", "abajo", "izquierda", "derecha", "reposo"]
# LabelEncoder ordena alfabéticamente: ese es el orden real de salida del modelo
# (y el que usa el firmware en GESTURE_NAMES). DISPLAY es el orden humano.
MODEL_LABELS = sorted(LABELS)
DISPLAY_ORDER = [MODEL_LABELS.index(l) for l in LABELS]
WINDOW, AXES = 100, 6

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
DEFAULT_ROOT = os.path.join(os.path.dirname(SITE), "gesture_recognition", "server_python_capture_data")


# ── 1. Datos ───────────────────────────────────────────────────────────────────
def load_windows(root: str):
    xs, ys, rows = [], [], []
    for label in LABELS:
        path = os.path.join(root, f"data_{label}.csv")
        with open(path, newline="") as fh:
            reader = csv.reader(fh)
            header = next(reader)
            n = len(header)
            for i, row in enumerate(reader):
                if not row:
                    continue
                vals = np.asarray(row, dtype=np.float32)
                if vals.size != WINDOW * AXES:
                    raise ValueError(f"{label} fila {i}: {vals.size} columnas (esperaba {n})")
                xs.append(vals.reshape(WINDOW, AXES))
                ys.append(MODEL_LABELS.index(label))
                rows.append((label, i))
    return np.stack(xs), np.asarray(ys, dtype=np.int64), rows


# ── 2. Referencia numpy del grafo (independiente de Keras) ─────────────────────
def conv1d_same(x, w, b):
    """x: [T, Cin] · w: [K, Cin, Cout] (formato Keras). same, stride 1."""
    T, cin = x.shape
    k = w.shape[0]
    total = k - 1
    left = total // 2
    right = total - left
    xp = np.pad(x, ((left, right), (0, 0)))
    out = np.zeros((T, w.shape[2]), dtype=np.float32)
    for i in range(k):
        out += xp[i:i + T] @ w[i]
    return out + b


def maxpool2(x):
    T = (x.shape[0] // 2) * 2
    return x[:T].reshape(T // 2, 2, x.shape[1]).max(axis=1)


def ref_forward(x_raw, W, mean, std):
    """x_raw: [T, 6] sin normalizar → 5 probabilidades."""
    x = (x_raw - mean) / (std + 1e-8)
    x = np.maximum(conv1d_same(x, W["conv1/k"], W["conv1/b"]), 0)
    x = maxpool2(x)
    x = np.maximum(conv1d_same(x, W["conv2/k"], W["conv2/b"]), 0)
    x = maxpool2(x)
    x = x.reshape(-1)
    x = np.maximum(x @ W["dense1/k"] + W["dense1/b"], 0)
    z = x @ W["dense2/k"] + W["dense2/b"]
    e = np.exp(z - z.max())
    return (e / e.sum()).astype(np.float32)


# ── 3. Export ──────────────────────────────────────────────────────────────────
def f32_bytes(arr):
    return np.ascontiguousarray(arr, dtype="<f4").tobytes()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gesture-root", default=DEFAULT_ROOT)
    ap.add_argument("--per-class", type=int, default=8, help="ventanas de test por clase para el replay")
    ap.add_argument("--out", default=os.path.join(SITE, "assets", "demo", "gesture"))
    args = ap.parse_args()

    root = os.path.abspath(args.gesture_root)
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)

    print(f"[1/6] Cargando CSV desde {root}")
    X, y, rows = load_windows(root)
    print(f"      {X.shape[0]} ventanas · {X.shape[1]} muestras × {X.shape[2]} ejes · clases {list(zip(LABELS, np.bincount(y)))}")

    print("[2/6] Cargando modelo Keras")
    import tensorflow as tf  # import lento, sólo aquí
    keras_path = os.path.join(root, "gesture_model.keras")
    model = tf.keras.models.load_model(keras_path, compile=False)
    model.summary()

    # Pesos en orden de aparición; los nombres de capa de Keras 3 no son estables
    W, conv_n, dense_n = {}, 0, 0
    for layer in model.layers:
        if not layer.weights:
            continue
        kernel = bias = None
        for v in layer.weights:
            if v.name.endswith("kernel"):
                kernel = np.asarray(v.numpy(), dtype=np.float32)
            elif v.name.endswith("bias"):
                bias = np.asarray(v.numpy(), dtype=np.float32)
        if kernel is None:
            raise RuntimeError(f"capa {layer.name} sin kernel")
        if kernel.ndim == 3:
            conv_n += 1
            key = f"conv{conv_n}"
        elif kernel.ndim == 2:
            dense_n += 1
            key = f"dense{dense_n}"
        else:
            raise RuntimeError(f"capa {layer.name}: kernel {kernel.shape} no soportada")
        W[f"{key}/k"] = kernel
        if bias is not None:
            W[f"{key}/b"] = bias
    for k, v in W.items():
        print(f"      {k:16s} {v.shape}")

    print("[3/6] Normalización (norm_params.npz = valores con los que se entrenó)")
    from sklearn.model_selection import train_test_split
    idx_tr, idx_te = train_test_split(
        np.arange(len(X)), test_size=0.20, stratify=y, random_state=42
    )

    npz = np.load(os.path.join(root, "norm_params.npz"))
    mean = npz["mean"].reshape(AXES).astype(np.float32)
    std = npz["std"].reshape(AXES).astype(np.float32)
    split_mean = X[idx_tr].mean(axis=(0, 1)).astype(np.float32)
    drift = float(np.max(np.abs(split_mean - mean)) / np.max(np.abs(mean)))
    print(f"      media {np.round(mean, 4).tolist()}")
    print(f"      std   {np.round(std, 4).tolist()}")
    print(f"      deriva del split recomputado vs npz: {drift:.2e} "
          f"({'>' if drift < 1e-3 else '<'} 1e-3; se usan los valores del npz)")

    print("[4/6] Paridad numpy vs Keras")
    Xn = (X - mean) / (std + 1e-8)
    keras_pred = model.predict(Xn, batch_size=128, verbose=0)
    ref_pred = np.stack([ref_forward(X[i], W, mean, std) for i in range(len(X))])
    max_diff = float(np.max(np.abs(keras_pred - ref_pred)))
    ok_pred = keras_pred.argmax(1)
    ref_max = ref_pred.argmax(1)
    agree = float((ok_pred == ref_max).mean())
    acc_all = float((ok_pred == y).mean())
    acc_te = float((ok_pred[idx_te] == y[idx_te]).mean())
    print(f"      max |dp| = {max_diff:.3e} | argmax coincide {agree * 100:.2f}%")
    print(f"      accuracy global {acc_all * 100:.2f}% | holdout {acc_te * 100:.2f}% "
          f"({int((ok_pred[idx_te] == y[idx_te]).sum())}/{len(idx_te)})")
    if max_diff > 1e-4 or not np.array_equal(ok_pred, ref_max):
        print("      [FATAL] la referencia numpy no reproduce el modelo")
        return 1

    print("[5/6] Escribiendo model.json + weights.bin")
    order = [
        ("conv1/k", W["conv1/k"]), ("conv1/b", W["conv1/b"]),
        ("conv2/k", W["conv2/k"]), ("conv2/b", W["conv2/b"]),
        ("dense1/k", W["dense1/k"]), ("dense1/b", W["dense1/b"]),
        ("dense2/k", W["dense2/k"]), ("dense2/b", W["dense2/b"]),
    ]
    blob = b""
    tensors = []
    for name, arr in order:
        tensors.append({
            "name": name,
            "shape": list(arr.shape),
            "offset": len(blob) // 4,
            "count": int(arr.size),
        })
        blob += f32_bytes(arr)
    with open(os.path.join(out, "weights.bin"), "wb") as fh:
        fh.write(blob)

    total_params = int(sum(t["count"] for t in tensors))
    model_json = {
        "labels": MODEL_LABELS,
        "displayOrder": DISPLAY_ORDER,
        "input": {"window": WINDOW, "axes": AXES,
                  "channels": ["ax", "ay", "az", "gx", "gy", "gz"]},
        "norm": {"mean": [float(v) for v in mean],
                 "std": [float(v) for v in std]},
        "tensors": tensors,
        "params": total_params,
        "weightsBytes": len(blob),
        "accuracyHoldout": round(acc_te, 4),
        "accuracyAll": round(acc_all, 4),
        "holdoutWindows": int(len(idx_te)),
        "totalWindows": int(len(X)),
    }
    with open(os.path.join(out, "model.json"), "w", newline="\n") as fh:
        json.dump(model_json, fh, indent=2)
        fh.write("\n")
    print(f"      weights.bin {len(blob)/1024:.1f} KB · {total_params} parámetros")

    print("[6/6] Escribiendo replay.bin + replay.json (ventanas reales de test)")
    rng = np.random.default_rng(7)
    chosen = []
    for cls in range(len(LABELS)):
        pool = [i for i in idx_te if y[i] == cls]
        pick = rng.choice(pool, size=min(args.per_class, len(pool)), replace=False)
        chosen.extend(sorted(int(i) for i in pick))
    # orden de replay: barajado determinista pero con las clases intercaladas
    chosen = [chosen[i] for i in rng.permutation(len(chosen))]

    with open(os.path.join(out, "replay.bin"), "wb") as fh:
        for i in chosen:
            fh.write(f32_bytes(X[i]))

    items = []
    for i in chosen:
        label, row = rows[i]
        items.append({"label": label, "src": f"data_{label}.csv", "row": int(row)})
    replay_json = {
        "window": WINDOW,
        "axes": AXES,
        "count": len(items),
        "windows": items,
    }
    with open(os.path.join(out, "replay.json"), "w", newline="\n") as fh:
        json.dump(replay_json, fh, indent=2)
        fh.write("\n")
    size = os.path.getsize(os.path.join(out, "replay.bin"))
    print(f"      {len(items)} ventanas ({size/1024:.1f} KB) · "
          f"{sum(1 for w in items if w['label']=='arriba')} arriba, ...")

    # Fixture de paridad para el test en Node (tools/ queda fuera del build)
    ref = [{"label": items[k]["label"],
            "p": [round(float(v), 6) for v in keras_pred[chosen[k]]]}
           for k in range(len(chosen))]
    with open(os.path.join(HERE, "gesture_demo_reference.json"), "w", newline="\n") as fh:
        json.dump(ref, fh, indent=1)
        fh.write("\n")
    print(f"      fixture de paridad: tools/gesture_demo_reference.json")
    print("      hecho.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
