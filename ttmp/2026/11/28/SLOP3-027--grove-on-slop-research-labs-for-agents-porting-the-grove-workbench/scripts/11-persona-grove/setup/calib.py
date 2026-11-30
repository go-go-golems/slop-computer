#!/usr/bin/env python3
"""Temperature scaling on a seeded synthetic two-class benchmark (question E2).

Fits a logistic model on the train third, a temperature on the validation third,
and reports the expected calibration error (ECE, 15 bins) on the test third,
before and after. Pure Python, deterministic: the same numbers on every run.

    python3 calib.py            # prints a short report
    python3 calib.py --json     # the same as JSON
"""
import json
import math
import random
import sys

SEED, N, NOISE, BINS = 7, 2000, 0.15, 15


def data():
    rnd = random.Random(SEED)
    pts = []
    for _ in range(N):
        y = rnd.random() < 0.5
        x = [rnd.gauss(1.0 if y else -1.0, 1.3) for _ in range(5)]
        if rnd.random() < NOISE:
            y = not y
        pts.append((x, 1 if y else 0))
    return pts[: N // 3], pts[N // 3: 2 * N // 3], pts[2 * N // 3:]


def sig(z):
    return 1 / (1 + math.exp(-max(-30, min(30, z))))


def fit(train, epochs=60, lr=0.5):
    w, b = [0.0] * 5, 0.0
    for _ in range(epochs):
        for x, y in train:
            # deliberately weak regularisation: the model ends over-confident
            g = sig(sum(a * c for a, c in zip(w, x)) + b) - y
            w = [a - lr * g * c for a, c in zip(w, x)]
            b -= lr * g
    return w, b


def logits(model, pts):
    w, b = model
    return [(sum(a * c for a, c in zip(w, x)) + b, y) for x, y in pts]


def ece(zs, t=1.0):
    bins = [[0, 0.0, 0.0] for _ in range(BINS)]
    for z, y in zs:
        p = sig(z / t)
        conf, pred = (p, 1) if p >= 0.5 else (1 - p, 0)
        k = min(BINS - 1, int(conf * BINS))
        bins[k][0] += 1
        bins[k][1] += conf
        bins[k][2] += 1 if pred == y else 0
    return sum(abs(c - a) for n, c, a in bins if n) / len(zs) if zs else 0.0


def nll(zs, t):
    return -sum(math.log(max(1e-12, sig(z / t) if y else 1 - sig(z / t))) for z, y in zs) / len(zs)


def main():
    train, val, test = data()
    model = fit(train)
    zv, zt = logits(model, val), logits(model, test)
    # the temperature that minimises validation NLL, on a grid 0.5 .. 5.0
    t = min((0.5 + i * 0.05 for i in range(91)), key=lambda t: nll(zv, t))
    out = {"temperature": round(t, 2), "ece_before": round(ece(zt), 4), "ece_after": round(ece(zt, t), 4),
           "test_points": len(test), "bins": BINS, "seed": SEED}
    out["reduction_pct"] = round(100 * (out["ece_before"] - out["ece_after"]) / out["ece_before"], 1)
    if "--json" in sys.argv:
        print(json.dumps(out))
    else:
        print(f"temperature T = {out['temperature']} (fit on {len(val)} validation points)")
        print(f"ECE before    = {out['ece_before']}  (test, {len(test)} points, {BINS} bins)")
        print(f"ECE after     = {out['ece_after']}")
        print(f"reduction     = {out['reduction_pct']}%")


if __name__ == "__main__":
    main()
