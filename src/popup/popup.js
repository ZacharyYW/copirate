const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");
const runButton = document.getElementById("run-checks");
const RULE_BY_ID = globalThis.CopirateRules?.RULE_BY_ID ?? {};

function issueTag(id, suffix = "") {
  const rule = RULE_BY_ID[id];
  const color = rule?.color ?? "#1f3557";
  const title = rule ? `${rule.description}${rule.heuristic ? " (heuristic: may be a false positive)" : ""}` : id;
  const maybe = rule?.heuristic ? "?" : "";
  return `<span class="issue-tag" style="color:${color};border-color:${color}" title="${escapeHtml(title)}">${escapeHtml(id)}${maybe}${suffix}</span>`;
}

function countByRule(violations) {
  const counts = new Map();
  for (const violation of violations ?? []) {
    for (const issue of violation.issues ?? []) {
      counts.set(issue.id, (counts.get(issue.id) ?? 0) + 1);
    }
  }
  return [...counts].sort(
    ([left], [right]) => (RULE_BY_ID[left]?.priority ?? 99) - (RULE_BY_ID[right]?.priority ?? 99),
  );
}

function setStatus(text) {
  statusEl.textContent = text;
}

function renderResults(scan) {
  if (!scan) {
    resultsEl.className = "results empty";
    resultsEl.textContent = "No scan data available.";
    return;
  }

  resultsEl.className = "results";
  const summary = scan.summary ?? { totalFiles: 0, filesWithViolations: 0, totalViolations: 0 };
  const rows = [];
  rows.push(`
    <div class="results-item">
      <div class="label">Summary</div>
      <div class="details">${summary.totalFiles} file(s) scanned, ${summary.totalViolations} line(s) flagged</div>
      <div class="issue-tags">${countByRule(scan.violations).map(([id, count]) => issueTag(id, ` ×${count}`)).join("")}</div>
      <div class="details hint">Tags ending in ? are heuristics; double-check before deducting.</div>
    </div>
  `);

  for (const fileViewer of scan.fileViewers ?? []) {
    const hasViolations = (fileViewer.violations ?? []).length > 0;
    const pillClass = hasViolations ? "fail" : "pass";
    const issueCount = fileViewer.violations?.reduce((total, violation) => total + (violation.issues?.length ?? 0), 0) ?? 0;
    const lineBlocks = (fileViewer.violations ?? [])
      .map((violation) => {
        const issueTags = (violation.issues ?? [])
          .map((issue) => issueTag(issue.id))
          .join("");
        const issueText = (violation.issues ?? []).map((issue) => issue.detail).join(" ");
        return `
          <div class="details">
            <div class="issue-tags">${issueTags}</div>
            <div>Line ${violation.lineNumber ?? "?"}: ${escapeHtml(issueText)}</div>
          </div>
        `;
      })
      .join("");

    rows.push(`
      <div class="results-item">
        <div class="label">${escapeHtml(fileViewer.fileName)}</div>
        <div><span class="pill ${pillClass}">${issueCount} issue(s)</span></div>
        <div class="details">${hasViolations ? "Issues found in this file." : "No issues found in this file."}</div>
        ${lineBlocks}
      </div>
    `);
  }

  if ((scan.fileViewers ?? []).length === 0) {
    rows.push(`
      <div class="results-item">
        <div class="label">All clear</div>
        <div class="details">No supported files were found.</div>
      </div>
    `);
  }

  resultsEl.innerHTML = rows.join("");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendMessageToTab(tabId, message) {
  return await chrome.tabs.sendMessage(tabId, message);
}

async function init() {
  const tab = await getActiveTab();

  if (!tab?.id) {
    setStatus("No active tab found.");
    runButton.disabled = true;
    return;
  }

  try {
    const response = await sendMessageToTab(tab.id, { type: "GET_PAGE_STATE" });
    if (response?.ok) {
      const scan = response.pageState;
      if (scan?.isSubmissionPage) {
        setStatus("Submission page detected.");
        renderResults(scan);
        runButton.disabled = false;
        return;
      }

      setStatus("Open a submission page to run checks.");
      renderResults(null);
      runButton.disabled = true;
      return;
    }
  } catch (error) {
    // Likely not a Gradescope page or the content script has not loaded.
  }

  setStatus("Open a Gradescope submission page to enable checks.");
  renderResults(null);
  runButton.disabled = true;
}

runButton.addEventListener("click", async () => {
  runButton.disabled = true;
  setStatus("Running checks...");

  try {
    const tab = await getActiveTab();
    if (!tab?.id) {
      throw new Error("No active tab found.");
    }

    const response = await sendMessageToTab(tab.id, { type: "RUN_CHECKS" });
    if (!response?.ok) {
      throw new Error("Checks did not return a valid response.");
    }

    setStatus("Checks complete.");
    renderResults(response.result);
  } catch (error) {
    setStatus("Could not run checks on this tab.");
    resultsEl.className = "results empty";
    resultsEl.textContent = error?.message || "Unknown error.";
  } finally {
    runButton.disabled = false;
  }
});

init();
