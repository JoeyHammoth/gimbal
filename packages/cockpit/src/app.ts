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
  type RunRecord,
} from "@gimbal/core";
import {
  DEFAULT_CLAMP_AXIS,
  DEFAULT_CLAMP_RANGE,
  comparisonDiff,
  comparisonLabel,
  coverageLine,
  demoPack,
  describeTerms,
  panelVerifierReports,
  parseRecordText,
  programFromPanel,
  recordDrawer,
  type PanelState,
} from "./instrument.js";

interface State extends PanelState {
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
  prompt:
    "Review this diff for race conditions. Be terse, but do not skip the correctness caveats.",
};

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

    head.append(lock, name, value);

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

  const program = programFromPanel(state);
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
  }
  elements.clampAxis.value = DEFAULT_CLAMP_AXIS;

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
    const program = programFromPanel(state);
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

  element<HTMLButtonElement>("pin").addEventListener("click", () => {
    const program = programFromPanel(state);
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
    elements.clampAxis.value = DEFAULT_CLAMP_AXIS;
    render();
    elements.note.textContent = "demo pack reloaded";
  });
}

bindControls();
render();
