# FAQ

**Does Gimbal run a model?**
No. Every command computes over files, the shipped example pack is synthetic, and
the reference GSP server is a transport over the exact core. The docs say "no
model was run" wherever that matters. See the
[CLI reference](https://joeyhammoth.github.io/gimbal/cli/).

**Is it production-ready?**
No. It is version `0.1.1`, the npm packages are early releases, and nothing in
the repository is above evidence level E2. The status table in the
[README](https://github.com/JoeyHammoth/gimbal#what-is-built-and-what-is-not) is
the honest list.

**Why does `axes check` fail on the example pack?**
On purpose. Its axes lock at κ 25.6 with a closest pair of 37°, so the command
reports `RESULT fail` and exits `3`. Two axes that close are one knob under a
different name; the failure is the demonstration, not a broken file.

**What is κ?**
The condition number of the pack's Gram matrix. `∞` means an axis is linearly
dependent on the others. A small κ is geometric evidence, not proof that the
behaviours are independent.

**What is a tick?**
One eighth of a σ. Coefficients are stored as integer ticks so two programs hash
and diff exactly. `+0.75σ` is `+6t`.

**Why are two programs from different packs refused?**
σ is calibrated per pack. A coefficient of `+6t` in one pack has no common meaning
with `+6t` in another, so the comparison would be arithmetic without a unit.
`compare` exits `4` instead.

**What is a `clamp`?**
A guardrail that bounds an axis instead of pushing it. A prompt cannot carry it,
so `gimbal prompt` names it under "not expressible as text" rather than dropping
it silently.

**Where is the API reference?**
The published docs cover the user-facing surfaces: the
[CLI](https://joeyhammoth.github.io/gimbal/cli/) and the
[Cockpit](https://joeyhammoth.github.io/gimbal/cockpit/). The TypeScript core is
documented in source and in
[`docs/04`](https://github.com/JoeyHammoth/gimbal/blob/main/docs/04-architecture-and-infrastructure.md);
there is no generated API reference yet.

**How do I cite it?**
Use [`CITATION.cff`](https://github.com/JoeyHammoth/gimbal/blob/main/CITATION.cff),
or the "Cite this repository" button on GitHub once the file is recognised.

**Where are the npm packages?**
`@gimbal-llm/core` is the library and `@gimbal-llm/cli` installs the `gimbal`
command. The Cockpit is a private demo package and is not published. The
packages are version `0.1.1`.
