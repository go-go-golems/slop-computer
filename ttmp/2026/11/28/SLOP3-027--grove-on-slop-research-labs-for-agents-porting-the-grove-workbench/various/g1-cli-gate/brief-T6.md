## T6 · exact tiled contractions with a schedule IR, against cuBLAS  (done)

Path: CW › T › T6

### status
done (IRWB-033, ten cells); hidden evaluation running, merge pending

### size
M–L

### know
- The gap: cuBLAS SGEMM takes 0.0329 ms at 512³. T2's naive matmul takes 0.197 ms (6.0×), and mlp's two contractions are 11.7× slower.
- The cause is mostly data reuse: the naive kernel loads two floats per multiply-add, so memory, not arithmetic, limits it.
- The order-preserving steps: shared-memory tiling, register tiling (each thread an 8×8 patch), vector and coalesced loads, a transposed A tile, double buffering, and per-shape tile sizes. All keep each output's additions in the order k = 0, 1, … and so stay bit-exact. Expert hand-written SGEMMs reach 80–95% of cuBLAS with these steps alone.
- The ceiling: the f32 meaning rounds the product and the sum separately, so an exact kernel issues two instructions per multiply-add. Its ceiling is about half of cuBLAS on large matrices, around 9.6 TFLOP/s; T11 covers the rest.
- What cuBLAS adds beyond these steps: a kernel chosen per shape from many variants, plus low-level tuning (register allocation, instruction scheduling, software pipelining). CUTLASS shows the approach in the open: templates over tile shapes and pipeline depth.

### unknown
- how close a _generated_ exact kernel gets;
- what the schedule IR must express;
- whether `src/framework/strategy` fits schedule search.

### approach
a schedule (kernel) IR as a v6 artifact, following the Halide/TVM split between algorithm and schedule: tile, split, reorder, bind to block or thread, stage in shared memory. Check order-preserving schedule changes under the exact relation; reassociating ones belong to T10.

### measure
TFLOP/s against cuBLAS at matmul 512³, the attention and mlp shapes, and 4096³; bit-exactness; the framework changes.

### depends
T2, T9; T3 for the epilogue.

### hypothesis
- that an exact tiled kernel matches cuBLAS at 512³.
- Three R2 cells measured an exact tiled 512³ matmul independently, all bit-identical: Sol 0.0537 ms (reproduced), Fable 0.0576 ms, Opus 1.8–2.2× cuBLAS from 512³ to 4096³. That is 3.9× faster than stage 2, but 1.6–1.75× slower than cuBLAS (0.033 ms).
- The arithmetic ceiling, measured by Opus: FFMA 26.98 TFLOP/s; FMUL+FADD (the Tix meaning) 14.39.
- Opus's tuned GEMM reached 10.32 TFLOP/s exact, against 14.92 for the same code with an FMA fold.
- Fable and Opus found independently that cuBLAS at 4096³ equals a sequential FMA fold bit for bit, and that cuBLAS is not batch invariant (Opus).

### prior
Yang, Riasanovsky, Deng and Sarkar, arXiv 2609.11356 (2026), "Taming Bitwise Behavior in GPU Kernels with Tensor Core". It reconstructs cuBLAS's GEMM reduction order black-box (including split-K), enforces a fixed reduction tree in Triton lowering, and checks bitwise equivalence of compiled kernels statically (PTX and GCN), restricting Triton's autotuner to one bit-equivalence class. It is the closest prior art to Tix's exact checked lowering and to T7. Five R2 tickets claimed a version of it as new. _(Found by the R2 Claude judge; abstract checked on arXiv.)

### Related
- T10 uses T6 · Depends on (BACKLOG.md): T6; T4 and F15 (the tolerance must still reject real bugs).
- T11 uses T6 · Depends on (BACKLOG.md): T6, T4.
- T12 uses T6 · Depends on (BACKLOG.md): T6, T11, T4.
- T5 uses T6 · Depends on (BACKLOG.md): R1, T3, T6.
- T6 uses T2 · Depends on (BACKLOG.md): T2, T9; T3 for the epilogue.
- T6 uses T3 · Depends on (BACKLOG.md): T2, T9; T3 for the epilogue.
- T6 uses T9 · Depends on (BACKLOG.md): T2, T9; T3 for the epilogue.
- T7 uses T6 · Depends on (BACKLOG.md): T6, T9.

### Direction
- the user, 2026-11-27: “T6 level work, and working on additional IRs and innovative approaches”
- the user, 2026-11-27: “allow tix to make use as much as possible of existing framework concepts, buildng machinery on its own is a smell that needs bringing to the surface. and the framework should be based on fundamental theory (compiler theory, etc...) such that its machinery is as domain independent and can be reused in many different cases.”

### Already tried, do not repeat
- (none recorded)