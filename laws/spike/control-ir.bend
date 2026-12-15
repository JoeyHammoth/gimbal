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
# The model keeps the normalizer's shape but not its whole surface: two
# representative sites stand for the arbitrary key map, coefficients are the
# positive successor magnitudes (the full signed Z-lattice is phase2.bend),
# axis strings/scopes/layers/schedules are represented by the two finite site
# slots, and the order/lock model has two axes and Boolean membership rather
# than arbitrary list order. The canonical JSON/SHA-256 programId is not in
# this proof. Those limits are deliberate: a smaller model that Bend can prove
# is stronger than a sketch that cannot be checked.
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
