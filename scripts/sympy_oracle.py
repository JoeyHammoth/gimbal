#!/usr/bin/env python3
"""SymPy oracle for the core's floating-point linear algebra.

Reads a JSON case file (`{"cases": [{"name", "matrix"}]}`) and writes the
reference values as JSON on stdout: the Moore-Penrose pseudoinverse and the
singular values, both computed exactly and then rounded to a float.

This is an oracle, not a dependency: nothing in the shipped packages imports it.
Run it through `scripts/check-sympy.mjs`, which generates the cases and compares.
"""

import json
import sys

import sympy as sp


def main() -> int:
    with open(sys.argv[1], encoding="utf-8") as handle:
        cases = json.load(handle)["cases"]

    out = {}
    for case in cases:
        matrix = sp.Matrix(case["matrix"])
        inverse = matrix.pinv()
        # SymPy may return a complex expression whose imaginary part is zero;
        # the magnitude is the singular value either way.
        values = sorted(
            (float(sp.Abs(sp.N(value, 30))) for value in matrix.singular_values()),
            reverse=True,
        )
        out[case["name"]] = {
            "pinv": [
                [float(sp.N(value, 30)) for value in row]
                for row in inverse.tolist()
            ],
            "singular_values": values,
        }

    json.dump(out, sys.stdout)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
