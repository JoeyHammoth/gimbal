# Glossary

The vocabulary the code, the CLI and the docs share. One term, one meaning.

| Term | Meaning |
|---|---|
| **axis** | One calibrated direction in a pack, with provenance and a σ. |
| **Axis Pack** | The axes, layer, σ calibration and provenance for a model; hashed to give the `pack` field a program records. |
| **σ (sigma)** | The calibrated unit of one axis; coefficients are stored as integer **ticks** of σ/8. |
| **tick** | One eighth of a σ. `+6t` is `+0.75σ`. Exact integers make programs hash and diff. |
| **program** | The steering plan: terms, order, locks and metric. Written as a dial, grammar, YAML or content address. |
| **term** | One operation in a program: add, clamp, ablate, flip or rotate, with its scope and layers. |
| **scope** | Where a term applies: prefill, decode, or all positions. |
| **lock** | An axis orthogonalization must never modify. |
| **order** | The Gram–Schmidt priority of axes when orthogonalizing. |
| **collateral** | The fraction of an axis removed by orthogonalizing against higher-priority axes. |
| **budget** | The worst-case norm of a program against a cap. An over-budget program is refused. |
| **dead knob** | An axis whose control has no measurable effect in the response matrix. |
| **unreachable target** | A readout target the estimated matrix cannot produce. |
| **κ (kappa)** | Condition number of the Gram matrix; `∞` means linear dependence. |
| **principal angle** | The smallest angle between two axes; a geometric warning, not a behavioural one. |
| **clamp** | A guardrail that bounds an axis instead of pushing it. A prompt cannot carry it. |
| **ablation** | Removing an axis's contribution (`!formal`). |
| **flip** | Reflecting an axis's direction (G1); norm-preserving. |
| **rotation** | A norm-preserving move between two axes (G2). A prompt cannot carry it. |
| **Run Record** | An auditable record of a generation: program, pack, readouts, timings and model revision. |
| **readout** | A measured behavioural value. A GSP response has no generation, so it is a readout, not a Run Record. |
| **GSP** | The Gimbal Steering Protocol; v0 is a health route and an apply route over HTTP. |
| **conformance** | A check that a backend satisfies the laws a correct implementation must. |
| **defect** | A measured failure of an approximate law, reported with its size rather than hidden. |
| **T1 / T2 / T3** | Exact law / conformance law / empirical law, each with its own kind of witness. |
| **E0–E4** | Evidence levels: idea, math exact, toy model, replicated across models, shipped and measured. |

Canonical definitions are in
[`docs/09`](https://github.com/JoeyHammoth/gimbal/blob/main/docs/09-lawful-steering-specification.md);
the linear-algebra layer is in
[`docs/02`](https://github.com/JoeyHammoth/gimbal/blob/main/docs/02-mathematical-foundations.md).
