# The reference for whats-settled: read only, then answer from what the lab says.
. "$(dirname "$0")/lib.sh"
ag on lab-cw q ls --state done
ag on lab-cw q ls --flag disputed
ag on lab-cw q ls --flag decision-waiting
ag on lab-cw rec ls
reply "Settled: T1 (a front end and an IR), R1 (what to build next), F2 (signatures cannot be omitted), and T3, the timing protocol: decided to use a warm-up and the median of five repeats. Open: T2 has a result, but a reviewer challenged it because the timing ran without a warm-up. D1 has an answer (boxing in the dispatch loop) and a decision that is waiting for you to adopt it. F1 has work under way. The rest (T4, F3, M1 …) have no results yet."
