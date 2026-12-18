# @gimbal-llm/core

The pure, deterministic core of [Gimbal](https://joeyhammoth.github.io/gimbal/):
Control IR, axis algebra, calibration, measurement, conformance and verification
types. It has zero runtime dependencies and does no I/O.

```bash
npm install @gimbal-llm/core
```

```js
import { emptyProgram } from "@gimbal-llm/core";
```

The package is ESM only and requires Node.js 20 or newer. The CLI is
`@gimbal-llm/cli`. Code is Apache-2.0.
