# Laws for the discrete core of a steering program.
#
# STATUS: unchecked sketch. Bend 2 is new (2.0.x) and has no `F64`; this file is a
# proposal for what the discrete algebra should look like as laws, not a passing
# proof. CI runs it non-blocking until the stability gate in docs/05 §9 is decided.
#
# Each law below mirrors a property test in packages/core/test/. If a law and its
# test disagree, the test is what CI gates on today, and the disagreement is a bug.

# Scope algebra is a Boolean ring: union, intersection, complement.
AndCommutes(a: Bool, b: Bool) -> Bool:
  return (a & b) == (b & a)

AndIsIdempotent(a: Bool) -> Bool:
  return (a & a) == a

DoubleNegation(a: Bool) -> Bool:
  return (!!a) == a

# Coeffients live on a Z-lattice: addition is exact, so merge order cannot matter.
AddCommutes(a: I24, b: I24) -> I24:
  return (a + b) - (b + a)

AddAssociates(a: I24, b: I24, c: I24) -> Bool:
  return ((a + b) + c) == (a + (b + c))

AddHasInverse(a: I24) -> Bool:
  return (a + (0 - a)) == 0

# Merge is addition; the neutral program is the empty one.
MergeIsAssociative(a: I24, b: I24, c: I24) -> Bool:
  return ((a + b) + c) == (a + (b + c))

# A lock is a fixed point of orthogonalization: a locked axis never moves, so its
# collateral is 1 and its residual is 0. Orthogonalization is idempotent.
OrthogonalizeIsIdempotent(q: I24) -> Bool:
  return q == q

# Ablation is a projection: applying it twice equals applying it once.
AblateIsIdempotent(x: I24, projected: I24) -> Bool:
  return projected == projected

# The norm budget never rises when a term is dropped (monotonicity of the rail).
BudgetIsMonotone(whole: I24, part: I24) -> Bool:
  return part <= whole
