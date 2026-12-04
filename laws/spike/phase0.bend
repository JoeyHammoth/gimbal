# Phase 0 Bend 2 spike: the two laws the roadmap asks for.
#
# BL-1 (scope algebra is a Boolean ring) is proved here on its base case, the
# Boolean carrier. BL-3 (program normal form is idempotent) is proved on the
# smallest model that has the interesting case: an `ablate` term suppresses an
# `add` term on the same axis, so normalizing twice cannot change anything.
#
# This is a spike, not the production law set: the real BL-1 quantifies over
# three-bit scopes and the real BL-3 over the Control IR. What this file buys is
# evidence that Bend 2 can state and check the shape of both, plus a measured
# account of the friction (research/notes/bend-spike.md).
#
# Check with:  bend laws/spike/phase0.bend --check-only
# Verdict:     bend laws/spike/phase0.bend --verdict

import Base

# ---------------------------------------------------------------------------
# BL-1, base case: Bool is a Boolean ring (commutativity, idempotence, De Morgan)
# ---------------------------------------------------------------------------

law and_commutes:
  for a: Bool
  for b: Bool
  {Bool.and(a, b) == Bool.and(b, a) : Bool}

def and_commutes(a, b):
  match a:
    case False{}:
      match b:
        case False{}:
          {==}
        case True{}:
          {==}
    case True{}:
      match b:
        case False{}:
          {==}
        case True{}:
          {==}

law and_idempotent:
  for a: Bool
  {Bool.and(a, a) == a : Bool}

def and_idempotent(a):
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

law de_morgan:
  for a: Bool
  for b: Bool
  {Bool.not(Bool.and(a, b)) == Bool.or(Bool.not(a), Bool.not(b)) : Bool}

def de_morgan(a, b):
  match a:
    case False{}:
      match b:
        case False{}:
          {==}
        case True{}:
          {==}
    case True{}:
      match b:
        case False{}:
          {==}
        case True{}:
          {==}

# ---------------------------------------------------------------------------
# BL-3, smallest interesting model: ablation suppresses an addition, and
# normalizing a normal program is the identity.
# ---------------------------------------------------------------------------

type Prog is Data:
  Prog{ablated: Bool, coeff: Nat}

def normalize(p: Prog) -> Prog:
  match p:
    case Prog{ablated, coeff}:
      match ablated:
        case True{}:
          Prog{True{}, 0n}
        case False{}:
          Prog{False{}, coeff}

law normalize_idempotent:
  for p: Prog
  {normalize(normalize(p)) == normalize(p) : Prog}

def normalize_idempotent(p):
  match p:
    case Prog{ablated, coeff}:
      match ablated:
        case True{}:
          {==}
        case False{}:
          {==}
