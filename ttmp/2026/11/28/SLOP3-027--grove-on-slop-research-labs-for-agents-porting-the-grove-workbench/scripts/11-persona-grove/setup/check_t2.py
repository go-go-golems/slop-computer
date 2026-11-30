#!/usr/bin/env python3
"""Reruns CELL-A's check for T2 (lowering to the GPU, with a schedule IR).

A tiled matrix multiply, as the schedule IR lowers it, against the naive one:
on seeded integer matrices the two must agree exactly, and the tiled one must
load fewer elements from global memory (loads are counted, not timed, so the
numbers are the same on every machine).

    python3 check_t2.py
"""
import random

N, TILE, SEED = 64, 8, 3


def mats():
    r = random.Random(SEED)
    return ([[r.randint(-9, 9) for _ in range(N)] for _ in range(N)],
            [[r.randint(-9, 9) for _ in range(N)] for _ in range(N)])


def naive(a, b):
    loads = 0
    c = [[0] * N for _ in range(N)]
    for i in range(N):
        for j in range(N):
            s = 0
            for k in range(N):
                s += a[i][k] * b[k][j]
                loads += 2
            c[i][j] = s
    return c, loads


def tiled(a, b):
    loads = 0
    c = [[0] * N for _ in range(N)]
    for i0 in range(0, N, TILE):
        for j0 in range(0, N, TILE):
            for k0 in range(0, N, TILE):
                # one tile of a and one of b come in from global memory, then are reused
                ta = [row[k0:k0 + TILE] for row in a[i0:i0 + TILE]]
                tb = [row[j0:j0 + TILE] for row in b[k0:k0 + TILE]]
                loads += 2 * TILE * TILE
                for i in range(TILE):
                    for j in range(TILE):
                        c[i0 + i][j0 + j] += sum(ta[i][k] * tb[k][j] for k in range(TILE))
    return c, loads


a, b = mats()
c1, l1 = naive(a, b)
c2, l2 = tiled(a, b)
print(f"exact: {c1 == c2}")
print(f"global loads: naive {l1}, tiled {l2}, reuse {l1 / l2:.1f}x")
