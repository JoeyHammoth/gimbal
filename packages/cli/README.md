# @gimbal-llm/cli

The `gimbal` command line for [Gimbal](https://joeyhammoth.github.io/gimbal/):
axis checks, orthogonalization, steering programs, response-matrix estimation,
conformance and verification. It reads files and writes stdout, so a CI job can
branch on its exit code.

```bash
npm install -g @gimbal-llm/cli
gimbal help
```

Exit codes are part of the contract: `0` ok, `2` usage, `3` conformance failure,
`4` coded Gimbal error. The library is `@gimbal-llm/core`. The package is ESM
only and requires Node.js 20 or newer. Code is Apache-2.0.
