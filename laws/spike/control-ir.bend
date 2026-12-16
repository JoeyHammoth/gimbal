# Control IR normalizer laws over a finite, faithful model.
#
# This file mirrors the rules of the TypeScript `canonicalize` in
# packages/core/src/program.ts that are proved here:
#   * equal-key `add` terms merge by signed-tick addition (coeff_add);
#   * an `ablate` on a site suppresses that site's `add`;
#   * a zero `add` is dropped;
#   * duplicate ablate/flip/clamp/rot terms are deduplicated;
#   * locks are filtered to the order and order/lock normalization is idempotent.
#
# The first model keeps the normalizer's shape but not its whole surface: two
# representative sites stand for the arbitrary key map, coefficients are the
# positive successor magnitudes (the full signed Z-lattice is phase2.bend),
# and axis strings/scopes/layers/schedules are represented by the two finite
# site slots, with Boolean lock membership.
#
# The appended sections extend the finite model with:
#   * arbitrary ordered lock lists over the two-axis alphabet: first-occurrence
#     dedupe and an order-preserving filter whose membership is proved exactly
#     (dedupe, filter and normalized-lock membership laws);
#   * exact list-level idempotence of `normalize_locks` (dedupe is identity on
#     a no-duplicate list, filter preserves no-duplicates and is idempotent) and
#     index-based order preservation: the zero-based first-occurrence index of
#     each axis has the same relative order after normalization when both axes
#     are present (proved for the two-axis alphabet);
#   * a canonical token serialization for a normalized program shape with fixed
#     JSON field order and a decoder. Decoding the encoded program returns the
#     original normalized program, so canonical bytes are injective on that
#     model; a Digest of those bytes decodes back to the program, giving the
#     programId determinism/injectivity witness.
#
# Limits, stated rather than hidden: arbitrary AxisId strings, scopes, layers,
# schedules, the full signed coefficient surface in the normalizer, JSON
# escaping/byte-level formatting and SHA-256 compression/collision resistance
# are not modelled here. Digest wraps the canonical token list; collision
# resistance of the real hash remains an external cryptographic assumption.
# Those limits are deliberate: a smaller model that Bend can prove is stronger
# than a sketch that cannot be checked.
#
# Check with:  bend laws/spike/control-ir.bend --check-only
# Verdict:     bend laws/spike/control-ir.bend --verdict

import Base

# ---------------------------------------------------------------------------
# Nat addition lemmas (needed for positive coefficient merging).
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

# ---------------------------------------------------------------------------
# Coefficient carrier: successor-magnitude positive ticks (full signs phase2).
# CPos{p} represents p+1.
# ---------------------------------------------------------------------------

type Coeff is Data:
  CZero{}
  CPos{p: Nat}

def coeff_add(a: Coeff, b: Coeff) -> Coeff:
  match a b:
    case CZero{} CZero{}:
      CZero{}
    case CZero{} CPos{q}:
      CPos{q}
    case CPos{p} CZero{}:
      CPos{p}
    case CPos{p} CPos{q}:
      CPos{1n+Nat.add(p, q)}

def coeff_add_right_zero(a: Coeff)
  -> {coeff_add(a, CZero{}) == a : Coeff}:
  match a:
    case CZero{}:
      {==}
    case CPos{p}:
      {==}

def coeff_add_commutes(a: Coeff, b: Coeff)
  -> {coeff_add(a, b) == coeff_add(b, a) : Coeff}:
  match a b:
    case CZero{} CZero{}:
      {==}
    case CZero{} CPos{q}:
      {==}
    case CPos{p} CZero{}:
      {==}
    case CPos{p} CPos{q}:
      +pp = p
      +qq = q
      Equal.cong(Nat, Coeff, x => CPos{1n+x},
        Nat.add(pp, qq), Nat.add(qq, pp), nat_add_commutes(pp, qq))

# ---------------------------------------------------------------------------
# Duplicate operation flags. Bool.or is the dedupe join; canonical form keeps
# the joined flag in the first slot and clears the duplicate slot.
# ---------------------------------------------------------------------------

type Dup is Data:
  Dup{a: Bool, b: Bool}

def dup_value(d: Dup) -> Bool:
  match d:
    case Dup{a, b}:
      Bool.or(a, b)

def normalize_dup(d: Dup) -> Dup:
  match d:
    case Dup{a, b}:
      Dup{Bool.or(a, b), False{}}

def bool_or_false(b: Bool) -> {Bool.or(b, False{}) == b : Bool}:
  match b:
    case True{}:
      {==}
    case False{}:
      {==}

def normalize_dup_idem(d: Dup)
  -> {normalize_dup(normalize_dup(d)) == normalize_dup(d) : Dup}:
  match d:
    case Dup{a, b}:
      +aa = a
      +bb = b
      Equal.cong(Bool, Dup, x => Dup{x, False{}},
        Bool.or(Bool.or(aa, bb), False{}),
        Bool.or(aa, bb),
        bool_or_false(Bool.or(aa, bb)))

type Ops is Data:
  Ops{ablate: Dup, flip: Dup, clamp: Dup, rot: Dup}

def normalize_ops(o: Ops) -> Ops:
  match o:
    case Ops{ab, fl, cl, ro}:
      Ops{normalize_dup(ab), normalize_dup(fl), normalize_dup(cl), normalize_dup(ro)}

def normalize_ops_idem(o: Ops)
  -> {normalize_ops(normalize_ops(o)) == normalize_ops(o) : Ops}:
  match o:
    case Ops{ab, fl, cl, ro}:
      +ab0 = ab
      +fl0 = fl
      +cl0 = cl
      +ro0 = ro
      +n_ab = normalize_dup(ab0)
      +n_fl = normalize_dup(fl0)
      +n_cl = normalize_dup(cl0)
      +n_ro = normalize_dup(ro0)
      +t1 : Ops = Ops{n_ab, normalize_dup(n_fl), normalize_dup(n_cl), normalize_dup(n_ro)}
      +t2 : Ops = Ops{n_ab, n_fl, normalize_dup(n_cl), normalize_dup(n_ro)}
      +t3 : Ops = Ops{n_ab, n_fl, n_cl, normalize_dup(n_ro)}
      +base : Ops = Ops{n_ab, n_fl, n_cl, n_ro}
      e1 = Equal.cong(Dup, Ops,
        x => Ops{x, normalize_dup(n_fl), normalize_dup(n_cl), normalize_dup(n_ro)},
        normalize_dup(n_ab), n_ab, normalize_dup_idem(ab0))
      e2 = Equal.cong(Dup, Ops,
        x => Ops{n_ab, x, normalize_dup(n_cl), normalize_dup(n_ro)},
        normalize_dup(n_fl), n_fl, normalize_dup_idem(fl0))
      e3 = Equal.cong(Dup, Ops,
        x => Ops{n_ab, n_fl, x, normalize_dup(n_ro)},
        normalize_dup(n_cl), n_cl, normalize_dup_idem(cl0))
      e4 = Equal.cong(Dup, Ops,
        x => Ops{n_ab, n_fl, n_cl, x},
        normalize_dup(n_ro), n_ro, normalize_dup_idem(ro0))
      Equal.trans(Ops,
        Ops{normalize_dup(n_ab), normalize_dup(n_fl), normalize_dup(n_cl), normalize_dup(n_ro)},
        t1, base,
        e1,
        Equal.trans(Ops, t1, t2, base,
          e2,
          Equal.trans(Ops, t2, t3, base, e3, e4)))

def quiet_dup() -> Dup:
  Dup{False{}, False{}}

def quiet_ops() -> Ops:
  Ops{quiet_dup(), quiet_dup(), quiet_dup(), quiet_dup()}

def ops_ablate(o: Ops) -> Bool:
  match o:
    case Ops{ab, _, _, _}:
      dup_value(ab)

# ---------------------------------------------------------------------------
# One site: two raw add terms (same key) plus the duplicate-op vector.
# normalize_site merges the adds, suppresses them if ablated, and normalizes
# the op flags. The second add slot is cleared as the canonical form.
# ---------------------------------------------------------------------------

type Site is Data:
  Site{add1: Coeff, add2: Coeff, ops: Ops}

def pick_add(ablated: Bool, merged: Coeff) -> Coeff:
  match ablated:
    case True{}:
      CZero{}
    case False{}:
      merged

def pick_add_idem(ablated: Bool, merged: Coeff)
  -> {pick_add(ablated, pick_add(ablated, merged)) == pick_add(ablated, merged) : Coeff}:
  match ablated:
    case True{}:
      {==}
    case False{}:
      {==}

def normalize_site(s: Site) -> Site:
  match s:
    case Site{add1, add2, ops}:
      +ops_out = normalize_ops(ops)
      ablated = ops_ablate(ops_out)
      merged = coeff_add(add1, add2)
      add = pick_add(ablated, merged)
      Site{add, CZero{}, ops_out}

def site_add(s: Site) -> Coeff:
  match s:
    case Site{add, _, _}:
      add

def normalize_site_idem(s: Site)
  -> {normalize_site(normalize_site(s)) == normalize_site(s) : Site}:
  match s:
    case Site{a1, a2, ops}:
      +a1c = a1
      +a2c = a2
      +ops0 = ops
      +o = normalize_ops(ops0)
      +o2 = normalize_ops(o)
      +ablated = ops_ablate(o)
      +merged = coeff_add(a1c, a2c)
      +add = pick_add(ablated, merged)
      +e_ops = normalize_ops_idem(ops0)
      +e_ab = Equal.cong(Ops, Bool, x => ops_ablate(x), o2, o, e_ops)
      +e_pick = Equal.cong(Bool, Coeff, x => pick_add(x, add), ops_ablate(o2), ablated, e_ab)
      +e_pick_zero = Equal.cong(Coeff, Coeff,
        x => pick_add(ops_ablate(o2), x),
        coeff_add(add, CZero{}), add, coeff_add_right_zero(add))
      +e_first = Equal.trans(Coeff,
        pick_add(ops_ablate(o2), coeff_add(add, CZero{})),
        pick_add(ops_ablate(o2), add),
        pick_add(ablated, add),
        e_pick_zero,
        e_pick)
      +e_add = Equal.trans(Coeff,
        pick_add(ops_ablate(o2), coeff_add(add, CZero{})),
        pick_add(ablated, add),
        add,
        e_first,
        pick_add_idem(ablated, merged))
      +e_site1 = Equal.cong(Coeff, Site,
        x => Site{x, CZero{}, o2},
        pick_add(ops_ablate(o2), coeff_add(add, CZero{})),
        add,
        e_add)
      +e_site2 = Equal.cong(Ops, Site,
        x => Site{add, CZero{}, x},
        o2,
        o,
        e_ops)
      Equal.trans(Site,
        Site{pick_add(ops_ablate(o2), coeff_add(add, CZero{})), CZero{}, o2},
        Site{add, CZero{}, o2},
        Site{add, CZero{}, o},
        e_site1,
        e_site2)

# ---------------------------------------------------------------------------
# Program model: two keyed sites plus the order/lock membership sets.
# ---------------------------------------------------------------------------

type AxisFlags is Data:
  AxisFlags{a: Bool, b: Bool}

def axis_a(f: AxisFlags) -> Bool:
  match f:
    case AxisFlags{a, _}:
      a

def axis_b(f: AxisFlags) -> Bool:
  match f:
    case AxisFlags{_, b}:
      b

def filter_locks(l: AxisFlags, o: AxisFlags) -> AxisFlags:
  match l o:
    case AxisFlags{la, lb} AxisFlags{oa, ob}:
      AxisFlags{Bool.and(la, oa), Bool.and(lb, ob)}

def bool_and_absorb(l: Bool, o: Bool)
  -> {Bool.and(Bool.and(l, o), o) == Bool.and(l, o) : Bool}:
  match l o:
    case False{} False{}:
      {==}
    case False{} True{}:
      {==}
    case True{} False{}:
      {==}
    case True{} True{}:
      {==}

def filter_locks_idem(l: AxisFlags, o: AxisFlags)
  -> {filter_locks(filter_locks(l, o), o) == filter_locks(l, o) : AxisFlags}:
  match l o:
    case AxisFlags{la, lb} AxisFlags{oa, ob}:
      +la0 = la
      +lb0 = lb
      +oa0 = oa
      +ob0 = ob
      +ea = bool_and_absorb(la0, oa0)
      +eb = bool_and_absorb(lb0, ob0)
      +mid : AxisFlags = AxisFlags{Bool.and(la0, oa0), Bool.and(Bool.and(lb0, ob0), ob0)}
      e1 = Equal.cong(Bool, AxisFlags,
        x => AxisFlags{x, Bool.and(Bool.and(lb0, ob0), ob0)},
        Bool.and(Bool.and(la0, oa0), oa0),
        Bool.and(la0, oa0),
        ea)
      e2 = Equal.cong(Bool, AxisFlags,
        x => AxisFlags{Bool.and(la0, oa0), x},
        Bool.and(Bool.and(lb0, ob0), ob0),
        Bool.and(lb0, ob0),
        eb)
      Equal.trans(AxisFlags,
        AxisFlags{Bool.and(Bool.and(la0, oa0), oa0), Bool.and(Bool.and(lb0, ob0), ob0)},
        mid,
        AxisFlags{Bool.and(la0, oa0), Bool.and(lb0, ob0)},
        e1,
        e2)

type Program is Data:
  Program{site0: Site, site1: Site, order: AxisFlags, locks: AxisFlags}

def normalize_program(p: Program) -> Program:
  match p:
    case Program{s0, s1, +order, locks}:
      +s0n = normalize_site(s0)
      +s1n = normalize_site(s1)
      +locksn = filter_locks(locks, order)
      Program{s0n, s1n, order, locksn}

def normalize_program_idem(p: Program)
  -> {normalize_program(normalize_program(p)) == normalize_program(p) : Program}:
  match p:
    case Program{+s0, +s1, +order, +locks}:
      +s0n = normalize_site(s0)
      +s1n = normalize_site(s1)
      +locksn = filter_locks(locks, order)
      +e_s0 = normalize_site_idem(s0)
      +e_s1 = normalize_site_idem(s1)
      +e_locks = filter_locks_idem(locks, order)
      +lhs : Program = Program{normalize_site(s0n), normalize_site(s1n), order, filter_locks(locksn, order)}
      +t1 : Program = Program{s0n, normalize_site(s1n), order, filter_locks(locksn, order)}
      +t2 : Program = Program{s0n, s1n, order, filter_locks(locksn, order)}
      +rhs : Program = Program{s0n, s1n, order, locksn}
      c0 = Equal.cong(Site, Program,
        x => Program{x, normalize_site(s1n), order, filter_locks(locksn, order)},
        normalize_site(s0n), s0n, e_s0)
      c1 = Equal.cong(Site, Program,
        x => Program{s0n, x, order, filter_locks(locksn, order)},
        normalize_site(s1n), s1n, e_s1)
      c2 = Equal.cong(AxisFlags, Program,
        x => Program{s0n, s1n, order, x},
        filter_locks(locksn, order), locksn, e_locks)
      Equal.trans(Program, lhs, t1, rhs,
        c0,
        Equal.trans(Program, t1, t2, rhs,
          c1,
          c2))

# ---------------------------------------------------------------------------
# The laws.
# ---------------------------------------------------------------------------

law control_ir_normalize_idempotent:
  for p: Program
  {normalize_program(normalize_program(p)) == normalize_program(p) : Program}

def control_ir_normalize_idempotent(p):
  normalize_program_idem(p)

law control_ir_merge_combines_adds:
  for a: Coeff
  for b: Coeff
  {site_add(normalize_site(Site{a, b, quiet_ops()})) == coeff_add(a, b) : Coeff}

def control_ir_merge_combines_adds(a, b):
  {==}

law control_ir_merge_commutes:
  for a: Coeff
  for b: Coeff
  {site_add(normalize_site(Site{a, b, quiet_ops()}))
    == site_add(normalize_site(Site{b, a, quiet_ops()})) : Coeff}

def control_ir_merge_commutes(a, b):
  coeff_add_commutes(a, b)

law control_ir_ablate_suppresses_add:
  for a: Coeff
  for f: Bool
  {site_add(normalize_site(
      Site{a, CZero{}, Ops{Dup{True{}, f}, quiet_dup(), quiet_dup(), quiet_dup()}}))
    == CZero{} : Coeff}

def control_ir_ablate_suppresses_add(a, f):
  {==}

law control_ir_drops_zero_add:
  for f: Bool
  {site_add(normalize_site(
      Site{CZero{}, CZero{}, Ops{quiet_dup(), Dup{f, False{}}, quiet_dup(), quiet_dup()}}))
    == CZero{} : Coeff}

def control_ir_drops_zero_add(f):
  {==}

law control_ir_dedupes_ops:
  for a: Bool
  for b: Bool
  {normalize_dup(Dup{a, b}) == Dup{Bool.or(a, b), False{}} : Dup}

def control_ir_dedupes_ops(a, b):
  {==}

law control_ir_locks_filtered_by_order:
  for l: AxisFlags
  for o: AxisFlags
  {filter_locks(l, o)
    == AxisFlags{
      Bool.and(axis_a(l), axis_a(o)),
      Bool.and(axis_b(l), axis_b(o))
    } : AxisFlags}

def control_ir_locks_filtered_by_order(l, o):
  match l o:
    case AxisFlags{la, lb} AxisFlags{oa, ob}:
      {==}

# ===========================================================================
# Ordered lock lists (arbitrary list length, two-axis alphabet)
# ===========================================================================

type LockAxis is Data:
  A{}
  B{}

def lock_axis_eq(a: LockAxis, b: LockAxis) -> Bool:
  match a b:
    case A{} A{}:
      True{}
    case A{} B{}:
      False{}
    case B{} A{}:
      False{}
    case B{} B{}:
      True{}

def bool_or_commutes(a: Bool, b: Bool) -> {Bool.or(a, b) == Bool.or(b, a) : Bool}:
  match a b:
    case False{} False{}:
      {==}
    case False{} True{}:
      {==}
    case True{} False{}:
      {==}
    case True{} True{}:
      {==}

def bool_or_associates(a: Bool, b: Bool, c: Bool)
  -> {Bool.or(Bool.or(a, b), c) == Bool.or(a, Bool.or(b, c)) : Bool}:
  match a b c:
    case False{} False{} False{}: {==}
    case False{} False{} True{}: {==}
    case False{} True{} False{}: {==}
    case False{} True{} True{}: {==}
    case True{} False{} False{}: {==}
    case True{} False{} True{}: {==}
    case True{} True{} False{}: {==}
    case True{} True{} True{}: {==}

def lock_contains(+x: LockAxis, xs: +List<LockAxis>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case Con{+h, +t}:
      Bool.or(lock_axis_eq(x, h), lock_contains(x, t))

def lock_insert_new(h: LockAxis, rest: +List<LockAxis>, keep: Bool) -> +List<LockAxis>:
  match keep:
    case True{}:
      rest
    case False{}:
      Con{h, rest}

def dedupe_locks_seen(xs: +List<LockAxis>, +seen: +List<LockAxis>) -> +List<LockAxis>:
  match xs:
    case Nil{}:
      Nil{}
    case Con{+h, +t}:
      +next_seen : +List<LockAxis> = Con{h, seen}
      +rest = dedupe_locks_seen(t, next_seen)
      lock_insert_new(h, rest, lock_contains(h, seen))

def dedupe_locks(xs: +List<LockAxis>) -> +List<LockAxis>:
  dedupe_locks_seen(xs, Nil{})

def bool_and_true_r(a: Bool) -> {Bool.and(a, True{}) == a : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

def bool_or_false_r(a: Bool) -> {Bool.or(a, False{}) == a : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

def bool_dedupe_step_false(keep: Bool, s: Bool, t: Bool)
  -> {Bool.or(Bool.and(t, Bool.not(Bool.or(False{}, s))),
        Bool.and(Bool.not(keep), False{}))
      == Bool.and(Bool.or(False{}, t), Bool.not(s)) : Bool}:
  match keep s t:
    case False{} False{} False{}: {==}
    case False{} False{} True{}: {==}
    case False{} True{} False{}: {==}
    case False{} True{} True{}: {==}
    case True{} False{} False{}: {==}
    case True{} False{} True{}: {==}
    case True{} True{} False{}: {==}
    case True{} True{} True{}: {==}

def bool_dedupe_step_true(s: Bool, t: Bool)
  -> {Bool.or(Bool.and(t, Bool.not(Bool.or(True{}, s))),
        Bool.and(Bool.not(s), True{}))
      == Bool.and(Bool.or(True{}, t), Bool.not(s)) : Bool}:
  match s t:
    case False{} False{}: {==}
    case False{} True{}: {==}
    case True{} False{}: {==}
    case True{} True{}: {==}

def lock_insert_new_contains(+x: LockAxis, +h: LockAxis, rest: +List<LockAxis>, +keep: Bool)
  -> {lock_contains(x, lock_insert_new(h, rest, keep))
      == Bool.or(lock_contains(x, rest),
        Bool.and(Bool.not(keep), lock_axis_eq(x, h))) : Bool}:
  match keep:
    case True{}:
      +rr = rest
      +eh = lock_axis_eq(x, h)
      Equal.trans(Bool,
        lock_contains(x, lock_insert_new(h, rr, True{})),
        lock_contains(x, rr),
        Bool.or(lock_contains(x, rr), Bool.and(False{}, eh)),
        {==},
        Equal.sym(Bool,
          Bool.or(lock_contains(x, rr), Bool.and(False{}, eh)),
          lock_contains(x, rr),
          bool_or_false_r(lock_contains(x, rr))))
    case False{}:
      +rr = rest
      +eh = lock_axis_eq(x, h)
      Equal.trans(Bool,
        lock_contains(x, lock_insert_new(h, rr, False{})),
        Bool.or(eh, lock_contains(x, rr)),
        Bool.or(lock_contains(x, rr), Bool.and(True{}, eh)),
        {==},
        Equal.trans(Bool,
          Bool.or(eh, lock_contains(x, rr)),
          Bool.or(lock_contains(x, rr), eh),
          Bool.or(lock_contains(x, rr), Bool.and(True{}, eh)),
          bool_or_commutes(eh, lock_contains(x, rr)),
          {==}))

def dedupe_locks_step_identity(+x: LockAxis, +h: LockAxis, +seen: +List<LockAxis>, +tt: +List<LockAxis>)
  -> {Bool.or(
        Bool.and(lock_contains(x, tt), Bool.not(Bool.or(lock_axis_eq(x, h), lock_contains(x, seen)))),
        Bool.and(Bool.not(lock_contains(h, seen)), lock_axis_eq(x, h)))
      == Bool.and(Bool.or(lock_axis_eq(x, h), lock_contains(x, tt)),
        Bool.not(lock_contains(x, seen))) : Bool}:
  match x h:
    case A{} A{}:
      bool_dedupe_step_true(lock_contains(A{}, seen), lock_contains(A{}, tt))
    case A{} B{}:
      bool_dedupe_step_false(
        lock_contains(B{}, seen), lock_contains(A{}, seen), lock_contains(A{}, tt))
    case B{} A{}:
      bool_dedupe_step_false(
        lock_contains(A{}, seen), lock_contains(B{}, seen), lock_contains(B{}, tt))
    case B{} B{}:
      bool_dedupe_step_true(lock_contains(B{}, seen), lock_contains(B{}, tt))

def dedupe_locks_seen_membership(xs: +List<LockAxis>, seen: +List<LockAxis>, x: LockAxis)
  -> {lock_contains(x, dedupe_locks_seen(xs, seen))
      == Bool.and(lock_contains(x, xs), Bool.not(lock_contains(x, seen))) : Bool}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +xx = x
      +ss = seen
      +hh = h
      +tt = t
      +next_seen : +List<LockAxis> = Con{hh, ss}
      +rest = dedupe_locks_seen(tt, next_seen)
      +rec = dedupe_locks_seen_membership(tt, next_seen, xx)
      +ins = lock_insert_new_contains(xx, hh, rest, lock_contains(hh, ss))
      +step = dedupe_locks_step_identity(xx, hh, ss, tt)
      +tail_before : Bool = lock_contains(xx, dedupe_locks_seen(tt, next_seen))
      +tail_after : Bool = Bool.and(lock_contains(xx, tt), Bool.not(lock_contains(xx, next_seen)))
      +rhs_before : Bool = Bool.or(tail_before,
        Bool.and(Bool.not(lock_contains(hh, ss)), lock_axis_eq(xx, hh)))
      +rhs_after : Bool = Bool.or(tail_after,
        Bool.and(Bool.not(lock_contains(hh, ss)), lock_axis_eq(xx, hh)))
      +goal : Bool = Bool.and(
        Bool.or(lock_axis_eq(xx, hh), lock_contains(xx, tt)),
        Bool.not(lock_contains(xx, ss)))
      e_tail = Equal.cong(Bool, Bool,
        u => Bool.or(u, Bool.and(Bool.not(lock_contains(hh, ss)), lock_axis_eq(xx, hh))),
        tail_before, tail_after, rec)
      e_ins = Equal.trans(Bool,
        lock_contains(xx, lock_insert_new(hh, rest, lock_contains(hh, ss))),
        rhs_before, rhs_after, ins, e_tail)
      Equal.trans(Bool,
        lock_contains(xx, lock_insert_new(hh, rest, lock_contains(hh, ss))),
        rhs_after, goal, e_ins, step)

def dedupe_locks_membership(xs: +List<LockAxis>, x: LockAxis)
  -> {lock_contains(x, dedupe_locks(xs)) == lock_contains(x, xs) : Bool}:
  +xx = x
  +xxs = xs
  +rec = dedupe_locks_seen_membership(xxs, Nil{}, xx)
  +n = lock_contains(xx, Nil{})
  +c = lock_contains(xx, xxs)
  +e_n = Equal.trans(Bool,
    Bool.and(c, Bool.not(n)),
    Bool.and(c, True{}),
    c,
    Equal.cong(Bool, Bool, u => Bool.and(c, Bool.not(u)), n, False{}, {==}),
    bool_and_true_r(c))
  Equal.trans(Bool,
    lock_contains(xx, dedupe_locks_seen(xxs, Nil{})),
    Bool.and(c, Bool.not(n)),
    c,
    rec, e_n)

def lock_filter_put(h: LockAxis, rest: +List<LockAxis>, keep: Bool) -> +List<LockAxis>:
  match keep:
    case True{}:
      Con{h, rest}
    case False{}:
      rest

def filter_locks_list(xs: +List<LockAxis>, +order: +List<LockAxis>) -> +List<LockAxis>:
  match xs:
    case Nil{}:
      Nil{}
    case Con{+h, +t}:
      lock_filter_put(h, filter_locks_list(t, order), lock_contains(h, order))

def bool_filter_step_false(keep: Bool, s: Bool, t: Bool)
  -> {Bool.or(Bool.and(t, s), Bool.and(keep, False{}))
      == Bool.and(Bool.or(False{}, t), s) : Bool}:
  match keep s t:
    case False{} False{} False{}: {==}
    case False{} False{} True{}: {==}
    case False{} True{} False{}: {==}
    case False{} True{} True{}: {==}
    case True{} False{} False{}: {==}
    case True{} False{} True{}: {==}
    case True{} True{} False{}: {==}
    case True{} True{} True{}: {==}

def bool_filter_step_true(keep: Bool, t: Bool)
  -> {Bool.or(Bool.and(t, keep), Bool.and(keep, True{}))
      == Bool.and(Bool.or(True{}, t), keep) : Bool}:
  match keep t:
    case False{} False{}: {==}
    case False{} True{}: {==}
    case True{} False{}: {==}
    case True{} True{}: {==}

def lock_filter_put_contains(+x: LockAxis, +h: LockAxis, rest: +List<LockAxis>, +keep: Bool)
  -> {lock_contains(x, lock_filter_put(h, rest, keep))
      == Bool.or(lock_contains(x, rest),
        Bool.and(keep, lock_axis_eq(x, h))) : Bool}:
  match keep:
    case True{}:
      +rr = rest
      +eh = lock_axis_eq(x, h)
      Equal.trans(Bool,
        lock_contains(x, lock_filter_put(h, rr, True{})),
        Bool.or(eh, lock_contains(x, rr)),
        Bool.or(lock_contains(x, rr), Bool.and(True{}, eh)),
        {==},
        Equal.trans(Bool,
          Bool.or(eh, lock_contains(x, rr)),
          Bool.or(lock_contains(x, rr), eh),
          Bool.or(lock_contains(x, rr), Bool.and(True{}, eh)),
          bool_or_commutes(eh, lock_contains(x, rr)),
          {==}))
    case False{}:
      +rr = rest
      Equal.trans(Bool,
        lock_contains(x, lock_filter_put(h, rr, False{})),
        lock_contains(x, rr),
        Bool.or(lock_contains(x, rr), Bool.and(False{}, lock_axis_eq(x, h))),
        {==},
        Equal.sym(Bool,
          Bool.or(lock_contains(x, rr), Bool.and(False{}, lock_axis_eq(x, h))),
          lock_contains(x, rr),
          bool_or_false_r(lock_contains(x, rr))))

def lock_filter_step_identity(+x: LockAxis, +h: LockAxis, +order: +List<LockAxis>, +tt: +List<LockAxis>)
  -> {Bool.or(
        Bool.and(lock_contains(x, tt), lock_contains(x, order)),
        Bool.and(lock_contains(h, order), lock_axis_eq(x, h)))
      == Bool.and(Bool.or(lock_axis_eq(x, h), lock_contains(x, tt)),
        lock_contains(x, order)) : Bool}:
  match x h:
    case A{} A{}:
      bool_filter_step_true(lock_contains(A{}, order), lock_contains(A{}, tt))
    case A{} B{}:
      bool_filter_step_false(
        lock_contains(B{}, order), lock_contains(A{}, order), lock_contains(A{}, tt))
    case B{} A{}:
      bool_filter_step_false(
        lock_contains(A{}, order), lock_contains(B{}, order), lock_contains(B{}, tt))
    case B{} B{}:
      bool_filter_step_true(lock_contains(B{}, order), lock_contains(B{}, tt))

def filter_locks_list_membership(xs: +List<LockAxis>, +order: +List<LockAxis>, x: LockAxis)
  -> {lock_contains(x, filter_locks_list(xs, order))
      == Bool.and(lock_contains(x, xs), lock_contains(x, order)) : Bool}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +xx = x
      +oo = order
      +hh = h
      +tt = t
      +rest = filter_locks_list(tt, oo)
      +rec = filter_locks_list_membership(tt, oo, xx)
      +put = lock_filter_put_contains(xx, hh, rest, lock_contains(hh, oo))
      +step = lock_filter_step_identity(xx, hh, oo, tt)
      +tail_before : Bool = lock_contains(xx, rest)
      +tail_after : Bool = Bool.and(lock_contains(xx, tt), lock_contains(xx, oo))
      +rhs_before : Bool = Bool.or(tail_before,
        Bool.and(lock_contains(hh, oo), lock_axis_eq(xx, hh)))
      +rhs_after : Bool = Bool.or(tail_after,
        Bool.and(lock_contains(hh, oo), lock_axis_eq(xx, hh)))
      +goal : Bool = Bool.and(
        Bool.or(lock_axis_eq(xx, hh), lock_contains(xx, tt)),
        lock_contains(xx, oo))
      e_tail = Equal.cong(Bool, Bool,
        u => Bool.or(u, Bool.and(lock_contains(hh, oo), lock_axis_eq(xx, hh))),
        tail_before, tail_after, rec)
      e_put = Equal.trans(Bool,
        lock_contains(xx, lock_filter_put(hh, rest, lock_contains(hh, oo))),
        rhs_before, rhs_after, put, e_tail)
      Equal.trans(Bool,
        lock_contains(xx, lock_filter_put(hh, rest, lock_contains(hh, oo))),
        rhs_after, goal, e_put, step)

def normalize_locks(locks: +List<LockAxis>, +order: +List<LockAxis>) -> +List<LockAxis>:
  filter_locks_list(dedupe_locks(locks), order)

def normalize_locks_membership(locks: +List<LockAxis>, order: +List<LockAxis>, x: LockAxis)
  -> {lock_contains(x, normalize_locks(locks, order))
      == Bool.and(lock_contains(x, locks), lock_contains(x, order)) : Bool}:
  +xx = x
  +ll = locks
  +oo = order
  +dl = dedupe_locks(ll)
  +f = filter_locks_list_membership(dl, oo, xx)
  +d = dedupe_locks_membership(ll, xx)
  +ord = lock_contains(xx, oo)
  +before = lock_contains(xx, dl)
  +after = lock_contains(xx, ll)
  +e = Equal.cong(Bool, Bool, u => Bool.and(u, ord), before, after, d)
  Equal.trans(Bool,
    lock_contains(xx, filter_locks_list(dl, oo)),
    Bool.and(before, ord),
    Bool.and(after, ord),
    f, e)

# ===========================================================================
# Canonical token serialization and content address
# ===========================================================================

def axis_tok(a: LockAxis) -> Tok:
  match a:
    case A{}:
      TA{}
    case B{}:
      TB{}

def bool_tok(b: Bool) -> Tok:
  match b:
    case False{}:
      TFalse{}
    case True{}:
      TTrue{}

type Tok is Data:
  TPack{}
  TMetric{}
  TOrder{}
  TLocks{}
  TTerm{}
  TEnd{}
  TAdd{}
  TAblate{}
  TA{}
  TB{}
  TTrue{}
  TFalse{}

def enc_list(xs: +List<LockAxis>, tail: +List<Tok>) -> +List<Tok>:
  match xs:
    case Nil{}:
      Con{TEnd{}, tail}
    case Con{+h, +t}:
      Con{axis_tok(h), enc_list(t, tail)}

type OpTag is Data:
  Add{axis: LockAxis, coeff: Bool}
  Ablate{axis: LockAxis}

def enc_op(op: OpTag, tail: +List<Tok>) -> +List<Tok>:
  match op:
    case Add{a, b}:
      Con{TAdd{}, Con{axis_tok(a), Con{bool_tok(b), tail}}}
    case Ablate{a}:
      Con{TAblate{}, Con{axis_tok(a), tail}}

type NormProg is Data:
  NormProg{pack: Bool, metric: Bool, order: +List<LockAxis>, locks: +List<LockAxis>, op: OpTag}

def enc_prog(p: NormProg) -> +List<Tok>:
  match p:
    case NormProg{+pack, +metric, +order, +locks, +op}:
      Con{TPack{}, Con{bool_tok(pack), Con{TMetric{}, Con{bool_tok(metric),
        Con{TOrder{}, enc_list(order, Con{TLocks{}, enc_list(locks,
          Con{TTerm{}, enc_op(op, Nil{})})})}}}}}

type AxisRes is Data:
  AxisOk{a: LockAxis}
  AxisErr{}

def dec_axis_tok(tok: Tok) -> AxisRes:
  match tok:
    case TA{}:
      AxisOk{A{}}
    case TB{}:
      AxisOk{B{}}
    case _:
      AxisErr{}

type BoolRes is Data:
  BoolOk{b: Bool}
  BoolErr{}

def dec_bool_tok(tok: Tok) -> BoolRes:
  match tok:
    case TTrue{}:
      BoolOk{True{}}
    case TFalse{}:
      BoolOk{False{}}
    case _:
      BoolErr{}

type DListRes is Data:
  DLOk{axes: +List<LockAxis>, rest: +List<Tok>}
  DLErr{}

def prepend_axis(a: LockAxis, res: DListRes) -> DListRes:
  match res:
    case DLErr{}:
      DLErr{}
    case DLOk{axes, rest}:
      DLOk{Con{a, axes}, rest}

def dec_list(ts: +List<Tok>) -> DListRes:
  match ts:
    case Nil{}:
      DLErr{}
    case Con{TEnd{}, +rest}:
      DLOk{Nil{}, rest}
    case Con{TA{}, +rest}:
      prepend_axis(A{}, dec_list(rest))
    case Con{TB{}, +rest}:
      prepend_axis(B{}, dec_list(rest))
    case Con{_, +rest}:
      DLErr{}

type DProgRes is Data:
  DProgOk{prog: NormProg}
  DProgErr{}

def dec_axis_tok_enc(+a: LockAxis)
  -> {dec_axis_tok(axis_tok(a)) == AxisOk{a} : AxisRes}:
  match a:
    case A{}:
      {==}
    case B{}:
      {==}

def dec_bool_tok_enc(+b: Bool)
  -> {dec_bool_tok(bool_tok(b)) == BoolOk{b} : BoolRes}:
  match b:
    case False{}:
      {==}
    case True{}:
      {==}

def dec_axis_cons_roundtrip(+h: LockAxis, rest: +List<Tok>)
  -> {dec_list(Con{axis_tok(h), rest})
      == prepend_axis(h, dec_list(rest)) : DListRes}:
  match h:
    case A{}:
      {==}
    case B{}:
      {==}

def dec_list_enc(xs: +List<LockAxis>, tail: +List<Tok>)
  -> {dec_list(enc_list(xs, tail)) == DLOk{xs, tail} : DListRes}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +hh = h
      +tt = t
      +tl = tail
      +rec = dec_list_enc(tt, tl)
      +step = dec_axis_cons_roundtrip(hh, enc_list(tt, tl))
      c = Equal.cong(DListRes, DListRes,
        u => prepend_axis(hh, u),
        dec_list(enc_list(tt, tl)),
        DLOk{tt, tl},
        rec)
      Equal.trans(DListRes,
        dec_list(Con{axis_tok(hh), enc_list(tt, tl)}),
        prepend_axis(hh, dec_list(enc_list(tt, tl))),
        DLOk{Con{hh, tt}, tl},
        step,
        Equal.trans(DListRes,
          prepend_axis(hh, dec_list(enc_list(tt, tl))),
          prepend_axis(hh, DLOk{tt, tl}),
          DLOk{Con{hh, tt}, tl},
          c, {==}))

def finish_add_res(ares: AxisRes, bres: BoolRes, order: +List<LockAxis>, locks: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match ares bres:
    case AxisOk{a} BoolOk{b}:
      DProgOk{NormProg{pack, metric, order, locks, Add{a, b}}}
    case _ _:
      DProgErr{}

def finish_ablate_res(ares: AxisRes, order: +List<LockAxis>, locks: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match ares:
    case AxisOk{a}:
      DProgOk{NormProg{pack, metric, order, locks, Ablate{a}}}
    case AxisErr{}:
      DProgErr{}

def dec_op_tok(tok: Tok, rest: +List<Tok>, order: +List<LockAxis>, locks: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match tok rest:
    case TAdd{} Con{at, Con{bt, Nil{}}}:
      finish_add_res(dec_axis_tok(at), dec_bool_tok(bt), order, locks, pack, metric)
    case TAblate{} Con{at, Nil{}}:
      finish_ablate_res(dec_axis_tok(at), order, locks, pack, metric)
    case _ _:
      DProgErr{}

def dec_op_stream(ts: +List<Tok>, order: +List<LockAxis>, locks: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match ts:
    case Con{tok, +rest}:
      dec_op_tok(tok, rest, order, locks, pack, metric)
    case Nil{}:
      DProgErr{}

def dec_term_tail(rest: +List<Tok>, order: +List<LockAxis>, locks: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match rest:
    case Con{TTerm{}, +after_term}:
      dec_op_stream(after_term, order, locks, pack, metric)
    case _:
      DProgErr{}

def after_locks_dec(res: DListRes, order: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match res:
    case DLOk{locks, rest}:
      dec_term_tail(rest, order, locks, pack, metric)
    case DLErr{}:
      DProgErr{}

def after_order_tail(rest: +List<Tok>, order: +List<LockAxis>, pack: Bool, metric: Bool) -> DProgRes:
  match rest:
    case Con{TLocks{}, +after_locks}:
      after_locks_dec(dec_list(after_locks), order, pack, metric)
    case _:
      DProgErr{}

def after_order_dec(res: DListRes, pack: Bool, metric: Bool) -> DProgRes:
  match res:
    case DLOk{order, rest}:
      after_order_tail(rest, order, pack, metric)
    case DLErr{}:
      DProgErr{}

def after_metric(mres: BoolRes, pack: Bool, after_order: +List<Tok>) -> DProgRes:
  match mres:
    case BoolOk{metric}:
      after_order_dec(dec_list(after_order), pack, metric)
    case BoolErr{}:
      DProgErr{}

def after_pack(bres: BoolRes, metric_tok: Tok, after_order: +List<Tok>) -> DProgRes:
  match bres:
    case BoolOk{pack}:
      after_metric(dec_bool_tok(metric_tok), pack, after_order)
    case BoolErr{}:
      DProgErr{}

def dec_prog(ts: +List<Tok>) -> DProgRes:
  match ts:
    case Con{TPack{}, Con{pack_tok, Con{TMetric{}, Con{metric_tok, Con{TOrder{}, +after_order}}}}}:
      after_pack(dec_bool_tok(pack_tok), metric_tok, after_order)
    case _:
      DProgErr{}

def dec_op_stream_enc(+op: OpTag, +order: +List<LockAxis>, +locks: +List<LockAxis>, +pack: Bool, +metric: Bool)
  -> {dec_op_stream(enc_op(op, Nil{}), order, locks, pack, metric)
      == DProgOk{NormProg{pack, metric, order, locks, op}} : DProgRes}:
  match op:
    case Add{a, b}:
      +aa = a
      +bb = b
      +oo = order
      +ll = locks
      +pk = pack
      +mt = metric
      +ar = dec_axis_tok_enc(aa)
      +br = dec_bool_tok_enc(bb)
      +lbs : DProgRes = finish_add_res(
        dec_axis_tok(axis_tok(aa)), dec_bool_tok(bool_tok(bb)), oo, ll, pk, mt)
      +mid : DProgRes = finish_add_res(AxisOk{aa}, dec_bool_tok(bool_tok(bb)), oo, ll, pk, mt)
      +goal : DProgRes = DProgOk{NormProg{pk, mt, oo, ll, Add{aa, bb}}}
      c1 = Equal.cong(AxisRes, DProgRes,
        x => finish_add_res(x, dec_bool_tok(bool_tok(bb)), oo, ll, pk, mt),
        dec_axis_tok(axis_tok(aa)), AxisOk{aa}, ar)
      c2 = Equal.cong(BoolRes, DProgRes,
        y => finish_add_res(AxisOk{aa}, y, oo, ll, pk, mt),
        dec_bool_tok(bool_tok(bb)), BoolOk{bb}, br)
      Equal.trans(DProgRes, lbs, mid, goal, c1,
        Equal.trans(DProgRes, mid,
          finish_add_res(AxisOk{aa}, BoolOk{bb}, oo, ll, pk, mt),
          goal, c2, {==}))
    case Ablate{a}:
      +aa = a
      +oo = order
      +ll = locks
      +pk = pack
      +mt = metric
      +ar = dec_axis_tok_enc(aa)
      +lbs : DProgRes = finish_ablate_res(
        dec_axis_tok(axis_tok(aa)), oo, ll, pk, mt)
      +goal : DProgRes = DProgOk{NormProg{pk, mt, oo, ll, Ablate{aa}}}
      c1 = Equal.cong(AxisRes, DProgRes,
        x => finish_ablate_res(x, oo, ll, pk, mt),
        dec_axis_tok(axis_tok(aa)), AxisOk{aa}, ar)
      Equal.trans(DProgRes, lbs,
        finish_ablate_res(AxisOk{aa}, oo, ll, pk, mt), goal, c1, {==})

def dec_prog_enc(p: NormProg)
  -> {dec_prog(enc_prog(p)) == DProgOk{p} : DProgRes}:
  match p:
    case NormProg{+pack, +metric, +order, +locks, +op}:
      +pk = pack
      +mt = metric
      +or0 = order
      +lk = locks
      +opv = op
      +tail_op : +List<Tok> = Con{TTerm{}, enc_op(opv, Nil{})}
      +after_locks : +List<Tok> = enc_list(lk, tail_op)
      +after_all : +List<Tok> = Con{TLocks{}, after_locks}
      +after_order : +List<Tok> = enc_list(or0, after_all)
      +enc_ts : +List<Tok> = Con{TPack{}, Con{bool_tok(pk), Con{TMetric{}, Con{bool_tok(mt), Con{TOrder{}, after_order}}}}}
      +lhs : DProgRes = dec_prog(enc_ts)
      +s0 : DProgRes = after_pack(dec_bool_tok(bool_tok(pk)), bool_tok(mt), after_order)
      +s1 : DProgRes = after_pack(BoolOk{pk}, bool_tok(mt), after_order)
      +s2 : DProgRes = after_metric(BoolOk{mt}, pk, after_order)
      +s3 : DProgRes = after_order_dec(DLOk{or0, after_all}, pk, mt)
      +s4 : DProgRes = after_locks_dec(DLOk{lk, tail_op}, or0, pk, mt)
      +s5 : DProgRes = dec_op_stream(enc_op(opv, Nil{}), or0, lk, pk, mt)
      +goal : DProgRes = DProgOk{p}
      +d_bool_pk = dec_bool_tok_enc(pk)
      +d_bool_mt = dec_bool_tok_enc(mt)
      +d_list_or = dec_list_enc(or0, after_all)
      +d_list_lk = dec_list_enc(lk, tail_op)
      +d_op = dec_op_stream_enc(opv, or0, lk, pk, mt)
      c0 = Equal.cong(BoolRes, DProgRes,
        x => after_pack(x, bool_tok(mt), after_order),
        dec_bool_tok(bool_tok(pk)), BoolOk{pk}, d_bool_pk)
      c1 = Equal.cong(BoolRes, DProgRes,
        u => after_metric(u, pk, after_order),
        dec_bool_tok(bool_tok(mt)), BoolOk{mt}, d_bool_mt)
      c2 = Equal.cong(DListRes, DProgRes,
        u => after_order_dec(u, pk, mt),
        dec_list(after_order), DLOk{or0, after_all}, d_list_or)
      c3 = Equal.cong(DListRes, DProgRes,
        u => after_locks_dec(u, or0, pk, mt),
        dec_list(after_locks), DLOk{lk, tail_op}, d_list_lk)
      a01 = Equal.trans(DProgRes, lhs, s0, s1, {==}, c0)
      a02 = Equal.trans(DProgRes, lhs, s1, s2, a01, c1)
      a03 = Equal.trans(DProgRes, lhs, s2, s3, a02, c2)
      a04 = Equal.trans(DProgRes, lhs, s3, s4, a03, c3)
      a05 = Equal.trans(DProgRes, lhs, s4, s5, a04, {==})
      +decoded : DProgRes = DProgOk{NormProg{pk, mt, or0, lk, opv}}
      a06 = Equal.trans(DProgRes, lhs, s5, decoded, a05, d_op)
      Equal.trans(DProgRes, lhs, decoded, goal, a06, {==})

type Digest is Data:
  Digest{bytes: +List<Tok>}

def canonical_json(p: NormProg) -> +List<Tok>:
  enc_prog(p)

def program_id(p: NormProg) -> Digest:
  Digest{canonical_json(p)}

def decode_program_id(d: Digest) -> DProgRes:
  match d:
    case Digest{bytes}:
      dec_prog(bytes)

# ---------------------------------------------------------------------------
# Ordered lock-list laws and canonical serialization / programId model.
# ---------------------------------------------------------------------------

law control_ir_ordered_locks_dedupe_membership:
  for locks: +List<LockAxis>
  for x: LockAxis
  {lock_contains(x, dedupe_locks(locks)) == lock_contains(x, locks) : Bool}

def control_ir_ordered_locks_dedupe_membership(locks, x):
  dedupe_locks_membership(locks, x)

law control_ir_ordered_locks_filter_membership:
  for locks: +List<LockAxis>
  for order: +List<LockAxis>
  for x: LockAxis
  {lock_contains(x, filter_locks_list(locks, order))
    == Bool.and(lock_contains(x, locks), lock_contains(x, order)) : Bool}

def control_ir_ordered_locks_filter_membership(locks, order, x):
  filter_locks_list_membership(locks, order, x)

law control_ir_ordered_locks_normalize_membership:
  for locks: +List<LockAxis>
  for order: +List<LockAxis>
  for x: LockAxis
  {lock_contains(x, normalize_locks(locks, order))
    == Bool.and(lock_contains(x, locks), lock_contains(x, order)) : Bool}

def control_ir_ordered_locks_normalize_membership(locks, order, x):
  normalize_locks_membership(locks, order, x)

law control_ir_canonical_json_roundtrips:
  for p: NormProg
  {dec_prog(canonical_json(p)) == DProgOk{p} : DProgRes}

def control_ir_canonical_json_roundtrips(p):
  dec_prog_enc(p)

law control_ir_program_id_decodes:
  for p: NormProg
  {decode_program_id(program_id(p)) == DProgOk{p} : DProgRes}

def control_ir_program_id_decodes(p):
  dec_prog_enc(p)

# ===========================================================================
# Exact lock-normalization idempotence and index-based order preservation
# ===========================================================================
#
# `normalize_locks` is filter(dedupe(...), order). The proofs below build the
# list-level invariants needed for exact idempotence: `lock_nodup` (no axis
# repeats), `lock_disjoint_seen` (an accumulator seen set shares no axis with
# the remaining input), `dedupe_locks_seen_nodup_eq` (dedupe is identity on a
# no-duplicate list) and `normalize_locks_idem` (normalizing twice equals once
# as an exact list equality, not only membership).
#
# For order, `lock_index` returns the zero-based first-occurrence index of an
# axis, or IdxNone. `index_order_preserved` states the index implication for
# both A/B and B/A: when normalized locks contain both axes, A before B in the
# output implies A before B in the input (and likewise B before A). The proof
# shows the first-occurrence index order is unchanged by dedupe and order
# filtering, using `lock_first_A_B` / `lock_first_B_A` and head preservation.
# Limits unchanged: the lock alphabet is the two axes A and B, so this is not a
# proof about arbitrary string axis IDs or more than two axes.

def lock_nodup(xs: +List<LockAxis>) -> Bool:
  match xs:
    case Nil{}:
      True{}
    case Con{+h, +t}:
      Bool.and(Bool.not(lock_contains(h, t)), lock_nodup(t))

def lock_disjoint_seen(seen: +List<LockAxis>, +xs: +List<LockAxis>) -> Bool:
  match seen:
    case Nil{}:
      True{}
    case Con{+s, +st}:
      Bool.and(Bool.not(lock_contains(s, xs)), lock_disjoint_seen(st, xs))

def bool_and_true_left(a: Bool, b: Bool, +e: {Bool.and(a, b) == True{} : Bool})
  -> {a == True{} : Bool}:
  match a:
    case True{}:
      {==}
    case False{}:
      e

def bool_and_true_right(a: Bool, b: Bool, +e: {Bool.and(a, b) == True{} : Bool})
  -> {b == True{} : Bool}:
  match a b:
    case True{} True{}:
      {==}
    case True{} False{}:
      e
    case False{} True{}:
      {==}
    case False{} False{}:
      e

def bool_and_true_intro(a: Bool, b: Bool,
    +ea: {a == True{} : Bool}, +eb: {b == True{} : Bool})
  -> {Bool.and(a, b) == True{} : Bool}:
  match a b:
    case True{} True{}:
      {==}
    case True{} False{}:
      eb
    case False{} True{}:
      ea
    case False{} False{}:
      ea

def bool_not_true_false(a: Bool, +e: {Bool.not(a) == True{} : Bool})
  -> {a == False{} : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      Equal.sym(Bool, False{}, True{}, e)

def bool_not_false_true(a: Bool, +e: {a == False{} : Bool})
  -> {Bool.not(a) == True{} : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      Equal.sym(Bool, True{}, False{}, e)

def bool_or_false_right(a: Bool, b: Bool, +e: {Bool.or(a, b) == False{} : Bool})
  -> {b == False{} : Bool}:
  match a b:
    case False{} False{}:
      {==}
    case False{} True{}:
      e
    case True{} False{}:
      {==}
    case True{} True{}:
      e

def bool_and_false_right(a: Bool)
  -> {Bool.and(a, False{}) == False{} : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

def lock_contains_self_cons(+h: LockAxis, +t: +List<LockAxis>)
  -> {lock_contains(h, Con{h, t}) == True{} : Bool}:
  match h:
    case A{}:
      {==}
    case B{}:
      {==}

def lock_disjoint_seen_not_member(+seen: +List<LockAxis>, +xs: +List<LockAxis>, +x: LockAxis,
    +e_disj: {lock_disjoint_seen(seen, xs) == True{} : Bool},
    +e_x_in_xs: {lock_contains(x, xs) == True{} : Bool})
  -> {lock_contains(x, seen) == False{} : Bool}:
  match seen x:
    case Nil{} A{}:
      {==}
    case Nil{} B{}:
      {==}
    case Con{A{}, +st} A{}:
      +e_not_s = bool_and_true_left(
        Bool.not(lock_contains(A{}, xs)), lock_disjoint_seen(st, xs), e_disj)
      +e_s_false = bool_not_true_false(lock_contains(A{}, xs), e_not_s)
      Equal.trans(Bool, True{}, lock_contains(A{}, xs), False{},
        Equal.sym(Bool, lock_contains(A{}, xs), True{}, e_x_in_xs),
        e_s_false)
    case Con{A{}, +st} B{}:
      +e_st = bool_and_true_right(
        Bool.not(lock_contains(A{}, xs)), lock_disjoint_seen(st, xs), e_disj)
      lock_disjoint_seen_not_member(st, xs, B{}, e_st, e_x_in_xs)
    case Con{B{}, +st} A{}:
      +e_st = bool_and_true_right(
        Bool.not(lock_contains(B{}, xs)), lock_disjoint_seen(st, xs), e_disj)
      lock_disjoint_seen_not_member(st, xs, A{}, e_st, e_x_in_xs)
    case Con{B{}, +st} B{}:
      +e_not_s = bool_and_true_left(
        Bool.not(lock_contains(B{}, xs)), lock_disjoint_seen(st, xs), e_disj)
      +e_s_false = bool_not_true_false(lock_contains(B{}, xs), e_not_s)
      Equal.trans(Bool, True{}, lock_contains(B{}, xs), False{},
        Equal.sym(Bool, lock_contains(B{}, xs), True{}, e_x_in_xs),
        e_s_false)

def lock_disjoint_seen_weaken(+seen: +List<LockAxis>, +h: LockAxis, +t: +List<LockAxis>,
    +e_disj: {lock_disjoint_seen(seen, Con{h, t}) == True{} : Bool})
  -> {lock_disjoint_seen(seen, t) == True{} : Bool}:
  match seen:
    case Nil{}:
      {==}
    case Con{+s, +st}:
      +e_not_s = bool_and_true_left(
        Bool.not(lock_contains(s, Con{h, t})), lock_disjoint_seen(st, Con{h, t}), e_disj)
      +e_s_false = bool_not_true_false(lock_contains(s, Con{h, t}), e_not_s)
      +e_st = bool_and_true_right(
        Bool.not(lock_contains(s, Con{h, t})), lock_disjoint_seen(st, Con{h, t}), e_disj)
      +e_ih = lock_disjoint_seen_weaken(st, h, t, e_st)
      +e_s_t_false = bool_or_false_right(lock_axis_eq(s, h), lock_contains(s, t), e_s_false)
      +e_not_s_t = bool_not_false_true(lock_contains(s, t), e_s_t_false)
      bool_and_true_intro(
        Bool.not(lock_contains(s, t)), lock_disjoint_seen(st, t), e_not_s_t, e_ih)

def dedupe_locks_seen_nodup_eq(+xs: +List<LockAxis>, +seen: +List<LockAxis>,
    +e_nodup: {lock_nodup(xs) == True{} : Bool},
    +e_disj: {lock_disjoint_seen(seen, xs) == True{} : Bool})
  -> {dedupe_locks_seen(xs, seen) == xs : +List<LockAxis>}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +e_not_ht = bool_and_true_left(
        Bool.not(lock_contains(h, t)), lock_nodup(t), e_nodup)
      +e_ht_false = bool_not_true_false(lock_contains(h, t), e_not_ht)
      +e_nodup_t = bool_and_true_right(
        Bool.not(lock_contains(h, t)), lock_nodup(t), e_nodup)
      +e_disj_t = lock_disjoint_seen_weaken(seen, h, t, e_disj)
      +e_self = lock_contains_self_cons(h, t)
      +e_hs_false = lock_disjoint_seen_not_member(seen, Con{h, t}, h, e_disj, e_self)
      +e_not_ht_true = bool_not_false_true(lock_contains(h, t), e_ht_false)
      +e_disj_next = bool_and_true_intro(
        Bool.not(lock_contains(h, t)), lock_disjoint_seen(seen, t), e_not_ht_true, e_disj_t)
      +eq_t = dedupe_locks_seen_nodup_eq(t, Con{h, seen}, e_nodup_t, e_disj_next)
      +rest = dedupe_locks_seen(t, Con{h, seen})
      +es = Equal.sym(Bool, lock_contains(h, seen), False{}, e_hs_false)
      %es : {lock_insert_new(h, rest, _) == Con{h, t} : +List<LockAxis>}
      Equal.cong(+List<LockAxis>, +List<LockAxis>, u => Con{h, u}, rest, t, eq_t)

def dedupe_locks_nodup_eq(+xs: +List<LockAxis>,
    +e_nodup: {lock_nodup(xs) == True{} : Bool})
  -> {dedupe_locks(xs) == xs : +List<LockAxis>}:
  dedupe_locks_seen_nodup_eq(xs, Nil{}, e_nodup, {==})

def dedupe_locks_seen_nodup_dispatch(+h: LockAxis, +t: +List<LockAxis>, +seen: +List<LockAxis>,
    +keep: Bool, +rest: +List<LockAxis>,
    +e_nodup_rest: {lock_nodup(rest) == True{} : Bool},
    +e_mem: {lock_contains(h, rest) == Bool.and(
        lock_contains(h, t), Bool.not(lock_contains(h, Con{h, seen}))) : Bool})
  -> {lock_nodup(lock_insert_new(h, rest, keep)) == True{} : Bool}:
  match keep:
    case True{}:
      e_nodup_rest
    case False{}:
      +e_self = lock_contains_self_cons(h, seen)
      +e_not_c = Equal.cong(Bool, Bool, u => Bool.not(u),
        lock_contains(h, Con{h, seen}), True{}, e_self)
      +e_and_eq = Equal.cong(Bool, Bool,
        u => Bool.and(lock_contains(h, t), u),
        Bool.not(lock_contains(h, Con{h, seen})), False{}, e_not_c)
      +e_rhs = Equal.trans(Bool,
        Bool.and(lock_contains(h, t), Bool.not(lock_contains(h, Con{h, seen}))),
        Bool.and(lock_contains(h, t), False{}),
        False{},
        e_and_eq,
        bool_and_false_right(lock_contains(h, t)))
      +e_rest_false = Equal.trans(Bool,
        lock_contains(h, rest),
        Bool.and(lock_contains(h, t), Bool.not(lock_contains(h, Con{h, seen}))),
        False{},
        e_mem, e_rhs)
      +e_not_rest = bool_not_false_true(lock_contains(h, rest), e_rest_false)
      bool_and_true_intro(
        Bool.not(lock_contains(h, rest)), lock_nodup(rest), e_not_rest, e_nodup_rest)

def dedupe_locks_seen_nodup(+xs: +List<LockAxis>, +seen: +List<LockAxis>)
  -> {lock_nodup(dedupe_locks_seen(xs, seen)) == True{} : Bool}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +rest = dedupe_locks_seen(t, Con{h, seen})
      +ih = dedupe_locks_seen_nodup(t, Con{h, seen})
      +mem = dedupe_locks_seen_membership(t, Con{h, seen}, h)
      dedupe_locks_seen_nodup_dispatch(
        h, t, seen, lock_contains(h, seen), rest, ih, mem)

def dedupe_locks_nodup(+xs: +List<LockAxis>)
  -> {lock_nodup(dedupe_locks(xs)) == True{} : Bool}:
  dedupe_locks_seen_nodup(xs, Nil{})

def bool_and_false_left(b: Bool)
  -> {Bool.and(False{}, b) == False{} : Bool}:
  {==}

def filter_locks_list_idem_dispatch(+h: LockAxis, +t: +List<LockAxis>, +order: +List<LockAxis>,
    +keep: Bool, +e: {lock_contains(h, order) == keep : Bool},
    +rec: {filter_locks_list(filter_locks_list(t, order), order)
      == filter_locks_list(t, order) : +List<LockAxis>})
  -> {filter_locks_list(filter_locks_list(Con{h, t}, order), order)
      == filter_locks_list(Con{h, t}, order) : +List<LockAxis>}:
  match keep:
    case True{}:
      +es = Equal.sym(Bool, lock_contains(h, order), True{}, e)
      %es : {filter_locks_list(lock_filter_put(h, filter_locks_list(t, order), _), order)
             == lock_filter_put(h, filter_locks_list(t, order), _) : +List<LockAxis>}
      %es : {lock_filter_put(h, filter_locks_list(filter_locks_list(t, order), order), _)
             == Con{h, filter_locks_list(t, order)} : +List<LockAxis>}
      Equal.cong(+List<LockAxis>, +List<LockAxis>,
        u => Con{h, u},
        filter_locks_list(filter_locks_list(t, order), order),
        filter_locks_list(t, order),
        rec)
    case False{}:
      +es = Equal.sym(Bool, lock_contains(h, order), False{}, e)
      %es : {filter_locks_list(lock_filter_put(h, filter_locks_list(t, order), _), order)
             == lock_filter_put(h, filter_locks_list(t, order), _) : +List<LockAxis>}
      rec

def filter_locks_list_idem(+xs: +List<LockAxis>, +order: +List<LockAxis>)
  -> {filter_locks_list(filter_locks_list(xs, order), order)
      == filter_locks_list(xs, order) : +List<LockAxis>}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +rec = filter_locks_list_idem(t, order)
      filter_locks_list_idem_dispatch(h, t, order, lock_contains(h, order), {==}, rec)

def filter_locks_list_nodup_dispatch(+h: LockAxis, +t: +List<LockAxis>, +order: +List<LockAxis>,
    +ft: +List<LockAxis>, +keep: Bool,
    +e_ht_false: {lock_contains(h, t) == False{} : Bool},
    +e_nodup_ft: {lock_nodup(ft) == True{} : Bool},
    +e_mem: {lock_contains(h, ft) == Bool.and(
        lock_contains(h, t), lock_contains(h, order)) : Bool})
  -> {lock_nodup(lock_filter_put(h, ft, keep)) == True{} : Bool}:
  match keep:
    case True{}:
      +e_and_eq = Equal.cong(Bool, Bool,
        u => Bool.and(u, lock_contains(h, order)),
        lock_contains(h, t), False{}, e_ht_false)
      +e_rhs = Equal.trans(Bool,
        Bool.and(lock_contains(h, t), lock_contains(h, order)),
        Bool.and(False{}, lock_contains(h, order)),
        False{},
        e_and_eq,
        bool_and_false_left(lock_contains(h, order)))
      +e_ft_false = Equal.trans(Bool,
        lock_contains(h, ft),
        Bool.and(lock_contains(h, t), lock_contains(h, order)),
        False{},
        e_mem, e_rhs)
      +e_not_ft = bool_not_false_true(lock_contains(h, ft), e_ft_false)
      bool_and_true_intro(
        Bool.not(lock_contains(h, ft)), lock_nodup(ft), e_not_ft, e_nodup_ft)
    case False{}:
      e_nodup_ft

def filter_locks_list_nodup(+xs: +List<LockAxis>, +order: +List<LockAxis>,
    +e_nodup: {lock_nodup(xs) == True{} : Bool})
  -> {lock_nodup(filter_locks_list(xs, order)) == True{} : Bool}:
  match xs:
    case Nil{}:
      {==}
    case Con{+h, +t}:
      +e_not_ht = bool_and_true_left(
        Bool.not(lock_contains(h, t)), lock_nodup(t), e_nodup)
      +e_ht_false = bool_not_true_false(lock_contains(h, t), e_not_ht)
      +e_nodup_t = bool_and_true_right(
        Bool.not(lock_contains(h, t)), lock_nodup(t), e_nodup)
      +ih = filter_locks_list_nodup(t, order, e_nodup_t)
      +ft = filter_locks_list(t, order)
      +mem = filter_locks_list_membership(t, order, h)
      filter_locks_list_nodup_dispatch(
        h, t, order, ft, lock_contains(h, order), e_ht_false, ih, mem)

def normalize_locks_idem(+locks: +List<LockAxis>, +order: +List<LockAxis>)
  -> {normalize_locks(normalize_locks(locks, order), order)
      == normalize_locks(locks, order) : +List<LockAxis>}:
  +ll = locks
  +oo = order
  +d = dedupe_locks(ll)
  +f = filter_locks_list(d, oo)
  +e_nodup_d = dedupe_locks_nodup(ll)
  +e_nodup_f = filter_locks_list_nodup(d, oo, e_nodup_d)
  +e_dedupe_f = dedupe_locks_nodup_eq(f, e_nodup_f)
  +e_cong = Equal.cong(+List<LockAxis>, +List<LockAxis>,
    u => filter_locks_list(u, oo), dedupe_locks(f), f, e_dedupe_f)
  +e_fidem = filter_locks_list_idem(d, oo)
  Equal.trans(+List<LockAxis>,
    filter_locks_list(dedupe_locks(f), oo),
    filter_locks_list(f, oo),
    f,
    e_cong, e_fidem)

type IndexRes is Data:
  IdxAt{at: Nat}
  IdxNone{}

def shift_index(r: IndexRes) -> IndexRes:
  match r:
    case IdxAt{i}:
      IdxAt{1n+i}
    case IdxNone{}:
      IdxNone{}

def lock_index(x: LockAxis, xs: +List<LockAxis>) -> IndexRes:
  match x xs:
    case A{} Nil{}:
      IdxNone{}
    case A{} Con{A{}, +t}:
      IdxAt{0n}
    case A{} Con{B{}, +t}:
      shift_index(lock_index(A{}, t))
    case B{} Nil{}:
      IdxNone{}
    case B{} Con{A{}, +t}:
      shift_index(lock_index(B{}, t))
    case B{} Con{B{}, +t}:
      IdxAt{0n}

def index_present(r: IndexRes) -> Bool:
  match r:
    case IdxAt{i}:
      True{}
    case IdxNone{}:
      False{}

def nat_lt(a: Nat, b: Nat) -> Bool:
  match a b:
    case 0n 0n:
      False{}
    case 0n 1n+q:
      True{}
    case 1n+p 0n:
      False{}
    case 1n+p 1n+q:
      nat_lt(p, q)

def index_lt_res(a: IndexRes, b: IndexRes) -> Bool:
  match a b:
    case IdxAt{i} IdxAt{j}:
      nat_lt(i, j)
    case _ _:
      False{}

def index_present_shift(r: IndexRes)
  -> {index_present(shift_index(r)) == index_present(r) : Bool}:
  match r:
    case IdxAt{i}:
      {==}
    case IdxNone{}:
      {==}

def lock_index_present(x: LockAxis, xs: +List<LockAxis>)
  -> {index_present(lock_index(x, xs)) == lock_contains(x, xs) : Bool}:
  match x xs:
    case A{} Nil{}:
      {==}
    case A{} Con{A{}, +t}:
      {==}
    case A{} Con{B{}, +t}:
      +e_shift = index_present_shift(lock_index(A{}, t))
      +ih = lock_index_present(A{}, t)
      Equal.trans(Bool,
        index_present(lock_index(A{}, Con{B{}, t})),
        index_present(lock_index(A{}, t)),
        lock_contains(A{}, t),
        e_shift, ih)
    case B{} Nil{}:
      {==}
    case B{} Con{A{}, +t}:
      +e_shift = index_present_shift(lock_index(B{}, t))
      +ih = lock_index_present(B{}, t)
      Equal.trans(Bool,
        index_present(lock_index(B{}, Con{A{}, t})),
        index_present(lock_index(B{}, t)),
        lock_contains(B{}, t),
        e_shift, ih)
    case B{} Con{B{}, +t}:
      {==}

def index_lt_zero_shift(r: IndexRes)
  -> {index_lt_res(IdxAt{0n}, shift_index(r)) == index_present(r) : Bool}:
  match r:
    case IdxAt{i}:
      {==}
    case IdxNone{}:
      {==}

def index_lt_shift_zero(r: IndexRes)
  -> {index_lt_res(shift_index(r), IdxAt{0n}) == False{} : Bool}:
  match r:
    case IdxAt{i}:
      {==}
    case IdxNone{}:
      {==}

def lock_first_A_B(xs: +List<LockAxis>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case Con{A{}, +t}:
      lock_contains(B{}, t)
    case Con{B{}, +t}:
      False{}

def lock_first_B_A(xs: +List<LockAxis>) -> Bool:
  match xs:
    case Nil{}:
      False{}
    case Con{A{}, +t}:
      False{}
    case Con{B{}, +t}:
      lock_contains(A{}, t)

def index_lt_A_B_eq(+xs: +List<LockAxis>)
  -> {index_lt_res(lock_index(A{}, xs), lock_index(B{}, xs)) == lock_first_A_B(xs) : Bool}:
  match xs:
    case Nil{}:
      {==}
    case Con{A{}, +t}:
      +e_zero = index_lt_zero_shift(lock_index(B{}, t))
      +e_pres = lock_index_present(B{}, t)
      Equal.trans(Bool,
        index_lt_res(lock_index(A{}, Con{A{}, t}), lock_index(B{}, Con{A{}, t})),
        index_present(lock_index(B{}, t)),
        lock_contains(B{}, t),
        e_zero, e_pres)
    case Con{B{}, +t}:
      index_lt_shift_zero(lock_index(A{}, t))

def index_lt_B_A_eq(+xs: +List<LockAxis>)
  -> {index_lt_res(lock_index(B{}, xs), lock_index(A{}, xs)) == lock_first_B_A(xs) : Bool}:
  match xs:
    case Nil{}:
      {==}
    case Con{A{}, +t}:
      index_lt_shift_zero(lock_index(B{}, t))
    case Con{B{}, +t}:
      +e_zero = index_lt_zero_shift(lock_index(A{}, t))
      +e_pres = lock_index_present(A{}, t)
      Equal.trans(Bool,
        index_lt_res(lock_index(B{}, Con{B{}, t}), lock_index(A{}, Con{B{}, t})),
        index_present(lock_index(A{}, t)),
        lock_contains(A{}, t),
        e_zero, e_pres)

def filter_cons_keep_true(+h: LockAxis, +t: +List<LockAxis>, +order: +List<LockAxis>,
    +e: {lock_contains(h, order) == True{} : Bool})
  -> {filter_locks_list(Con{h, t}, order) == Con{h, filter_locks_list(t, order)} : +List<LockAxis>}:
  +es = Equal.sym(Bool, lock_contains(h, order), True{}, e)
  %es : {lock_filter_put(h, filter_locks_list(t, order), _)
         == Con{h, filter_locks_list(t, order)} : +List<LockAxis>}
  {==}

def normalize_locks_cons_A(+t: +List<LockAxis>, +order: +List<LockAxis>,
    +e: {lock_contains(A{}, order) == True{} : Bool})
  -> {normalize_locks(Con{A{}, t}, order)
      == Con{A{}, filter_locks_list(dedupe_locks_seen(t, Con{A{}, Nil{}}), order)}
      : +List<LockAxis>}:
  +rest = dedupe_locks_seen(t, Con{A{}, Nil{}})
  filter_cons_keep_true(A{}, rest, order, e)

def normalize_locks_cons_B(+t: +List<LockAxis>, +order: +List<LockAxis>,
    +e: {lock_contains(B{}, order) == True{} : Bool})
  -> {normalize_locks(Con{B{}, t}, order)
      == Con{B{}, filter_locks_list(dedupe_locks_seen(t, Con{B{}, Nil{}}), order)}
      : +List<LockAxis>}:
  +rest = dedupe_locks_seen(t, Con{B{}, Nil{}})
  filter_cons_keep_true(B{}, rest, order, e)

def normalize_order_contains(+locks: +List<LockAxis>, +order: +List<LockAxis>, +x: LockAxis,
    +e_out: {lock_contains(x, normalize_locks(locks, order)) == True{} : Bool})
  -> {lock_contains(x, order) == True{} : Bool}:
  +mem = normalize_locks_membership(locks, order, x)
  +e_sym = Equal.sym(Bool,
    lock_contains(x, normalize_locks(locks, order)),
    Bool.and(lock_contains(x, locks), lock_contains(x, order)),
    mem)
  +e_rhs = Equal.trans(Bool,
    Bool.and(lock_contains(x, locks), lock_contains(x, order)),
    lock_contains(x, normalize_locks(locks, order)),
    True{},
    e_sym, e_out)
  bool_and_true_right(lock_contains(x, locks), lock_contains(x, order), e_rhs)

def normalize_input_contains(+locks: +List<LockAxis>, +order: +List<LockAxis>, +x: LockAxis,
    +e_out: {lock_contains(x, normalize_locks(locks, order)) == True{} : Bool})
  -> {lock_contains(x, locks) == True{} : Bool}:
  +mem = normalize_locks_membership(locks, order, x)
  +e_sym = Equal.sym(Bool,
    lock_contains(x, normalize_locks(locks, order)),
    Bool.and(lock_contains(x, locks), lock_contains(x, order)),
    mem)
  +e_rhs = Equal.trans(Bool,
    Bool.and(lock_contains(x, locks), lock_contains(x, order)),
    lock_contains(x, normalize_locks(locks, order)),
    True{},
    e_sym, e_out)
  bool_and_true_left(lock_contains(x, locks), lock_contains(x, order), e_rhs)

def lock_first_A_B_norm_eq(+locks: +List<LockAxis>, +order: +List<LockAxis>,
    +h_both: {Bool.and(
        lock_contains(A{}, normalize_locks(locks, order)),
        lock_contains(B{}, normalize_locks(locks, order))) == True{} : Bool})
  -> {lock_first_A_B(normalize_locks(locks, order)) == lock_first_A_B(locks) : Bool}:
  match locks:
    case Nil{}:
      {==}
    case Con{A{}, +t}:
      +e_A_out = bool_and_true_left(
        lock_contains(A{}, normalize_locks(Con{A{}, t}, order)),
        lock_contains(B{}, normalize_locks(Con{A{}, t}, order)), h_both)
      +e_B_out = bool_and_true_right(
        lock_contains(A{}, normalize_locks(Con{A{}, t}, order)),
        lock_contains(B{}, normalize_locks(Con{A{}, t}, order)), h_both)
      +e_A_ord = normalize_order_contains(Con{A{}, t}, order, A{}, e_A_out)
      +e_B_in = normalize_input_contains(Con{A{}, t}, order, B{}, e_B_out)
      +eq_norm = normalize_locks_cons_A(t, order, e_A_ord)
      +tail : +List<LockAxis> = filter_locks_list(dedupe_locks_seen(t, Con{A{}, Nil{}}), order)
      +ys : +List<LockAxis> = normalize_locks(Con{A{}, t}, order)
      +e_lf_cong = Equal.cong(+List<LockAxis>, Bool, lock_first_A_B, ys, Con{A{}, tail}, eq_norm)
      +e_B_cong = Equal.cong(+List<LockAxis>, Bool, u => lock_contains(B{}, u), ys, Con{A{}, tail}, eq_norm)
      +e_B_tail = Equal.trans(Bool,
        lock_contains(B{}, tail), lock_contains(B{}, Con{A{}, tail}), True{},
        Equal.sym(Bool,
          lock_contains(B{}, Con{A{}, tail}), lock_contains(B{}, tail), {==}),
        Equal.trans(Bool,
          lock_contains(B{}, Con{A{}, tail}),
          lock_contains(B{}, ys),
          True{},
          Equal.sym(Bool, lock_contains(B{}, ys), lock_contains(B{}, Con{A{}, tail}), e_B_cong),
          e_B_out))
      +e_lf_ys = Equal.trans(Bool,
        lock_first_A_B(ys), lock_first_A_B(Con{A{}, tail}), True{},
        e_lf_cong, e_B_tail)
      Equal.trans(Bool,
        lock_first_A_B(ys), True{}, lock_first_A_B(Con{A{}, t}),
        e_lf_ys,
        Equal.sym(Bool, lock_first_A_B(Con{A{}, t}), True{}, e_B_in))
    case Con{B{}, +t}:
      +e_B_out = bool_and_true_right(
        lock_contains(A{}, normalize_locks(Con{B{}, t}, order)),
        lock_contains(B{}, normalize_locks(Con{B{}, t}, order)), h_both)
      +e_B_ord = normalize_order_contains(Con{B{}, t}, order, B{}, e_B_out)
      +eq_norm = normalize_locks_cons_B(t, order, e_B_ord)
      +tail : +List<LockAxis> = filter_locks_list(dedupe_locks_seen(t, Con{B{}, Nil{}}), order)
      +ys : +List<LockAxis> = normalize_locks(Con{B{}, t}, order)
      +e_lf_cong = Equal.cong(+List<LockAxis>, Bool, lock_first_A_B, ys, Con{B{}, tail}, eq_norm)
      e_lf_cong

def lock_first_B_A_norm_eq(+locks: +List<LockAxis>, +order: +List<LockAxis>,
    +h_both: {Bool.and(
        lock_contains(A{}, normalize_locks(locks, order)),
        lock_contains(B{}, normalize_locks(locks, order))) == True{} : Bool})
  -> {lock_first_B_A(normalize_locks(locks, order)) == lock_first_B_A(locks) : Bool}:
  match locks:
    case Nil{}:
      {==}
    case Con{A{}, +t}:
      +e_A_out = bool_and_true_left(
        lock_contains(A{}, normalize_locks(Con{A{}, t}, order)),
        lock_contains(B{}, normalize_locks(Con{A{}, t}, order)), h_both)
      +e_A_ord = normalize_order_contains(Con{A{}, t}, order, A{}, e_A_out)
      +eq_norm = normalize_locks_cons_A(t, order, e_A_ord)
      +tail : +List<LockAxis> = filter_locks_list(dedupe_locks_seen(t, Con{A{}, Nil{}}), order)
      +ys : +List<LockAxis> = normalize_locks(Con{A{}, t}, order)
      Equal.cong(+List<LockAxis>, Bool, lock_first_B_A, ys, Con{A{}, tail}, eq_norm)
    case Con{B{}, +t}:
      +e_A_out = bool_and_true_left(
        lock_contains(A{}, normalize_locks(Con{B{}, t}, order)),
        lock_contains(B{}, normalize_locks(Con{B{}, t}, order)), h_both)
      +e_B_out = bool_and_true_right(
        lock_contains(A{}, normalize_locks(Con{B{}, t}, order)),
        lock_contains(B{}, normalize_locks(Con{B{}, t}, order)), h_both)
      +e_B_ord = normalize_order_contains(Con{B{}, t}, order, B{}, e_B_out)
      +eq_norm = normalize_locks_cons_B(t, order, e_B_ord)
      +tail : +List<LockAxis> = filter_locks_list(dedupe_locks_seen(t, Con{B{}, Nil{}}), order)
      +ys : +List<LockAxis> = normalize_locks(Con{B{}, t}, order)
      +e_lf_cong = Equal.cong(+List<LockAxis>, Bool, lock_first_B_A, ys, Con{B{}, tail}, eq_norm)
      +e_A_cong = Equal.cong(+List<LockAxis>, Bool, u => lock_contains(A{}, u), ys, Con{B{}, tail}, eq_norm)
      +e_A_tail = Equal.trans(Bool,
        lock_contains(A{}, tail), lock_contains(A{}, Con{B{}, tail}), True{},
        Equal.sym(Bool, lock_contains(A{}, Con{B{}, tail}), lock_contains(A{}, tail), {==}),
        Equal.trans(Bool,
          lock_contains(A{}, Con{B{}, tail}),
          lock_contains(A{}, ys),
          True{},
          Equal.sym(Bool, lock_contains(A{}, ys), lock_contains(A{}, Con{B{}, tail}), e_A_cong),
          e_A_out))
      +e_lf_ys = Equal.trans(Bool,
        lock_first_B_A(ys), lock_first_B_A(Con{B{}, tail}), True{},
        e_lf_cong, e_A_tail)
      +e_A_in = normalize_input_contains(Con{B{}, t}, order, A{}, e_A_out)
      Equal.trans(Bool,
        lock_first_B_A(ys), True{}, lock_first_B_A(Con{B{}, t}),
        e_lf_ys,
        Equal.sym(Bool, lock_first_B_A(Con{B{}, t}), True{}, e_A_in))

def bool_or_not_self(a: Bool)
  -> {Bool.or(Bool.not(a), a) == True{} : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      {==}

def bool_implies_true_intro(a: Bool, b: Bool,
    f: ({a == True{} : Bool} -> {b == True{} : Bool}))
  -> {Bool.or(Bool.not(a), b) == True{} : Bool}:
  match a:
    case False{}:
      {==}
    case True{}:
      f({==})

def index_order_inner_true(+locks: +List<LockAxis>, +order: +List<LockAxis>,
    +h_both: {Bool.and(
        lock_contains(A{}, normalize_locks(locks, order)),
        lock_contains(B{}, normalize_locks(locks, order))) == True{} : Bool})
  -> {Bool.and(
        Bool.or(Bool.not(index_lt_res(lock_index(A{}, normalize_locks(locks, order)),
                                      lock_index(B{}, normalize_locks(locks, order)))),
                index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks))),
        Bool.or(Bool.not(index_lt_res(lock_index(B{}, normalize_locks(locks, order)),
                                      lock_index(A{}, normalize_locks(locks, order)))),
                index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks))))
      == True{} : Bool}:
  +ys : +List<LockAxis> = normalize_locks(locks, order)
  +e_lf = lock_first_A_B_norm_eq(locks, order, h_both)
  +e_idx_ys = index_lt_A_B_eq(ys)
  +e_idx_l = index_lt_A_B_eq(locks)
  +e_idx_eq = Equal.trans(Bool,
    index_lt_res(lock_index(A{}, ys), lock_index(B{}, ys)),
    lock_first_A_B(ys),
    index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks)),
    e_idx_ys,
    Equal.trans(Bool,
      lock_first_A_B(ys),
      lock_first_A_B(locks),
      index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks)),
      e_lf,
      Equal.sym(Bool,
        index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks)),
        lock_first_A_B(locks),
        e_idx_l)))
  +e_A_out = bool_and_true_left(
    lock_contains(A{}, ys), lock_contains(B{}, ys), h_both)
  +e_B_out = bool_and_true_right(
    lock_contains(A{}, ys), lock_contains(B{}, ys), h_both)
  +e_lf_B = lock_first_B_A_norm_eq(locks, order, h_both)
  +e_idxB_ys = index_lt_B_A_eq(ys)
  +e_idxB_l = index_lt_B_A_eq(locks)
  +e_idxB_eq = Equal.trans(Bool,
    index_lt_res(lock_index(B{}, ys), lock_index(A{}, ys)),
    lock_first_B_A(ys),
    index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks)),
    e_idxB_ys,
    Equal.trans(Bool,
      lock_first_B_A(ys),
      lock_first_B_A(locks),
      index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks)),
      e_lf_B,
      Equal.sym(Bool,
        index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks)),
        lock_first_B_A(locks),
        e_idxB_l)))
  +outA : Bool = index_lt_res(lock_index(A{}, ys), lock_index(B{}, ys))
  +inA : Bool = index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks))
  +outB : Bool = index_lt_res(lock_index(B{}, ys), lock_index(A{}, ys))
  +inB : Bool = index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks))
  +e_imp1 = Equal.cong(Bool, Bool,
    u => Bool.or(Bool.not(outA), u), inA, outA,
    Equal.sym(Bool, outA, inA, e_idx_eq))
  +imp1 = Equal.trans(Bool,
    Bool.or(Bool.not(outA), inA),
    Bool.or(Bool.not(outA), outA),
    True{},
    e_imp1, bool_or_not_self(outA))
  +e_imp2 = Equal.cong(Bool, Bool,
    u => Bool.or(Bool.not(outB), u), inB, outB,
    Equal.sym(Bool, outB, inB, e_idxB_eq))
  +imp2 = Equal.trans(Bool,
    Bool.or(Bool.not(outB), inB),
    Bool.or(Bool.not(outB), outB),
    True{},
    e_imp2, bool_or_not_self(outB))
  bool_and_true_intro(
    Bool.or(Bool.not(index_lt_res(lock_index(A{}, ys), lock_index(B{}, ys))),
            index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks))),
    Bool.or(Bool.not(index_lt_res(lock_index(B{}, ys), lock_index(A{}, ys))),
            index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks))),
    imp1, imp2)

def index_order_preserved(+locks: +List<LockAxis>, +order: +List<LockAxis>) -> Bool:
  +ys : +List<LockAxis> = normalize_locks(locks, order)
  Bool.or(
    Bool.not(Bool.and(lock_contains(A{}, ys), lock_contains(B{}, ys))),
    Bool.and(
      Bool.or(Bool.not(index_lt_res(lock_index(A{}, ys), lock_index(B{}, ys))),
              index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks))),
      Bool.or(Bool.not(index_lt_res(lock_index(B{}, ys), lock_index(A{}, ys))),
              index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks)))))

def index_order_preserved_true(+locks: +List<LockAxis>, +order: +List<LockAxis>)
  -> {index_order_preserved(locks, order) == True{} : Bool}:
  +both : Bool = Bool.and(
    lock_contains(A{}, normalize_locks(locks, order)),
    lock_contains(B{}, normalize_locks(locks, order)))
  bool_implies_true_intro(both,
    Bool.and(
      Bool.or(Bool.not(index_lt_res(lock_index(A{}, normalize_locks(locks, order)),
                                    lock_index(B{}, normalize_locks(locks, order)))),
              index_lt_res(lock_index(A{}, locks), lock_index(B{}, locks))),
      Bool.or(Bool.not(index_lt_res(lock_index(B{}, normalize_locks(locks, order)),
                                    lock_index(A{}, normalize_locks(locks, order)))),
              index_lt_res(lock_index(B{}, locks), lock_index(A{}, locks)))),
    h => index_order_inner_true(locks, order, h))

law control_ir_ordered_locks_index_order:
  for locks: +List<LockAxis>
  for order: +List<LockAxis>
  {index_order_preserved(locks, order) == True{} : Bool}

def control_ir_ordered_locks_index_order(locks, order):
  index_order_preserved_true(locks, order)

law control_ir_ordered_locks_normalize_idempotent:
  for locks: +List<LockAxis>
  for order: +List<LockAxis>
  {normalize_locks(normalize_locks(locks, order), order)
    == normalize_locks(locks, order) : +List<LockAxis>}

def control_ir_ordered_locks_normalize_idempotent(locks, order):
  normalize_locks_idem(locks, order)

law control_ir_ordered_locks_dedupe_seen_identity_on_nodup:
  for xs: +List<LockAxis>
  for seen: +List<LockAxis>
  for e_nodup: {lock_nodup(xs) == True{} : Bool}
  for e_disj: {lock_disjoint_seen(seen, xs) == True{} : Bool}
  {dedupe_locks_seen(xs, seen) == xs : +List<LockAxis>}

def control_ir_ordered_locks_dedupe_seen_identity_on_nodup(xs, seen, e_nodup, e_disj):
  dedupe_locks_seen_nodup_eq(xs, seen, e_nodup, e_disj)

law control_ir_lock_index_present:
  for x: LockAxis
  for xs: +List<LockAxis>
  {index_present(lock_index(x, xs)) == lock_contains(x, xs) : Bool}

def control_ir_lock_index_present(x, xs):
  lock_index_present(x, xs)

law control_ir_ordered_locks_index_lt_A_B:
  for xs: +List<LockAxis>
  {index_lt_res(lock_index(A{}, xs), lock_index(B{}, xs)) == lock_first_A_B(xs) : Bool}

def control_ir_ordered_locks_index_lt_A_B(xs):
  index_lt_A_B_eq(xs)

law control_ir_ordered_locks_index_lt_B_A:
  for xs: +List<LockAxis>
  {index_lt_res(lock_index(B{}, xs), lock_index(A{}, xs)) == lock_first_B_A(xs) : Bool}

def control_ir_ordered_locks_index_lt_B_A(xs):
  index_lt_B_A_eq(xs)

def normalize_locks_nodup(+locks: +List<LockAxis>, +order: +List<LockAxis>)
  -> {lock_nodup(normalize_locks(locks, order)) == True{} : Bool}:
  +d = dedupe_locks(locks)
  +e_d = dedupe_locks_nodup(locks)
  filter_locks_list_nodup(d, order, e_d)

law control_ir_ordered_locks_normalized_nodup:
  for locks: +List<LockAxis>
  for order: +List<LockAxis>
  {lock_nodup(normalize_locks(locks, order)) == True{} : Bool}

def control_ir_ordered_locks_normalized_nodup(locks, order):
  normalize_locks_nodup(locks, order)
