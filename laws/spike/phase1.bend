# Phase 1 Bend 2 spike: the next laws after phase0.
#
# This file extends the Phase 0 spike (laws/spike/phase0.bend) with:
#
# - the BL-1 lift from Bool to three-bit scopes (prefill/decode/tools), reusing
#   the pointwise Boolean proofs rather than a 64-way case split;
# - BL-4 on the smallest finite model that has a non-identity inverse: a signed
#   coefficient taken in the cyclic group of order 3. One keyed term is enough
#   to model equal-key merge, inverse and zero;
# - BL-5 tick magnitude arithmetic over Nat: zero, commutativity and
#   associativity proved by induction, so accumulation has no fixed-width
#   overflow. Signed cancellation across opposite signs is NOT part of this
#   finite/ℕ model and remains to be proved over the full ℤ-lattice.
#
# Check with:  bend laws/spike/phase1.bend --check-only
# Verdict:     bend laws/spike/phase1.bend --verdict

import Base

# ---------------------------------------------------------------------------
# BL-1 lift: the Boolean-ring laws hold pointwise on a three-bit Scope.
# ---------------------------------------------------------------------------

def bool_and_commutes(a: Bool, b: Bool) -> {Bool.and(a, b) == Bool.and(b, a) : Bool}:
  match a b:
    case False{} False{}:
      {==}
    case False{} True{}:
      {==}
    case True{} False{}:
      {==}
    case True{} True{}:
      {==}

def bool_and_idempotent(a: Bool) -> {Bool.and(a, a) == a : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

def bool_de_morgan(a: Bool, b: Bool)
  -> {Bool.not(Bool.and(a, b)) == Bool.or(Bool.not(a), Bool.not(b)) : Bool}:
  match a b:
    case False{} False{}:
      {==}
    case False{} True{}:
      {==}
    case True{} False{}:
      {==}
    case True{} True{}:
      {==}

type Scope is Data:
  Scope{prefill: Bool, decode: Bool, tools: Bool}

def scope_and(a: Scope, b: Scope) -> Scope:
  match a b:
    case Scope{ap, ad, at} Scope{bp, bd, bt}:
      Scope{Bool.and(ap, bp), Bool.and(ad, bd), Bool.and(at, bt)}

def scope_not(a: Scope) -> Scope:
  match a:
    case Scope{ap, ad, at}:
      Scope{Bool.not(ap), Bool.not(ad), Bool.not(at)}

def scope_or(a: Scope, b: Scope) -> Scope:
  match a b:
    case Scope{ap, ad, at} Scope{bp, bd, bt}:
      Scope{Bool.or(ap, bp), Bool.or(ad, bd), Bool.or(at, bt)}

law scope_and_commutes:
  for a: Scope
  for b: Scope
  {scope_and(a, b) == scope_and(b, a) : Scope}

def scope_and_commutes(a, b):
  match a b:
    case Scope{ap, ad, at} Scope{bp, bd, bt}:
      e1 = Equal.cong(Bool, Scope, x => Scope{x, Bool.and(ad, bd), Bool.and(at, bt)},
        Bool.and(ap, bp), Bool.and(bp, ap), bool_and_commutes(ap, bp))
      e2 = Equal.cong(Bool, Scope, x => Scope{Bool.and(bp, ap), x, Bool.and(at, bt)},
        Bool.and(ad, bd), Bool.and(bd, ad), bool_and_commutes(ad, bd))
      e3 = Equal.cong(Bool, Scope, x => Scope{Bool.and(bp, ap), Bool.and(bd, ad), x},
        Bool.and(at, bt), Bool.and(bt, at), bool_and_commutes(at, bt))
      Equal.trans(Scope,
        Scope{Bool.and(ap, bp), Bool.and(ad, bd), Bool.and(at, bt)},
        Scope{Bool.and(bp, ap), Bool.and(ad, bd), Bool.and(at, bt)},
        Scope{Bool.and(bp, ap), Bool.and(bd, ad), Bool.and(bt, at)},
        e1,
        Equal.trans(Scope,
          Scope{Bool.and(bp, ap), Bool.and(ad, bd), Bool.and(at, bt)},
          Scope{Bool.and(bp, ap), Bool.and(bd, ad), Bool.and(at, bt)},
          Scope{Bool.and(bp, ap), Bool.and(bd, ad), Bool.and(bt, at)},
          e2, e3))

law scope_and_idempotent:
  for a: Scope
  {scope_and(a, a) == a : Scope}

def scope_and_idempotent(a):
  match a:
    case Scope{ap, ad, at}:
      e1 = Equal.cong(Bool, Scope, x => Scope{x, Bool.and(ad, ad), Bool.and(at, at)},
        Bool.and(ap, ap), ap, bool_and_idempotent(ap))
      e2 = Equal.cong(Bool, Scope, x => Scope{ap, x, Bool.and(at, at)},
        Bool.and(ad, ad), ad, bool_and_idempotent(ad))
      e3 = Equal.cong(Bool, Scope, x => Scope{ap, ad, x},
        Bool.and(at, at), at, bool_and_idempotent(at))
      Equal.trans(Scope,
        Scope{Bool.and(ap, ap), Bool.and(ad, ad), Bool.and(at, at)},
        Scope{ap, Bool.and(ad, ad), Bool.and(at, at)},
        Scope{ap, ad, at},
        e1,
        Equal.trans(Scope,
          Scope{ap, Bool.and(ad, ad), Bool.and(at, at)},
          Scope{ap, ad, Bool.and(at, at)},
          Scope{ap, ad, at},
          e2, e3))

law scope_de_morgan:
  for a: Scope
  for b: Scope
  {scope_not(scope_and(a, b)) == scope_or(scope_not(a), scope_not(b)) : Scope}

def scope_de_morgan(a, b):
  match a b:
    case Scope{ap, ad, at} Scope{bp, bd, bt}:
      e1 = Equal.cong(Bool, Scope, x => Scope{x, Bool.not(Bool.and(ad, bd)), Bool.not(Bool.and(at, bt))},
        Bool.not(Bool.and(ap, bp)), Bool.or(Bool.not(ap), Bool.not(bp)),
        bool_de_morgan(ap, bp))
      e2 = Equal.cong(Bool, Scope, x => Scope{Bool.or(Bool.not(ap), Bool.not(bp)), x, Bool.not(Bool.and(at, bt))},
        Bool.not(Bool.and(ad, bd)), Bool.or(Bool.not(ad), Bool.not(bd)),
        bool_de_morgan(ad, bd))
      e3 = Equal.cong(Bool, Scope, x => Scope{Bool.or(Bool.not(ap), Bool.not(bp)), Bool.or(Bool.not(ad), Bool.not(bd)), x},
        Bool.not(Bool.and(at, bt)), Bool.or(Bool.not(at), Bool.not(bt)),
        bool_de_morgan(at, bt))
      Equal.trans(Scope,
        Scope{Bool.not(Bool.and(ap, bp)), Bool.not(Bool.and(ad, bd)), Bool.not(Bool.and(at, bt))},
        Scope{Bool.or(Bool.not(ap), Bool.not(bp)), Bool.not(Bool.and(ad, bd)), Bool.not(Bool.and(at, bt))},
        Scope{Bool.or(Bool.not(ap), Bool.not(bp)), Bool.or(Bool.not(ad), Bool.not(bd)), Bool.or(Bool.not(at), Bool.not(bt))},
        e1,
        Equal.trans(Scope,
          Scope{Bool.or(Bool.not(ap), Bool.not(bp)), Bool.not(Bool.and(ad, bd)), Bool.not(Bool.and(at, bt))},
          Scope{Bool.or(Bool.not(ap), Bool.not(bp)), Bool.or(Bool.not(ad), Bool.not(bd)), Bool.not(Bool.and(at, bt))},
          Scope{Bool.or(Bool.not(ap), Bool.not(bp)), Bool.or(Bool.not(ad), Bool.not(bd)), Bool.or(Bool.not(at), Bool.not(bt))},
          e2, e3))

# ---------------------------------------------------------------------------
# BL-4, smallest finite model with a non-identity inverse: one keyed term over
# the cyclic coefficient group Z/3 (zero, +1, -1). Merge is group addition,
# inverse is negation, and zero is T0.
# ---------------------------------------------------------------------------

type Tick is Data:
  T0{}
  T1{}
  T2{}

def tick_add(a: Tick, b: Tick) -> Tick:
  match a b:
    case T0{} T0{}:
      T0{}
    case T0{} T1{}:
      T1{}
    case T0{} T2{}:
      T2{}
    case T1{} T0{}:
      T1{}
    case T1{} T1{}:
      T2{}
    case T1{} T2{}:
      T0{}
    case T2{} T0{}:
      T2{}
    case T2{} T1{}:
      T0{}
    case T2{} T2{}:
      T1{}

def tick_neg(a: Tick) -> Tick:
  match a:
    case T0{}:
      T0{}
    case T1{}:
      T2{}
    case T2{}:
      T1{}

type Program is Data:
  Program{tick: Tick}

def merge(p: Program, q: Program) -> Program:
  match p q:
    case Program{a} Program{b}:
      Program{tick_add(a, b)}

def inverse(p: Program) -> Program:
  match p:
    case Program{a}:
      Program{tick_neg(a)}

def zero() -> Program:
  Program{T0{}}

law merge_commutes:
  for p: Program
  for q: Program
  {merge(p, q) == merge(q, p) : Program}

def merge_commutes(p, q):
  match p q:
    case Program{T0{}} Program{T0{}}:
      {==}
    case Program{T0{}} Program{T1{}}:
      {==}
    case Program{T0{}} Program{T2{}}:
      {==}
    case Program{T1{}} Program{T0{}}:
      {==}
    case Program{T1{}} Program{T1{}}:
      {==}
    case Program{T1{}} Program{T2{}}:
      {==}
    case Program{T2{}} Program{T0{}}:
      {==}
    case Program{T2{}} Program{T1{}}:
      {==}
    case Program{T2{}} Program{T2{}}:
      {==}

law merge_associates:
  for p: Program
  for q: Program
  for r: Program
  {merge(merge(p, q), r) == merge(p, merge(q, r)) : Program}

def merge_associates(p, q, r):
  match p q r:
    case Program{T0{}} Program{T0{}} Program{T0{}}:
      {==}
    case Program{T0{}} Program{T0{}} Program{T1{}}:
      {==}
    case Program{T0{}} Program{T0{}} Program{T2{}}:
      {==}
    case Program{T0{}} Program{T1{}} Program{T0{}}:
      {==}
    case Program{T0{}} Program{T1{}} Program{T1{}}:
      {==}
    case Program{T0{}} Program{T1{}} Program{T2{}}:
      {==}
    case Program{T0{}} Program{T2{}} Program{T0{}}:
      {==}
    case Program{T0{}} Program{T2{}} Program{T1{}}:
      {==}
    case Program{T0{}} Program{T2{}} Program{T2{}}:
      {==}
    case Program{T1{}} Program{T0{}} Program{T0{}}:
      {==}
    case Program{T1{}} Program{T0{}} Program{T1{}}:
      {==}
    case Program{T1{}} Program{T0{}} Program{T2{}}:
      {==}
    case Program{T1{}} Program{T1{}} Program{T0{}}:
      {==}
    case Program{T1{}} Program{T1{}} Program{T1{}}:
      {==}
    case Program{T1{}} Program{T1{}} Program{T2{}}:
      {==}
    case Program{T1{}} Program{T2{}} Program{T0{}}:
      {==}
    case Program{T1{}} Program{T2{}} Program{T1{}}:
      {==}
    case Program{T1{}} Program{T2{}} Program{T2{}}:
      {==}
    case Program{T2{}} Program{T0{}} Program{T0{}}:
      {==}
    case Program{T2{}} Program{T0{}} Program{T1{}}:
      {==}
    case Program{T2{}} Program{T0{}} Program{T2{}}:
      {==}
    case Program{T2{}} Program{T1{}} Program{T0{}}:
      {==}
    case Program{T2{}} Program{T1{}} Program{T1{}}:
      {==}
    case Program{T2{}} Program{T1{}} Program{T2{}}:
      {==}
    case Program{T2{}} Program{T2{}} Program{T0{}}:
      {==}
    case Program{T2{}} Program{T2{}} Program{T1{}}:
      {==}
    case Program{T2{}} Program{T2{}} Program{T2{}}:
      {==}

law merge_inverse_zero:
  for p: Program
  {merge(p, inverse(p)) == zero() : Program}

def merge_inverse_zero(p):
  match p:
    case Program{T0{}}:
      {==}
    case Program{T1{}}:
      {==}
    case Program{T2{}}:
      {==}

# ---------------------------------------------------------------------------
# BL-5, tick magnitudes over Nat. `tick_magnitude_add` is unbounded Nat addition, so the
# three laws prove exact accumulation with no overflow for the magnitude half.
# ---------------------------------------------------------------------------

def nat_add_zero(a: Nat) -> {Nat.add(a, 0n) == a : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      %nat_add_zero(p) : {1n+Nat.add(p, 0n) == 1n+_ : Nat}
      {==}

def nat_add_succ(a: Nat, +b: Nat) -> {Nat.add(a, 1n+b) == 1n+Nat.add(a, b) : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      +pp = p
      %nat_add_succ(pp, b) : {1n+Nat.add(pp, 1n+b) == 1n+_ : Nat}
      {==}

def nat_add_commutes(a: Nat, +b: Nat) -> {Nat.add(a, b) == Nat.add(b, a) : Nat}:
  match a:
    case 0n:
      Equal.sym(Nat, Nat.add(b, 0n), b, nat_add_zero(b))
    case 1n+p:
      +pp = p
      e1 = Equal.cong(Nat, Nat, x => (1n+x : Nat),
        Nat.add(pp, b), Nat.add(b, pp), nat_add_commutes(pp, b))
      e2 = Equal.sym(Nat, Nat.add(b, 1n+pp), (1n+Nat.add(b, pp) : Nat), nat_add_succ(b, pp))
      Equal.trans(Nat,
        (1n+Nat.add(pp, b) : Nat), (1n+Nat.add(b, pp) : Nat), Nat.add(b, 1n+pp),
        e1, e2)

def nat_add_associates(a: Nat, +b: Nat, +c: Nat)
  -> {Nat.add(Nat.add(a, b), c) == Nat.add(a, Nat.add(b, c)) : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      +pp = p
      Equal.cong(Nat, Nat, x => (1n+x : Nat),
        Nat.add(Nat.add(pp, b), c), Nat.add(pp, Nat.add(b, c)),
        nat_add_associates(pp, b, c))

def tick_magnitude_add(a: Nat, b: Nat) -> Nat:
  Nat.add(a, b)

law tick_add_commutes:
  for a: Nat
  for b: Nat
  {tick_magnitude_add(a, b) == tick_magnitude_add(b, a) : Nat}

def tick_add_commutes(a, b):
  nat_add_commutes(a, b)

law tick_add_associates:
  for a: Nat
  for b: Nat
  for c: Nat
  {tick_magnitude_add(tick_magnitude_add(a, b), c) == tick_magnitude_add(a, tick_magnitude_add(b, c)) : Nat}

def tick_add_associates(a, b, c):
  nat_add_associates(a, b, c)

law tick_add_zero:
  for a: Nat
  {tick_magnitude_add(a, 0n) == a : Nat}

def tick_add_zero(a):
  nat_add_zero(a)
