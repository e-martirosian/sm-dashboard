const ROOT = "./data";
const state = {
  models: [],
  cases: new Map(),
  hardware: "A3",
  search: "",
  statuses: new Set(["working", "failing", "partial", "untested"])
};

const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const dateText = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
};
const dataPath = (path) => ROOT + "/" + String(path ?? "").replace(/^\.?\//, "");
const joinPath = (base, path) => {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  if (path.startsWith("data/")) return path;
  return (base ? base.replace(/\/$/, "") + "/" : "") + path.replace(/^\//, "");
};
async function json(path) {
  const response = await fetch(dataPath(path), { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load " + path + " (HTTP " + response.status + ")");
  return response.json();
}
function parentPath(path) {
  return String(path ?? "").replace(/\/[^/]*$/, "");
}
function hardwareName(result, run) {
  const value = run?.hardware ?? result?.hardware?.hardware_profile_override ??
    result?.hardware?.gpu_config ?? result?.hardware_profile ?? result?.hardware ?? "";
  return String(typeof value === "object" ? value.hardware_profile_override ?? value.gpu_config ?? value.device ?? "" : value)
    .toUpperCase();
}
function matchesHardware(result, run) {
  const name = hardwareName(result, run);
  return !state.hardware || name.includes(state.hardware);
}
function frameworkStatus(entry) {
  const status = String(entry?.status ?? "").toLowerCase();
  if (["failed", "failing", "error"].includes(status) ||
      entry?.error || entry?.error_summary) return "failing";
  if (["passed", "success", "succeeded", "completed", "working"].includes(status)) {
    return "working";
  }
  // Legacy result entries without an explicit status are treated as successful
  // unless they contain an error field.
  return "working";
}

function isSGLang(entry) {
  return String(entry?.framework ?? "").toLowerCase().includes("sglang");
}

function primaryFrameworkStatus(entries) {
  const sglangEntries = entries.filter(isSGLang);
  if (!sglangEntries.length) return "untested";

  // Use the newest SGLang run for the headline status. Older failed runs
  // should not override a later successful run.
  const latestTimestamp = Math.max(...sglangEntries.map((entry) =>
    new Date(entry.run_timestamp ?? 0).getTime()));
  const latestEntries = sglangEntries.filter((entry) =>
    new Date(entry.run_timestamp ?? 0).getTime() === latestTimestamp);

  // A test case is successful only if all SGLang results in its latest run pass.
  return latestEntries.some((entry) => frameworkStatus(entry) === "failing")
    ? "failing" : "working";
}
function pill(status) {
  const labels = { working: "Passed", failing: "Failed", partial: "Partial", untested: "Untested" };
  return '<span class="status-pill status-' + (labels[status] ? status : "untested") + '">' +
    (labels[status] ?? labels.untested) + "</span>";
}
function resultCell(summary) {
  const total = Number(summary.total ?? 1);
  const tested = Number(summary.tested ?? (summary.status === "untested" ? 0 : 1));
  const passed = Number(summary.passed ?? (summary.status === "working" ? 1 : 0));
  const failed = Number(summary.failed ?? (summary.status === "failing" ? 1 : 0));
  const label = total === 0 ? "No test cases" :
    summary.status === "untested" ? "0/" + total + " untested" :
    summary.status === "working" ? passed + "/" + total + " passed" :
    summary.status === "partial" ? passed + "/" + total + " partial" :
    failed + "/" + total + " failed";
  return '<div class="results-cell"><span class="status-pill status-' +
    (summary.status in { working: 1, failing: 1, partial: 1, untested: 1 } ? summary.status : "untested") +
    '">' + esc(label) + "</span></div>";
}
function caseRefs(model) {
  return Array.isArray(model.test_cases) ? model.test_cases : [];
}
function modelKey(model) {
  return model.id || model.canonical || (model.organization + "/" + model.name);
}
function taskLabel(record) {
  const definition = record?.definition ?? {};
  const task = String(definition.task ?? record?.model?.task ?? "Task")
    .split(/[-_\s]+/).filter(Boolean)
    .map((part, index) => part.toLowerCase() === "to" && index > 0
      ? "to" : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join("-");
  const config = definition.configuration ?? {};
  const resolution = config.width && config.height ? config.width + "×" + config.height : "";
  const frames = config.num_frames ? config.num_frames + " frames" : "";
  return [task, resolution, frames].filter(Boolean).join(" · ");
}
function shortTaskLabel(label) {
  const normalized = String(label ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const abbreviations = {
    texttoimage: "T2I",
    texttovideo: "T2V",
    imagetoimage: "I2I",
    imagetovideo: "I2V",
    texttoaudio: "T2A",
    imagetotext: "I2T"
  };
  return abbreviations[normalized] ?? label;
}
function modelTitle(model) {
  return [model?.organization, model?.name].filter(Boolean).join("/");
}
function getCaseRecords(model) {
  return caseRefs(model).map((ref) => state.cases.get(ref.id)).filter(Boolean);
}
function latestRun(record) {
  return (record?.runs ?? []).filter((run) => run.result && matchesHardware(run.result, run.meta))
    .sort((a, b) => new Date(b.result.timestamp ?? b.meta.timestamp ?? 0) -
      new Date(a.result.timestamp ?? a.meta.timestamp ?? 0))[0] ?? null;
}
function caseSummary(record) {
  const runs = (record?.runs ?? []).filter((run) => run.result && matchesHardware(run.result, run.meta));
  const entries = runs.flatMap((run) => (run.result.results ?? [])
    .filter((entry) => !entry.case_id || entry.case_id === record.id)
    .map((entry) => ({ ...entry, run_id: run.meta.run_id, run_timestamp: run.result.timestamp ?? run.meta.timestamp, run_hardware: hardwareName(run.result, run.meta) })));
  const status = primaryFrameworkStatus(entries);
  const last = runs.map((run) => run.result.timestamp ?? run.meta.timestamp).filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a))[0] ?? null;
  return { status, last, entries, runs };
}
function modelSummary(model) {
  // Include every inventory case in the denominator, even if its definition
  // has not been exported or loaded.
  const refs = caseRefs(model);
  const summaries = refs.map((ref) => {
    const record = state.cases.get(ref.id);
    return record ? caseSummary(record) : { status: "untested", last: null, entries: [], runs: [] };
  });
  const total = refs.length;
  const tested = summaries.filter((item) => item.status !== "untested").length;
  const passed = summaries.filter((item) => item.status === "working").length;
  const failed = summaries.filter((item) => item.status === "failing").length;
  const status = failed ? "failing" :
    total > 0 && passed === total ? "working" :
    tested > 0 ? "partial" : "untested";
  const dates = summaries.map((item) => item.last).filter(Boolean).sort((a, b) => new Date(b) - new Date(a));
  return { status, total, tested, passed, failed, last: dates[0] ?? null, summaries };
}
function hardwareQuery() {
  return "?hardware=" + encodeURIComponent(state.hardware);
}
function caseUrl(id) {
  return "?case=" + encodeURIComponent(id) + "&hardware=" + encodeURIComponent(state.hardware);
}
function modelUrl(model) {
  return "?model=" + encodeURIComponent(modelKey(model)) + "&hardware=" + encodeURIComponent(state.hardware);
}
function render() {
  const models = state.models.map((model) => ({ model, summary: modelSummary(model) }))
    .filter(({ model, summary }) =>
      state.statuses.has(summary.status) &&
      (!state.search || (model.organization + " " + model.name + " " + (model.canonical ?? "") + " " +
        caseRefs(model).map((ref) => {
          const record = state.cases.get(ref.id);
          return [ref.id, record?.definition?.label, record?.definition?.task].filter(Boolean).join(" ");
        }).join(" ")).toLowerCase().includes(state.search))
    )
    .sort((a, b) =>
      String(a.model.organization ?? "").localeCompare(String(b.model.organization ?? "")) ||
      String(a.model.name ?? "").localeCompare(String(b.model.name ?? ""))
    );

  const modelCounts = { working: 0, failing: 0, partial: 0, untested: 0 };
  for (const model of state.models) {
    const summary = modelSummary(model);
    modelCounts[summary.status] += 1;
  }
  const totalModels = $("#stat-total");
  if (totalModels) totalModels.textContent = state.models.length;
  for (const status of ["working", "failing", "partial", "untested"]) {
    const value = $("#stat-" + status);
    if (value) value.textContent = modelCounts[status];
  }

  const groups = models.map((item) => {
    const cases = caseRefs(item.model).map((ref) => state.cases.get(ref.id) ?? null);
    return { ...item, cases: cases.length ? cases : [null], rowCount: Math.max(cases.length, 1) };
  });

  const rows = [];
  let previousOrganization = null;
  for (const group of groups) {
    const organization = group.model.organization ?? "—";
    const startsOrganization = organization !== previousOrganization;
    previousOrganization = organization;

    group.cases.forEach((record, index) => {
      const item = record ? caseSummary(record) : { status: "untested", last: null };
      const fullTaskLabel = record ? (taskLabel(record) || record.id) : (group.model.task ?? "No test cases");
      const compactTaskLabel = shortTaskLabel(fullTaskLabel);
      const caseLabel = record
        ? '<a class="task-link" href="' + caseUrl(record.id) + '" title="' +
          esc(fullTaskLabel) + '">' + esc(compactTaskLabel) + "</a>"
        : esc(compactTaskLabel);
      const rowClasses = [
        index === 0 ? "model-group-start" : "",
        index === 0 && startsOrganization ? "organization-group-start" : "",
        index > 0 ? "group-continuation" : ""
      ].filter(Boolean).join(" ");

      const organizationCell = index === 0 && startsOrganization
        ? '<td class="organization-cell">' + esc(organization) + "</td>"
        : '<td class="organization-cell grouped-empty"></td>';
      const modelCell = index === 0
        ? '<td class="model-cell">' + '<a class="model-link" href="' +
          modelUrl(group.model) + '">' + esc(group.model.name) + "</a></td>"
        : '<td class="model-cell grouped-empty"></td>';
      const statusCell = index === 0
        ? '<td class="results-column">' + resultCell(group.summary) + "</td>"
        : '<td class="results-column grouped-empty"></td>';

      rows.push('<tr class="' + rowClasses + '">' + organizationCell + modelCell +
        "<td>" + caseLabel + "</td><td class=\"date-column\">" + dateText(item.last) +
        "</td>" + statusCell + "</tr>");
    });
  }

  $("#model-table").innerHTML = rows.length
    ? rows.join("")
    : '<tr><td colspan="5" class="empty-cell">No models match the current filters.</td></tr>';
}
async function loadCase(model, ref) {
  const id = ref.id;
  const definitionPath = ref.path || ("test-cases/" + id + "/test-case.json");
  const base = parentPath(definitionPath);
  const record = { id, model, ref, definitionPath, base, definition: null, runs: [], missing: false };
  try {
    record.definition = await json(definitionPath);
  } catch {
    record.missing = true;
    return record;
  }
  const runRefs = Array.isArray(record.definition.runs) ? record.definition.runs : [];
  const loaded = await Promise.all(runRefs.map(async (meta) => {
    const resultPath = joinPath(base, meta.path || "");
    if (!resultPath) return { meta, result: null, resultPath: "" };
    try {
      return { meta, result: await json(resultPath), resultPath };
    } catch {
      return { meta, result: null, resultPath };
    }
  }));
  record.runs = loaded;
  return record;
}
async function mapLimit(items, limit, mapper) {
  const output = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      output[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return output;
}
function renderFrameworkRows(entries) {
  if (!entries.length) return "<p>No framework results for the selected hardware.</p>";
  return entries.map((entry) => {
    const status = frameworkStatus(entry);
    const meta = entry.framework_metadata ?? {};
    const metrics = entry.latency_s != null ? "Latency " + esc(entry.latency_s) + " s" : "";
    const throughputValue = entry.metrics?.throughput_rps ?? entry.throughput;
    const throughput = throughputValue != null ? " · " + esc(throughputValue) + " req/s" : "";
    const error = entry.error_summary ?? entry.error;
    return '<div class="run-row framework-row"><div class="run-meta"><strong>' + esc(entry.framework ?? "Unknown framework") +
      '</strong><small>' + esc(entry.mode ?? "—") + (meta.profile ? " · " + esc(meta.profile) : "") +
      (metrics ? " · " + metrics : "") + throughput + "</small>" +
      (error ? '<small class="tone-failing framework-error">' + esc(typeof error === "string" ? error : JSON.stringify(error)) + "</small>" : "") +
      '</div><div class="run-links">' + pill(status) + "</div></div>";
  }).join("");
}
function renderRunHistory(record) {
  const runs = [...(record?.runs ?? [])].filter((run) =>
    run.result && matchesHardware(run.result, run.meta)).sort((a, b) =>
    new Date(b.result?.timestamp ?? b.meta.timestamp ?? 0) - new Date(a.result?.timestamp ?? a.meta.timestamp ?? 0));
  if (!runs.length) return "<p>No execution history exported for this test case.</p>";
  return runs.map((run) => {
    const result = run.result;
    const entries = result ? (result.results ?? []).filter((entry) => !entry.case_id || entry.case_id === record.id) : [];
    const runStatus = result ? primaryFrameworkStatus(entries) : "untested";
    return '<details class="history-item"><summary class="history-heading"><div><strong>' +
      dateText(result?.timestamp ?? run.meta.timestamp) + '</strong></div><span class="history-summary-actions"><a class="raw-result-link" href="' + esc(dataPath(run.resultPath)) +
      '" target="_blank" rel="noopener">Raw JSON</a>' + pill(runStatus) +
      '<span class="history-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" focusable="false"><path d="M3.5 6 8 10.5 12.5 6"/></svg></span></span></summary>' +
      (result ? '<div class="history-frameworks">' + renderFrameworkRows(entries) + '</div>' :
        '<p class="tone-failing">Result file is not available: ' + esc(run.resultPath || run.meta.path || "") + "</p>") +
      "</details>";
  }).join("");
}
function configurationEntries(definition) {
  const config = definition?.configuration ?? definition ?? {};
  const values = [
    ["Resolution", config.width && config.height ? config.width + " × " + config.height : null],
    ["Frames", config.num_frames], ["FPS", config.fps], ["Steps", config.num_inference_steps],
    ["Guidance scale", config.guidance_scale], ["GPUs", config.num_gpus], ["Seed", config.seed]
  ].filter(([, value]) => value != null);
  return values;
}
async function showModel(model) {
  const d = $("#app-detail");
  const records = caseRefs(model).map((ref) => state.cases.get(ref.id)).filter(Boolean);
  const summary = modelSummary(model);
  const caseRows = records.map((record) => {
    const item = caseSummary(record);
    return '<div class="model-case-row"><div class="model-case-meta"><a class="model-case-name" href="' +
      caseUrl(record.id) + '">' + esc(taskLabel(record) || record.id) + '</a><div class="model-case-secondary">' +
      '<span class="model-case-id">' + esc(record.id) + '</span><span class="model-case-runs">' +
      (record.definition?.runs?.length ?? 0) + ' runs</span>' +
      (record.missing ? '<span class="model-case-missing">Definition missing</span>' : '') +
      '</div></div><div class="model-case-status">' + pill(item.status) + '</div></div>';
  }).join("");
  d.innerHTML = '<div class="detail-shell model-detail-shell">' +
    '<section class="detail-card overview-card model-overview-card">' +
    '<div class="overview-heading"><h1 class="detail-title">' + esc(modelTitle(model)) + '</h1></div>' +
    '<h2>Overview</h2><div class="detail-grid">' +
    '<div class="detail-item overview-status-item"><span>Status</span><strong>' + resultCell(summary) + '</strong></div>' +
    '<div class="detail-item"><span>Test cases</span><strong>' + summary.total + '</strong></div>' +
    '<div class="detail-item"><span>Last tested</span><strong>' + dateText(summary.last) + '</strong></div>' +
    '</div></section>' +
    '<section class="detail-card model-cases-card"><div class="model-cases-heading"><h2>Test cases</h2><span>' +
    caseRefs(model).length + '</span></div>' +
    (caseRows ? '<div class="model-case-list">' + caseRows + '</div>' :
      '<p>No test cases are defined in the inventory.</p>') + '</section></div>';
}
async function showCase(record) {
  const d = $("#app-detail");
  const model = record.model;
  const definition = record.definition;
  const summary = caseSummary(record);
  const config = configurationEntries(definition);
  const runRecords = renderRunHistory(record);
  const configuredFrameworks = definition?.frameworks ?? {};
  const frameworkNames = Object.keys(configuredFrameworks);
  const frameworkPreview = frameworkNames.slice(0, 3).map((name) =>
    name.replaceAll("-", " ").replace(/\\b\\w/g, (letter) => letter.toUpperCase())).join(" · ");
  const frameworkJson = JSON.stringify(configuredFrameworks, null, 2);
  const frameworkPreviewLines = frameworkJson.split("\\n").slice(0, 3).join("\\n");
  d.innerHTML = '<div class="detail-shell">' +
    '<section class="detail-card overview-card case-overview-card">' +
    '<div class="overview-heading"><h1 class="detail-title">' + esc(modelTitle(model)) + '</h1>' +
    '<div class="overview-context case-overview-context"><span class="case-overview-id">' + esc(record.id) +
    '</span></div></div>' +
    '<h2>Overview</h2><div class="detail-grid case-overview-grid">' +
    '<div class="detail-item overview-status-item"><span>Status</span><strong>' + pill(summary.status) + "</strong></div>" +
    '<div class="detail-item"><span>Task type</span><strong>' + esc(taskLabel(record).split(" · ")[0] || "—") + "</strong></div>" +
    '<div class="detail-item"><span>Last tested</span><strong>' + dateText(summary.last) + "</strong></div>" +
    '<div class="detail-item"><span>Runs</span><strong>' + (definition?.runs?.length ?? 0) + "</strong></div>" +
    '<div class="detail-item"><span>GPUs</span><strong>' + esc(definition?.configuration?.num_gpus ?? "—") + "</strong></div>" +
    "</div></section>" +
    (record.missing ? '<section class="detail-card"><h2>Test configuration</h2><p>Test-case definition has not been exported yet. The case is still present in the model inventory.</p></section>' :
      '<section class="detail-card"><h2>Test configuration</h2><div class="detail-grid test-config-grid">' +
      config.map(([label, value]) => '<div class="detail-item"><span>' + esc(label) + '</span><strong>' + esc(value) + "</strong></div>").join("") +
      "</div>" + (definition?.configuration?.prompt ? "<p>Prompt: " + esc(definition.configuration.prompt) + "</p>" : "") +
      (frameworkNames.length ? '<details class="framework-details"><summary><span>Configured frameworks</span><small>' +
        esc(frameworkNames.length + " · " + frameworkPreview) + '</small><span class="details-toggle">Show</span></summary>' +
        '<pre class="config-block">' + esc(frameworkPreviewLines) + '</pre><pre class="config-block full-config">' +
        esc(frameworkJson) + "</pre></details>" : "") +
      "</section>") +
    '<section class="detail-card execution-card"><h2>Execution history</h2>' + runRecords + "</section></div>";
}
async function init() {
  const params = new URLSearchParams(location.search);
  const modelParam = params.get("model");
  const caseParam = params.get("case");
  const selectedHardware = params.get("hardware");
  if (["A5", "A3", "A2"].includes(selectedHardware)) state.hardware = selectedHardware;
  $("#hardware-select").value = state.hardware;
  if (modelParam || caseParam) {
    document.body.classList.add("detail-mode");
    const detail = document.createElement("div");
    detail.id = "app-detail";
    document.body.append(detail);
  }
  const inventory = await json("models.json");
  state.models = inventory.models ?? [];
  const refs = state.models.flatMap((model) => caseRefs(model).map((ref) => ({ model, ref })));
  const records = await mapLimit(refs, 12, ({ model, ref }) => loadCase(model, ref));
  records.forEach((record) => state.cases.set(record.id, record));

  if (modelParam || caseParam) {
    const model = state.models.find((item) => modelKey(item) === modelParam ||
      (item.organization + "/" + item.name) === modelParam);
    if (caseParam) {
      const record = state.cases.get(caseParam);
      if (!record) throw new Error("Test case not found in model inventory: " + caseParam);
      await showCase(record);
    } else {
      if (!model) throw new Error("Model not found in inventory: " + modelParam);
      await showModel(model);
    }
    return;
  }
  render();
}
document.addEventListener("DOMContentLoaded", () => {
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-copy-case-id]");
    if (!button) return;
    const value = button.dataset.copyCaseId;
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = "Copy ID"; }, 1400);
    } catch {
      button.textContent = "Select ID to copy";
      setTimeout(() => { button.textContent = "Copy ID"; }, 1800);
    }
  });
  $("#hardware-select").addEventListener("change", (event) => {
    state.hardware = event.target.value;
    const params = new URLSearchParams(location.search);
    params.set("hardware", state.hardware);
    history.replaceState(null, "", location.pathname + "?" + params.toString());
    render();
    const caseParam = new URLSearchParams(location.search).get("case");
    if (caseParam && state.cases.has(caseParam)) showCase(state.cases.get(caseParam));
    const modelParam = new URLSearchParams(location.search).get("model");
    if (modelParam) {
      const model = state.models.find((item) => modelKey(item) === modelParam ||
        (item.organization + "/" + item.name) === modelParam);
      if (model) showModel(model);
    }
  });
  $("#search-input").addEventListener("input", (event) => {
    state.search = event.target.value.toLowerCase().trim();
    render();
  });
  document.querySelectorAll("[data-status]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      checkbox.checked ? state.statuses.add(checkbox.dataset.status) : state.statuses.delete(checkbox.dataset.status);
      render();
    });
  });
  init().catch((error) => {
    const detail = $("#app-detail");
    if (detail) {
      detail.innerHTML = '<div class="detail-shell"><a href="./">← Back</a><p>' + esc(error.message) + "</p></div>";
    } else {
      $("#model-table").innerHTML = '<tr><td colspan="5" class="empty-cell">Model inventory unavailable.</td></tr>';
      $("#load-error").hidden = false;
      $("#load-error").textContent = error.message;
    }
  });
});