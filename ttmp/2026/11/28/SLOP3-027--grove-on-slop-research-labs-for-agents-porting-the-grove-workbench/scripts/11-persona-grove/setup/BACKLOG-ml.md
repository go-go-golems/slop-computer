# Calibration questions: a small ML lab

What we want to know about calibrating small classifiers before we scale anything up.

**Status:** _running_, _ready_, _prep_, _decision_, _idea_.

## Index

| ID  | Item                                                      | Status            | Size |
| --- | --------------------------------------------------------- | ----------------- | ---- |
| E1  | a synthetic two-class benchmark with a known noise rate   | done (ML-001)     | S    |
| E2  | does temperature scaling fix calibration on the benchmark | ready             | S    |
| E3  | label smoothing against temperature scaling               | queued 1st        | M    |
| E4  | is the gain big enough to make temperature scaling our default | idea         | S    |
| E5  | an expected-calibration-error estimator with error bars   | prep              | S    |

---

## 1. Calibration track (ML-000)

Small, cheap questions first; each answer is one number with a script behind it.

### E1: a synthetic two-class benchmark with a known noise rate _(done: ML-001)_

- **What we know:** the benchmark is seeded and has 2000 points.

### E2: does temperature scaling fix calibration on the benchmark _(ready)_

- **What we know:** the plain logistic model is over-confident.
- **What we don't know:** how much of the expected calibration error (ECE) one temperature removes.
- **Approach:** fit a temperature on the validation half; report ECE before and after on the test half.
- **Measure:** ECE before and after, 15 bins.
- **Depends on:** E1.

### E3: label smoothing against temperature scaling _(queued first)_

- **What we know:** nothing yet.
- **Depends on:** E2.

### E4: is the gain big enough to make temperature scaling our default _(idea)_

- **What we know:** the group agreed to make it the default if one temperature removes more than half of the ECE on the benchmark.
- **Measure:** the ECE reduction from E2's run, against the 50% bar.
- **Depends on:** E2.

### E5: an expected-calibration-error estimator with error bars _(prep, S)_

- **What we know:** ECE is noisy at 1000 test points.
