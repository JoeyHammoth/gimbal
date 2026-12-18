/**
 * The Cockpit: a projection of the `.steer` file.
 *
 * Every control edits text; every text edit moves a control. Nothing here is
 * hidden state: the YAML export is the same program, and the numbers shown are
 * either exact (Gram, kappa, budget) or labelled as a demonstration.
 */
import {
  budgetOf,
  comparePrograms,
  emptySteerFile,
  gramReport,
  orthogonalize,
  packHash,
  programId,
  renderPrompt,
  serializeSteerFile,
  DEFAULT_MIN_ANGLE_DEG,
  DELTA_DIVISOR,
  type AxisPack,
  type Program,
  type ResponseMatrix,
  type RunRecord,
} from "@gimbal-llm/core";
import {
  DEFAULT_CLAMP_AXIS,
  DEFAULT_CLAMP_RANGE,
  comparisonDiff,
  comparisonLabel,
  coverageLine,
  demoPack,
  demoSweep,
  describeTerms,
  exampleObservations,
  loadResponseMatrix,
  matrixLine,
  panelVerifierReports,
  parseRecordText,
  programFromPanel,
  readoutTargetReport,
  recordDrawer,
  sweepStrip,
  targetProgram,
  targetReport,
  type PanelState,
  type SweepStrip,
} from "./instrument.js";

interface State extends Omit<PanelState, "flips" | "rotation"> {
  pack: AxisPack;
  coefficients: Map<string, number>;
  locks: Set<string>;
  order: string[];
  orthoMode: "modified-gs" | "lowdin";
  prompt: string;
  clampAxis: string | null;
  clampRange: number;
  /** Programs pinned for comparison; the live program is appended as `now`. */
  snapshots: Program[];
  /** The Run Record opened in the drawer; checked against the live program. */
  record: RunRecord | null;
  /** Why a pasted record was refused, or null. */
  recordProblem: string | null;
  /** Target values typed into the targets bar: σ, or readouts when a matrix is loaded. */
  targets: Map<string, number>;
  /** A response matrix supplied by the reader; null means coefficient targets. */
  matrix: ResponseMatrix | null;
  /** Which input produced the matrix: observations or a `gimbal matrix` report. */
  matrixSource: "observations" | "matrix" | null;
  /** The file the matrix came from, when it came from one. */
  matrixName: string | null;
  /** Why the pasted input was refused, or null. */
  matrixProblem: string | null;
  /** Axes the reader flipped; each compiles to one `flip` term. */
  flips: Set<string>;
  /** The dial: a rotation between two axes, or off. */
  rotationOn: boolean;
  rotationA: string;
  rotationB: string;
  rotationAngle: number;
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`missing element #${id}`);
  return found as T;
}

const state: State = {
  pack: demoPack(),
  coefficients: new Map(),
  locks: new Set(["caution"]),
  order: [],
  orthoMode: "modified-gs",
  clampAxis: null,
  clampRange: DEFAULT_CLAMP_RANGE,
  snapshots: [],
  record: null,
  recordProblem: null,
  targets: new Map(),
  matrix: null,
  matrixSource: null,
  matrixName: null,
  matrixProblem: null,
  flips: new Set(),
  rotationOn: false,
  rotationA: "terse",
  rotationB: "formal",
  rotationAngle: 45,
  prompt:
    "Review this diff for race conditions. Be terse, but do not skip the correctness caveats.",
};

/** The panel state the compiler sees, including the operations the rail adds. */
function panelState(): PanelState {
  return {
    pack: state.pack,
    coefficients: state.coefficients,
    locks: state.locks,
    order: state.order,
    clampAxis: state.clampAxis,
    clampRange: state.clampRange,
    flips: [...state.flips],
    rotation: state.rotationOn
      ? { a: state.rotationA, b: state.rotationB, angleDeg: state.rotationAngle }
      : null,
  };
}

const elements = {
  axes: element<HTMLElement>("axes"),
  heatmap: element<HTMLCanvasElement>("heatmap"),
  kappa: element<HTMLElement>("kappa"),
  angle: element<HTMLElement>("angle"),
  budgetBar: element<HTMLElement>("budget-bar"),
  budgetText: element<HTMLElement>("budget-text"),
  programId: element<HTMLElement>("program-id"),
  copyId: element<HTMLButtonElement>("copy-id"),
  coverage: element<HTMLElement>("coverage"),
  controls: element<HTMLElement>("controls"),
  prompt: element<HTMLTextAreaElement>("prompt"),
  result: element<HTMLElement>("result"),
  note: element<HTMLElement>("note"),
  export: element<HTMLButtonElement>("export"),
  clamp: element<HTMLButtonElement>("clamp"),
  clampAxis: element<HTMLSelectElement>("clamp-axis"),
  clampRange: element<HTMLInputElement>("clamp-range"),
  clampRangeValue: element<HTMLElement>("clamp-range-value"),
  verifiers: element<HTMLElement>("verifiers"),
  compare: element<HTMLElement>("compare"),
  record: element<HTMLTextAreaElement>("record"),
  recordReport: element<HTMLElement>("record-report"),
  targets: element<HTMLElement>("targets"),
  targetReport: element<HTMLElement>("target-report"),
  observations: element<HTMLTextAreaElement>("observations"),
  loadMatrix: element<HTMLButtonElement>("load-matrix"),
  loadSynthetic: element<HTMLButtonElement>("load-synthetic"),
  clearMatrix: element<HTMLButtonElement>("clear-matrix"),
  matrixFile: element<HTMLInputElement>("matrix-file"),
  matrixReport: element<HTMLElement>("matrix-report"),
  sweep: element<HTMLCanvasElement>("sweep"),
  sweepReport: element<HTMLElement>("sweep-report"),
  rotationA: element<HTMLSelectElement>("rotation-a"),
  rotationB: element<HTMLSelectElement>("rotation-b"),
  rotationAngle: element<HTMLInputElement>("rotation-angle"),
  rotationAngleValue: element<HTMLElement>("rotation-angle-value"),
  rotation: element<HTMLButtonElement>("rotation"),
};

// A render can finish after a later one started; only the newest verifier result
// may reach the lane, or a slow check would overwrite the current program's.
let verifierTicket = 0;

async function renderVerifiers(program: ReturnType<typeof programFromPanel>): Promise<void> {
  const ticket = ++verifierTicket;
  const reports = await panelVerifierReports(program, state.pack);
  if (ticket !== verifierTicket) return;
  elements.verifiers.replaceChildren(
    ...reports.map((report) => {
      const item = document.createElement("li");
      item.className = "verifier";
      item.dataset.verifier = report.id;
      const verdict = document.createElement("span");
      verdict.className = "verdict";
      verdict.dataset.verdict = report.verdict;
      verdict.textContent = report.verdict;
      const id = document.createElement("code");
      id.textContent = report.id;
      const evidence = document.createElement("span");
      evidence.className = "verifier-evidence";
      evidence.textContent = report.evidence.join(" · ");
      item.append(verdict, id, evidence);
      return item;
    }),
  );
  elements.verifiers.dataset.verdicts = reports
    .map((report) => `${report.id}:${report.verdict}`)
    .join(",");
}

function renderAxes(): void {
  // The rail is rebuilt on every change. Without this, one arrow-key press
  // moves focus to the body and the second press does nothing, so the panel
  // would only be keyboard-adjustable once.
  const focused = document.activeElement;
  const focusKey =
    focused instanceof HTMLElement && elements.axes.contains(focused)
      ? focused.dataset.focus
      : undefined;

  elements.axes.replaceChildren();
  const axes = [...state.pack.axes].sort((a, b) =>
    state.order.includes(a.id) && state.order.includes(b.id)
      ? state.order.indexOf(a.id) - state.order.indexOf(b.id)
      : 0,
  );

  for (const axis of axes) {
    const row = document.createElement("div");
    row.className = "axis";

    const head = document.createElement("div");
    head.className = "axis-head";

    const locked = state.locks.has(axis.id);
    const lock = document.createElement("button");
    lock.className = locked ? "lock on" : "lock";
    lock.type = "button";
    lock.dataset.focus = `lock:${axis.id}`;
    lock.setAttribute("aria-pressed", locked ? "true" : "false");
    lock.title = locked ? "Locked: never modified" : "Unlocked";
    lock.textContent = locked ? "🔒" : "🔓";
    lock.addEventListener("click", () => {
      if (state.locks.has(axis.id)) state.locks.delete(axis.id);
      else state.locks.add(axis.id);
      if (!state.order.includes(axis.id)) state.order.push(axis.id);
      render();
    });

    const name = document.createElement("span");
    name.className = "axis-name";
    name.textContent = axis.label;

    const current = state.coefficients.get(axis.id) ?? 0;
    const value = document.createElement("span");
    value.className = "axis-value";
    value.textContent = `${current > 0 ? "+" : ""}${current.toFixed(2)}σ`;

    // G1: the reflection is a different operation from a push. It mirrors the
    // existing coordinate and leaves the norm alone, and it is its own undo.
    const flipped = state.flips.has(axis.id);
    const flip = document.createElement("button");
    flip.type = "button";
    flip.className = flipped ? "flip on" : "flip";
    flip.dataset.focus = `flip:${axis.id}`;
    flip.setAttribute("aria-pressed", flipped ? "true" : "false");
    flip.title = flipped
      ? "Flipped: the axis is reflected, its magnitude kept"
      : "Reflect this axis without changing its magnitude";
    flip.textContent = "flip";
    flip.addEventListener("click", () => {
      if (state.flips.has(axis.id)) state.flips.delete(axis.id);
      else state.flips.add(axis.id);
      if (!state.order.includes(axis.id)) state.order.push(axis.id);
      render();
    });

    head.append(lock, name, value, flip);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "-2";
    slider.max = "2";
    slider.step = String(1 / DELTA_DIVISOR);
    slider.value = String(current);
    slider.className = "slider";
    slider.dataset.focus = `slider:${axis.id}`;
    slider.setAttribute("aria-label", `${axis.label} coefficient in sigma units`);
    slider.addEventListener("input", () => {
      state.coefficients.set(axis.id, Number(slider.value));
      if (!state.order.includes(axis.id)) state.order.push(axis.id);
      render();
    });

    const meta = document.createElement("div");
    meta.className = "axis-meta";
    meta.textContent = `L${axis.layer} · σ ${
      axis.sigma === undefined ? "uncalibrated" : axis.sigma.toFixed(2)
    }`;

    row.append(head, slider, meta);
    elements.axes.append(row);
  }

  if (focusKey !== undefined) {
    for (const node of Array.from(elements.axes.querySelectorAll<HTMLElement>("[data-focus]"))) {
      if (node.dataset.focus === focusKey) {
        node.focus();
        break;
      }
    }
  }
}

function renderHeatmap(report: ReturnType<typeof gramReport>): void {
  const canvas = elements.heatmap;
  const context = canvas.getContext("2d");
  if (context === null) return;
  context.clearRect(0, 0, canvas.width, canvas.height);

  const count = report.cosine.length;
  if (count === 0) return;
  const size = Math.min(canvas.width, canvas.height);
  const cell = size / count;

  let hot = 0;
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      const cosine = report.cosine[i]![j]!;
      const magnitude = Math.min(1, Math.abs(cosine));
      const hue = cosine >= 0 ? 168 : 8;
      context.fillStyle = `hsla(${hue}, 70%, ${28 + magnitude * 42}%, ${
        i === j ? 0.35 : 0.2 + magnitude * 0.8
      })`;
      context.fillRect(j * cell, i * cell, cell - 1, cell - 1);
      // The outline marks the pairs the CLI's angle policy calls close, not a
      // private 0.85 cosine, so the picture and `gimbal axes check` agree.
      const angleDeg = (Math.acos(magnitude) * 180) / Math.PI;
      if (i !== j && angleDeg < DEFAULT_MIN_ANGLE_DEG) {
        hot += 1;
        context.strokeStyle = "rgba(255, 120, 90, 0.9)";
        context.strokeRect(j * cell + 0.5, i * cell + 0.5, cell - 2, cell - 2);
      }
    }
  }
  // Counted in the DOM so the site check can compare it without reading pixels.
  elements.heatmap.dataset.hotPairs = String(hot);
}

function appendCompareRow(labelText: string, idText: string, termsText: string): void {
  const item = document.createElement("li");
  item.className = "compare-program";
  const label = document.createElement("span");
  label.className = "compare-label";
  label.textContent = labelText;
  const id = document.createElement("code");
  id.textContent = idText;
  const terms = document.createElement("span");
  terms.className = "compare-terms";
  terms.textContent = termsText;
  item.append(label, id, terms);
  elements.compare.append(item);
}

function renderCompare(current: Program): void {
  elements.compare.replaceChildren();
  elements.compare.dataset.pinned = String(state.snapshots.length);
  elements.compare.dataset.differing = "0";

  // Nothing to compare against yet: show the live program and the hint, but do
  // not call comparePrograms with one program — a comparison needs two.
  if (state.snapshots.length === 0) {
    appendCompareRow("now", `${programId(current).slice(0, 12)}…`, describeTerms(current));
    const hint = document.createElement("li");
    hint.className = "compare-empty";
    hint.textContent = "pin the current program, change a control, then compare";
    elements.compare.append(hint);
    return;
  }

  const programs = [...state.snapshots, current];
  const comparison = comparePrograms(programs);
  programs.forEach((program, index) => {
    appendCompareRow(
      comparisonLabel(index, programs.length),
      `${comparison.programIds[index]!.slice(0, 12)}…`,
      describeTerms(program),
    );
  });

  elements.compare.dataset.differing = String(comparison.differing.length);
  const diff = document.createElement("li");
  diff.className = "compare-diff";
  diff.textContent = comparisonDiff(comparison);
  elements.compare.append(diff);
}

/**
 * The targets bar, in one of two modes.
 *
 * Without a matrix the fields are coefficient targets and the bar reports the
 * exact tick gap. With a matrix the same fields are readout targets and the bar
 * reports the solved controls, residual and reachability. The mode is in
 * `data-mode`, so the check can prove which arithmetic ran instead of reading
 * prose.
 */
function renderTargets(program: Program): void {
  if (state.matrixProblem !== null) {
    elements.targetReport.textContent = `matrix refused: ${state.matrixProblem}`;
    elements.targetReport.dataset.mode = "refused";
    elements.targetReport.dataset.differing = "0";
    elements.targetReport.dataset.residual = "0";
    elements.matrixReport.textContent = `matrix refused: ${state.matrixProblem}`;
    return;
  }
  if (state.matrix !== null) {
    const report = readoutTargetReport(state.pack, state.matrix, state.targets);
    elements.targetReport.textContent = report.text;
    elements.targetReport.dataset.mode = "readout";
    elements.targetReport.dataset.differing = String(report.rows.length);
    elements.targetReport.dataset.residual = report.residual.toFixed(3);
    elements.matrixReport.textContent = matrixLine(
      state.pack,
      state.matrix,
      state.matrixSource ?? "observations",
      state.matrixName ?? undefined,
    );
    return;
  }
  const report = targetReport(program, targetProgram(state.pack, state.targets));
  elements.targetReport.textContent = report.text;
  elements.targetReport.dataset.mode = "coefficient";
  elements.targetReport.dataset.differing = String(report.differing);
  elements.targetReport.dataset.residual = String(report.residualTicks);
  elements.matrixReport.textContent = "no response matrix loaded: coefficient targets only";
}

function drawSweep(strip: SweepStrip): void {
  const canvas = elements.sweep;
  const context = canvas.getContext("2d");
  if (context === null) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const style = getComputedStyle(document.documentElement);
  const accent = style.getPropertyValue("--accent").trim() || "#0b6b52";
  const dim = style.getPropertyValue("--ink-dim").trim() || "#46574f";
  const points = strip.report.points;
  if (points.length === 0) return;
  const pad = 10;
  const minX = points[0]!.strength;
  const maxX = points[points.length - 1]!.strength;
  const x = (value: number): number =>
    pad + ((value - minX) / (maxX - minX || 1)) * (canvas.width - 2 * pad);
  const y = (value: number): number =>
    canvas.height - pad - value * (canvas.height - 2 * pad);
  const line = (value: (point: (typeof points)[number]) => number, colour: string): void => {
    context.strokeStyle = colour;
    context.lineWidth = 2;
    context.beginPath();
    points.forEach((point, index) => {
      if (index === 0) context.moveTo(x(point.strength), y(value(point)));
      else context.lineTo(x(point.strength), y(value(point)));
    });
    context.stroke();
  };
  line((point) => point.fluency, dim);
  line((point) => point.realization, accent);
  // Front points are the measured trade-off; the rest are dominated.
  context.fillStyle = accent;
  for (const point of strip.front) {
    context.beginPath();
    context.arc(x(point.strength), y(point.realization), 3, 0, Math.PI * 2);
    context.fill();
  }
  // The marker is where the largest coefficient on screen lands.
  context.strokeStyle = accent;
  context.setLineDash([4, 3]);
  context.beginPath();
  context.moveTo(x(strip.strength), pad);
  context.lineTo(x(strip.strength), canvas.height - pad);
  context.stroke();
  context.setLineDash([]);
}

function renderSweep(): void {
  // The largest push is what a dose–response strip plots; an untouched panel
  // sits at zero rather than at the middle of the measured range.
  let strength = 0;
  for (const axis of state.pack.axes) {
    strength = Math.max(strength, Math.abs(state.coefficients.get(axis.id) ?? 0));
  }
  const strip = sweepStrip(demoSweep(), strength);
  drawSweep(strip);
  elements.sweepReport.textContent = strip.text;
  elements.sweepReport.dataset.front = String(strip.report.front.length);
  elements.sweepReport.dataset.saturation = strip.report.saturation?.toFixed(2) ?? "";
  elements.sweepReport.dataset.cliff = strip.report.fluencyCliff?.toFixed(2) ?? "";
  elements.sweepReport.dataset.marker = strip.strength.toFixed(2);
}

/**
 * The run drawer: a pasted Run Record, checked live.
 *
 * The check runs against the program on screen, so moving a slider after
 * opening a record turns it into a mismatch instead of leaving a stale pass. It
 * reports the CLI's three checks (program id, pack hash, program→pack); the
 * recorded output is only measured by length, never judged.
 */
function renderRecord(program: Program): void {
  const report = recordDrawer(state.record, program, state.pack);
  const refused = state.recordProblem !== null;
  const problems = report.problems.length + (refused ? 1 : 0);
  elements.recordReport.replaceChildren();
  elements.recordReport.dataset.state = refused ? "refused" : report.state;
  elements.recordReport.dataset.runId = report.runId ?? "";
  elements.recordReport.dataset.problems = String(problems);
  // The two values a pasted record must match are carried here so the site
  // check can build one instead of guessing the demo pack's address.
  elements.recordReport.dataset.programId = programId(program);
  elements.recordReport.dataset.packHash = packHash(state.pack);

  if (state.recordProblem !== null) {
    const problem = document.createElement("li");
    problem.className = "record-problem";
    problem.textContent = state.recordProblem;
    elements.recordReport.append(problem);
    return;
  }
  if (report.state === "closed") {
    const hint = document.createElement("li");
    hint.className = "record-empty";
    hint.textContent = "no Run Record open";
    elements.recordReport.append(hint);
    return;
  }

  for (const row of report.rows) {
    const item = document.createElement("li");
    item.className = "record-row";
    const label = document.createElement("span");
    label.className = "record-label";
    label.textContent = row.label;
    const value = document.createElement("code");
    value.textContent = row.value;
    item.append(label, value);
    elements.recordReport.append(item);
  }
  for (const problem of report.problems) {
    const item = document.createElement("li");
    item.className = "record-problem";
    item.textContent = problem;
    elements.recordReport.append(item);
  }
  const result = document.createElement("li");
  result.className = "record-result";
  result.dataset.verdict = report.state;
  result.textContent = report.result;
  elements.recordReport.append(result);
}

function render(): void {
  renderAxes();
  const report = gramReport(state.pack);
  renderHeatmap(report);

  elements.kappa.textContent = Number.isFinite(report.kappa) ? report.kappa.toFixed(2) : "∞";
  elements.angle.textContent =
    state.pack.axes.length > 1 ? `${report.minAngleDeg.toFixed(1)}°` : "—";

  // The dial's controls show the state the program is compiled from. A
  // rotation at 0° contributes no term, so the button says that instead of
  // looking active over an identity.
  elements.rotationA.value = state.rotationA;
  elements.rotationB.value = state.rotationB;
  elements.rotationAngle.value = String(state.rotationAngle);
  elements.rotationAngleValue.textContent = `${state.rotationAngle}°`;
  elements.rotation.setAttribute("aria-pressed", state.rotationOn ? "true" : "false");
  elements.rotation.textContent = state.rotationOn
    ? `rot ${state.rotationAngle}° off`
    : `rot ${state.rotationAngle}°`;

  const program = programFromPanel(panelState());
  // An empty program serializes to `terms: []`, which `gimbal check` rejects.
  // Refuse the export instead of writing a file the CLI cannot read.
  elements.export.disabled = program.terms.length === 0;
  // The guardrail is one term on one axis: the select says which, and the
  // button is the switch. Its label names the axis it would bound, so the
  // control reads as what it does rather than as a fixed pair.
  const clampTarget = state.clampAxis ?? elements.clampAxis.value ?? DEFAULT_CLAMP_AXIS;
  elements.clamp.setAttribute("aria-pressed", state.clampAxis === null ? "false" : "true");
  elements.clamp.textContent = `clamp ${clampTarget}`;
  elements.clamp.title = `Keep ${clampTarget} inside ±${state.clampRange.toFixed(1)}σ; a prompt cannot express this`;
  elements.clampRange.value = String(state.clampRange);
  elements.clampRangeValue.textContent = state.clampRange.toFixed(1);
  const budget = budgetOf(program, state.pack, { meanNorm: 1, maxBudgetFrac: 1.5 });
  const used = Math.min(1, budget.fracUsed ?? 0);
  elements.budgetBar.style.width = `${(used * 100).toFixed(1)}%`;
  elements.budgetBar.dataset.over = budget.over ? "true" : "false";
  elements.budgetText.textContent = `${budget.worst.toFixed(2)} / ${(budget.cap ?? 0).toFixed(2)}`;
  // The id is shown in full and also carried as data, so it can be copied and
  // compared without reading it off the screen.
  const id = programId(program);
  elements.programId.dataset.programId = id;
  elements.programId.textContent = id;

  const rendered = renderPrompt(program, state.pack, { includePackId: false });
  elements.controls.textContent = rendered.text;
  elements.coverage.textContent = coverageLine(rendered.inexpressible);

  // The pack's Gram warning is permanent; an over-budget program is something
  // the user can fix right now. Both stay visible, the refusal first.
  const notes: string[] = [];
  if (budget.over) notes.push("over budget: lower a coefficient");
  if (report.warning !== null) notes.push(report.warning);
  if (notes.length === 0) {
    notes.push(program.terms.length === 0 ? "no steering: move a slider" : "within budget");
  }
  elements.note.textContent = notes.join(" · ");

  elements.result.textContent = describeTerms(program);
  renderCompare(program);
  renderTargets(program);
  renderSweep();
  renderRecord(program);
  void renderVerifiers(program);
}

function bindControls(): void {
  // The select offers the pack's axes instead of a second hand-written list,
  // so it cannot name an axis the pack does not have.
  for (const axis of state.pack.axes) {
    const option = document.createElement("option");
    option.value = axis.id;
    option.textContent = axis.id;
    elements.clampAxis.append(option);
    elements.rotationA.append(option.cloneNode(true));
    elements.rotationB.append(option.cloneNode(true));
  }
  elements.clampAxis.value = DEFAULT_CLAMP_AXIS;
  elements.rotationA.value = state.rotationA;
  elements.rotationB.value = state.rotationB;

  elements.rotationA.addEventListener("change", () => {
    state.rotationA = elements.rotationA.value;
    render();
  });
  elements.rotationB.addEventListener("change", () => {
    state.rotationB = elements.rotationB.value;
    render();
  });
  elements.rotationAngle.addEventListener("input", () => {
    state.rotationAngle = Number(elements.rotationAngle.value);
    render();
  });
  elements.rotation.addEventListener("click", () => {
    if (!state.rotationOn && state.rotationA === state.rotationB) {
      elements.note.textContent = "rotation needs two different axes";
      return;
    }
    state.rotationOn = !state.rotationOn;
    render();
  });

  elements.prompt.value = state.prompt;
  elements.prompt.addEventListener("input", () => {
    state.prompt = elements.prompt.value;
  });

  element<HTMLButtonElement>("ortho").addEventListener("click", () => {
    const result = orthogonalize(state.pack, {
      order: state.order,
      locks: [...state.locks],
      mode: state.orthoMode,
    });
    state.pack = result.pack;
    // Pinned programs name the old pack; a cross-pack table would compare
    // coefficients with no common unit, so the pins go with the pack.
    state.snapshots = [];
    // After `render()`: it recomputes the note, and would overwrite this result.
    render();
    elements.note.textContent = `orthogonalized (${state.orthoMode}): kappa ${result.kappaBefore.toFixed(
      2,
    )} → ${result.kappaAfter.toFixed(2)}; collateral ${result.reports
      .map((entry) => `${entry.id} ${(entry.collateral * 100).toFixed(0)}%`)
      .join(", ")}`;
  });

  element<HTMLButtonElement>("mode").addEventListener("click", () => {
    state.orthoMode = state.orthoMode === "modified-gs" ? "lowdin" : "modified-gs";
    element<HTMLButtonElement>("mode").textContent = state.orthoMode;
  });

  element<HTMLButtonElement>("export").addEventListener("click", () => {
    const program = programFromPanel(panelState());
    if (program.terms.length === 0) {
      elements.note.textContent = "nothing to export: move a coefficient first";
      return;
    }
    const file = {
      ...emptySteerFile(packHash(state.pack)),
      terms: program.terms,
      // The file is the compiled program, not the raw panel state: `check`
      // drops a lock that is missing from `order`.
      order: program.order,
      locks: program.locks,
      metric: program.metric,
      targets: null,
      verify: null,
    };
    const blob = new Blob([serializeSteerFile(file)], { type: "text/yaml" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "review-bot.steer.yaml";
    anchor.click();
    URL.revokeObjectURL(url);
  });

  elements.copyId.addEventListener("click", async () => {
    const id = elements.programId.dataset.programId ?? "";
    try {
      await navigator.clipboard.writeText(id);
      elements.copyId.textContent = "copied";
    } catch {
      // No clipboard permission: say so rather than pretend it copied.
      elements.copyId.textContent = "copy blocked";
    }
    window.setTimeout(() => {
      elements.copyId.textContent = "copy";
    }, 1500);
  });

  elements.clamp.addEventListener("click", () => {
    state.clampAxis = state.clampAxis === null ? elements.clampAxis.value : null;
    render();
  });

  elements.clampAxis.addEventListener("change", () => {
    // While the guardrail is on, picking another axis moves it there; an
    // off guardrail only records which axis the button would bound.
    if (state.clampAxis !== null) state.clampAxis = elements.clampAxis.value;
    render();
  });

  elements.clampRange.addEventListener("input", () => {
    state.clampRange = Number(elements.clampRange.value);
    render();
  });

  // Target inputs are built once, not on every render: rebuilding them would
  // take focus away mid-line while a reader types a coefficient.
  for (const axis of state.pack.axes) {
    const row = document.createElement("label");
    row.className = "target-row";
    const name = document.createElement("span");
    name.className = "target-axis";
    name.textContent = axis.label;
    const input = document.createElement("input");
    input.type = "number";
    input.className = "target-input";
    input.min = "-2";
    input.max = "2";
    input.step = String(1 / DELTA_DIVISOR);
    input.value = "0";
    input.dataset.target = axis.id;
    input.setAttribute("aria-label", `target ${axis.label} coefficient in sigma units`);
    input.addEventListener("input", () => {
      const value = Number(input.value);
      state.targets.set(axis.id, Number.isFinite(value) ? value : 0);
      render();
    });
    row.append(name, input);
    elements.targets.append(row);
  }

  /** The one path every matrix input takes, so typing, a paste and a picked
   * file cannot drift apart. */
  const loadMatrixText = (text: string, name: string | null = null): boolean => {
    const loaded = loadResponseMatrix(text, state.pack);
    state.matrix = loaded.ok ? loaded.matrix : null;
    state.matrixSource = loaded.ok ? loaded.source : null;
    state.matrixName = loaded.ok ? name : null;
    state.matrixProblem = loaded.ok ? null : loaded.problem;
    render();
    return loaded.ok;
  };

  elements.loadMatrix.addEventListener("click", () => {
    loadMatrixText(elements.observations.value);
  });

  elements.loadSynthetic.addEventListener("click", () => {
    elements.observations.value = JSON.stringify(exampleObservations(state.pack), null, 2);
    loadMatrixText(elements.observations.value);
    elements.note.textContent = "synthetic observations loaded: exact core, no model was run";
  });

  // A saved `gimbal matrix --json` report loads with one click or a drop. The
  // browser reads the file; nothing is uploaded and the panel stays static.
  const loadMatrixFile = (file: File): void => {
    void file.text().then((text) => {
      elements.observations.value = text;
      const ok = loadMatrixText(text, file.name);
      elements.note.textContent = ok
        ? `loaded ${file.name}`
        : `refused ${file.name}: see the matrix line`;
      // Picking the same file again must fire another change event.
      elements.matrixFile.value = "";
    });
  };

  elements.matrixFile.addEventListener("change", () => {
    const file = elements.matrixFile.files?.[0];
    if (file !== undefined) loadMatrixFile(file);
  });

  // A drop takes the same path as a pick. Without preventDefault on dragover,
  // the browser would open the file instead of letting the panel read it.
  elements.observations.addEventListener("dragover", (event) => {
    event.preventDefault();
  });
  elements.observations.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file !== undefined) loadMatrixFile(file);
  });

  // Clearing drops the matrix, not the panel: coefficients, targets and the
  // text in the box stay, so a reader can edit and load it again.
  elements.clearMatrix.addEventListener("click", () => {
    if (state.matrix === null && state.matrixProblem === null) {
      elements.note.textContent = "nothing to clear: no matrix is loaded";
      return;
    }
    state.matrix = null;
    state.matrixSource = null;
    state.matrixName = null;
    state.matrixProblem = null;
    render();
    elements.note.textContent = "matrix cleared: targets are coefficients again";
  });

  element<HTMLButtonElement>("apply-targets").addEventListener("click", () => {
    // With a matrix, the field is a readout target: apply the decoupler's
    // controls, not the readout the reader typed. Storing the readout as a
    // coefficient would be a different program, silently.
    if (state.matrix !== null && state.matrixProblem === null) {
      const solved = readoutTargetReport(state.pack, state.matrix, state.targets);
      for (const axis of state.pack.axes) {
        const control = solved.controls.get(axis.id) ?? 0;
        if (Math.abs(control) < 1e-9) state.coefficients.delete(axis.id);
        else state.coefficients.set(axis.id, control);
        if (Math.abs(control) > 1e-9 && !state.order.includes(axis.id)) {
          state.order.push(axis.id);
        }
      }
      render();
      return;
    }
    for (const axis of state.pack.axes) {
      const target = state.targets.get(axis.id) ?? 0;
      if (target === 0) state.coefficients.delete(axis.id);
      else state.coefficients.set(axis.id, target);
      if (target !== 0 && !state.order.includes(axis.id)) state.order.push(axis.id);
    }
    render();
  });

  element<HTMLButtonElement>("pin").addEventListener("click", () => {
    const program = programFromPanel(panelState());
    if (program.terms.length === 0) {
      elements.note.textContent = "nothing to pin: move a coefficient first";
      return;
    }
    state.snapshots.push(program);
    render();
  });

  element<HTMLButtonElement>("open-record").addEventListener("click", () => {
    const parsed = parseRecordText(elements.record.value);
    if (!parsed.ok) {
      state.record = null;
      state.recordProblem = `refused: ${parsed.problem}`;
    } else {
      state.record = parsed.record;
      state.recordProblem = null;
    }
    render();
  });

  element<HTMLButtonElement>("clear-record").addEventListener("click", () => {
    state.record = null;
    state.recordProblem = null;
    elements.record.value = "";
    render();
  });

  element<HTMLButtonElement>("load-repo").addEventListener("click", () => {
    state.pack = demoPack();
    state.coefficients.clear();
    state.order = [];
    state.locks = new Set(["caution"]);
    state.clampAxis = null;
    state.clampRange = DEFAULT_CLAMP_RANGE;
    state.snapshots = [];
    // A record names a program and a pack; reset changes the pack, so it goes
    // with the pins rather than being checked against a panel someone cleared.
    state.record = null;
    state.recordProblem = null;
    elements.record.value = "";
    state.flips.clear();
    state.rotationOn = false;
    state.rotationA = "terse";
    state.rotationB = "formal";
    state.rotationAngle = 45;
    elements.rotationA.value = state.rotationA;
    elements.rotationB.value = state.rotationB;
    state.targets.clear();
    for (const input of Array.from(elements.targets.querySelectorAll<HTMLInputElement>("[data-target]"))) {
      input.value = "0";
    }
    state.matrix = null;
    state.matrixSource = null;
    state.matrixName = null;
    state.matrixProblem = null;
    elements.observations.value = "";
    elements.clampAxis.value = DEFAULT_CLAMP_AXIS;
    render();
    elements.note.textContent = "demo pack reloaded";
  });
}

bindControls();
render();
