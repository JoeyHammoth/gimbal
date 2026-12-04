# Third-party notices

Gimbal's shipped code has **no third-party source dependencies** beyond the
packages listed below. Copies of prior-art code are not present in this
repository; if one is added, it is recorded here with its original header, its
source path and the commit hash it came from.

## Runtime and development dependencies

| Package | Used by | License | Notes |
|---|---|---|---|
| `typescript` | build, dev | Apache-2.0 | Compiler only; not shipped |
| `@types/node` | build, dev | MIT | Types only |
| `marked` | `scripts/build-site.mjs` | MIT | Renders the docs site; not shipped in the library |
| Node.js built-ins (`node:crypto`, `node:test`, `node:http`, `node:fs`) | runtime, tests, site | MIT (Node.js) | No bundled copies |

The core (`packages/core`) has **zero runtime dependencies**: its linear algebra,
hashing, YAML subset and grammar are written in this repository.

## Prior art: radial-knob steering prototype

The project's research reading cites an MIT-licensed radial-knob steering prototype
(https://github.com/chuanqisun/spaceship, MIT). **No code from it is copied,
vendored or redistributed here.** The reading itself is archived in
`docs/prior-art.md`.

If code is ever reused from it — for example its knob geometry, fan-axis fitting or
link clipping — the following applies:

1. Keep the original file header and copyright line.
2. Record the file, the source path and the commit hash in the table below.
3. Keep the MIT text below, unmodified, in this file.

| File in Gimbal | Source path | Source commit | Date |
|---|---|---|---|
| _(none yet)_ | — | — | — |

### MIT License

```
MIT License

Copyright (c) the contributors of the radial-knob steering prototype

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Datasets and models

No dataset or model weights are redistributed in this repository. Axis Packs are
derived artifacts: each carries the license of its base model and training data in
its manifest, and a pack without that field is not published. The example pack in
`examples/review-bot/` is synthetic and Apache-2.0.

## Documentation assets

The documentation site is built from this repository's Markdown by
`scripts/build-site.mjs`. Fonts are the reader's system fonts; no webfonts are
loaded and no third-party script runs on the site.
