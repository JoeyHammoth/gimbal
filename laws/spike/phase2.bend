# Phase 2 Bend 2 spike: signed coefficients and opposite-sign cancellation.
#
# Phase 1 modelled BL-4 on the finite cyclic group Z/3 and BL-5 on magnitudes
# alone. This file removes both restrictions by modelling a signed coefficient
# as a pair of Nat components (positive and negative), representing the integer
# `pos - neg`; equivalence is the exact quotient relation
# `a.pos + b.neg == b.pos + a.neg`.
#
# Addition is componentwise Nat addition, negation swaps the components, and
# zero is (0, 0). The laws below prove commutativity, associativity, zero
# identity, inverse cancellation for every signed pair, and explicit
# opposite-sign cancellation `(m, 0) + (0, m) ~ (0, 0)`. Because the law
# statement compares the cross sums, equality is the integer quotient equality,
# not structural equality of the two Nat fields.
#
# Check with:  bend laws/spike/phase2.bend --check-only
# Verdict:     bend laws/spike/phase2.bend --verdict

import Base

# ---------------------------------------------------------------------------
# Nat addition lemmas (the same explicit proofs used by phase1.bend).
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

# ---------------------------------------------------------------------------
# Signed coefficients: the full Z-lattice coefficient carrier.
# ---------------------------------------------------------------------------

type Coeff is Data:
  Coeff{pos: Nat, neg: Nat}

def coeff_zero() -> Coeff:
  Coeff{0n, 0n}

def coeff_add(a: Coeff, b: Coeff) -> Coeff:
  match a b:
    case Coeff{ap, an} Coeff{bp, bn}:
      Coeff{Nat.add(ap, bp), Nat.add(an, bn)}

def coeff_negate(a: Coeff) -> Coeff:
  match a:
    case Coeff{p, n}:
      Coeff{n, p}

# Quotient equality `a ~ b` is `forward(a, b) == backward(a, b)`, i.e.
# `a.pos + b.neg == b.pos + a.neg`.
def coeff_forward(a: Coeff, b: Coeff) -> Nat:
  match a b:
    case Coeff{ap, an} Coeff{bp, bn}:
      Nat.add(ap, bn)

def coeff_backward(a: Coeff, b: Coeff) -> Nat:
  match a b:
    case Coeff{ap, an} Coeff{bp, bn}:
      Nat.add(bp, an)

law signed_add_commutes:
  for a: Coeff
  for b: Coeff
  {coeff_forward(coeff_add(a, b), coeff_add(b, a))
    == coeff_backward(coeff_add(a, b), coeff_add(b, a)) : Nat}

def signed_add_commutes(a, b):
  match a b:
    case Coeff{ap, an} Coeff{bp, bn}:
      +a = ap
      +n = an
      +b1 = bp
      +b2 = bn
      e1 = Equal.cong(Nat, Nat,
        x => Nat.add(x, Nat.add(b2, n)),
        Nat.add(a, b1), Nat.add(b1, a), nat_add_commutes(a, b1))
      e2 = Equal.cong(Nat, Nat,
        x => Nat.add(Nat.add(b1, a), x),
        Nat.add(b2, n), Nat.add(n, b2), nat_add_commutes(b2, n))
      Equal.trans(Nat,
        Nat.add(Nat.add(a, b1), Nat.add(b2, n)),
        Nat.add(Nat.add(b1, a), Nat.add(b2, n)),
        Nat.add(Nat.add(b1, a), Nat.add(n, b2)),
        e1, e2)

law signed_add_associates:
  for a: Coeff
  for b: Coeff
  for c: Coeff
  {coeff_forward(coeff_add(coeff_add(a, b), c), coeff_add(a, coeff_add(b, c)))
    == coeff_backward(coeff_add(coeff_add(a, b), c), coeff_add(a, coeff_add(b, c))) : Nat}

def signed_add_associates(a, b, c):
  match a b c:
    case Coeff{ap, an} Coeff{bp, bn} Coeff{cp, cn}:
      +p1 = ap
      +n1 = an
      +p2 = bp
      +n2 = bn
      +p3 = cp
      +n3 = cn
      e1 = Equal.cong(Nat, Nat,
        x => Nat.add(x, Nat.add(n1, Nat.add(n2, n3))),
        Nat.add(Nat.add(p1, p2), p3),
        Nat.add(p1, Nat.add(p2, p3)),
        nat_add_associates(p1, p2, p3))
      e2 = Equal.cong(Nat, Nat,
        x => Nat.add(Nat.add(p1, Nat.add(p2, p3)), x),
        Nat.add(n1, Nat.add(n2, n3)),
        Nat.add(Nat.add(n1, n2), n3),
        Equal.sym(Nat,
          Nat.add(Nat.add(n1, n2), n3),
          Nat.add(n1, Nat.add(n2, n3)),
          nat_add_associates(n1, n2, n3)))
      Equal.trans(Nat,
        Nat.add(Nat.add(Nat.add(p1, p2), p3), Nat.add(n1, Nat.add(n2, n3))),
        Nat.add(Nat.add(p1, Nat.add(p2, p3)), Nat.add(n1, Nat.add(n2, n3))),
        Nat.add(Nat.add(p1, Nat.add(p2, p3)), Nat.add(Nat.add(n1, n2), n3)),
        e1, e2)

law signed_add_zero:
  for a: Coeff
  {coeff_forward(coeff_add(a, coeff_zero()), a)
    == coeff_backward(coeff_add(a, coeff_zero()), a) : Nat}

def signed_add_zero(a):
  match a:
    case Coeff{ap, an}:
      +p = ap
      +n = an
      e1 = Equal.cong(Nat, Nat,
        x => Nat.add(x, n),
        Nat.add(p, 0n), p, nat_add_zero(p))
      e2 = Equal.cong(Nat, Nat,
        x => Nat.add(p, x),
        Nat.add(n, 0n), n, nat_add_zero(n))
      Equal.trans(Nat,
        Nat.add(Nat.add(p, 0n), n),
        Nat.add(p, n),
        Nat.add(p, Nat.add(n, 0n)),
        e1,
        Equal.sym(Nat,
          Nat.add(p, Nat.add(n, 0n)),
          Nat.add(p, n),
          e2))

law signed_add_inverse_zero:
  for a: Coeff
  {coeff_forward(coeff_add(a, coeff_negate(a)), coeff_zero())
    == coeff_backward(coeff_add(a, coeff_negate(a)), coeff_zero()) : Nat}

def signed_add_inverse_zero(a):
  match a:
    case Coeff{ap, an}:
      +p = ap
      +n = an
      Equal.trans(Nat,
        Nat.add(Nat.add(p, n), 0n),
        Nat.add(p, n),
        Nat.add(n, p),
        nat_add_zero(Nat.add(p, n)),
        nat_add_commutes(p, n))

law opposite_signs_cancel:
  for m: Nat
  {coeff_forward(
      coeff_add(Coeff{m, 0n}, Coeff{0n, m}),
      coeff_zero())
    == coeff_backward(
      coeff_add(Coeff{m, 0n}, Coeff{0n, m}),
      coeff_zero()) : Nat}

def opposite_signs_cancel(m):
  +mm = m
  Equal.trans(Nat,
    Nat.add(Nat.add(mm, 0n), 0n),
    Nat.add(mm, 0n),
    mm,
    nat_add_zero(Nat.add(mm, 0n)),
    nat_add_zero(mm))

law signed_negate_involutes:
  for a: Coeff
  {coeff_forward(coeff_negate(coeff_negate(a)), a)
    == coeff_backward(coeff_negate(coeff_negate(a)), a) : Nat}

def signed_negate_involutes(a):
  match a:
    case Coeff{ap, an}:
      {==}

# ---------------------------------------------------------------------------
# BL-4 lifted to a keyed signed program, over the full coefficient lattice.
# ---------------------------------------------------------------------------

type SignedProgram is Data:
  SignedProgram{coeff: Coeff}

def signed_merge(p: SignedProgram, q: SignedProgram) -> SignedProgram:
  match p q:
    case SignedProgram{a} SignedProgram{b}:
      SignedProgram{coeff_add(a, b)}

def signed_invert(p: SignedProgram) -> SignedProgram:
  match p:
    case SignedProgram{a}:
      SignedProgram{coeff_negate(a)}

def signed_zero_program() -> SignedProgram:
  SignedProgram{coeff_zero()}

def signed_program_forward(p: SignedProgram, q: SignedProgram) -> Nat:
  match p q:
    case SignedProgram{a} SignedProgram{b}:
      coeff_forward(a, b)

def signed_program_backward(p: SignedProgram, q: SignedProgram) -> Nat:
  match p q:
    case SignedProgram{a} SignedProgram{b}:
      coeff_backward(a, b)

law signed_merge_commutes:
  for p: SignedProgram
  for q: SignedProgram
  {signed_program_forward(signed_merge(p, q), signed_merge(q, p))
    == signed_program_backward(signed_merge(p, q), signed_merge(q, p)) : Nat}

def signed_merge_commutes(p, q):
  match p q:
    case SignedProgram{a} SignedProgram{b}:
      signed_add_commutes(a, b)

law signed_merge_associates:
  for p: SignedProgram
  for q: SignedProgram
  for r: SignedProgram
  {signed_program_forward(signed_merge(signed_merge(p, q), r),
      signed_merge(p, signed_merge(q, r)))
    == signed_program_backward(signed_merge(signed_merge(p, q), r),
      signed_merge(p, signed_merge(q, r))) : Nat}

def signed_merge_associates(p, q, r):
  match p q r:
    case SignedProgram{a} SignedProgram{b} SignedProgram{c}:
      signed_add_associates(a, b, c)

law signed_merge_zero:
  for p: SignedProgram
  {signed_program_forward(signed_merge(p, signed_zero_program()), p)
    == signed_program_backward(signed_merge(p, signed_zero_program()), p) : Nat}

def signed_merge_zero(p):
  match p:
    case SignedProgram{a}:
      signed_add_zero(a)

law signed_merge_inverse_zero:
  for p: SignedProgram
  {signed_program_forward(signed_merge(p, signed_invert(p)), signed_zero_program())
    == signed_program_backward(signed_merge(p, signed_invert(p)), signed_zero_program()) : Nat}

def signed_merge_inverse_zero(p):
  match p:
    case SignedProgram{a}:
      signed_add_inverse_zero(a)
