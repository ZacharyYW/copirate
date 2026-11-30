// Gradescope DOM integration. All style rules live in pyret-rules.js, which
// the manifest loads first and which exposes globalThis.CopirateRules.
const { RULES, RULE_BY_ID, analyzePyret, analyzeRacket, extractTestCode, sortIssues } = globalThis.CopirateRules;

const HIGHLIGHT_LINE_CLASS = "copirate-flagged-line";
const HIGHLIGHT_VIEWER_CLASS = "copirate-flagged-viewer";
const PIRATE_BADGE_CLASS = "copirate-pirate-badge";
const ISSUE_CLASS_PREFIX = "copirate-issue-";
const ISSUE_CLASSES = RULES.map((rule) => `${ISSUE_CLASS_PREFIX}${rule.id}`);

let lastScan = null;
let scanQueued = false;
let isScanning = false;
let observer = null;
let rescanTimer = null;
let styleInjected = false;

function isGradescopeHost() {
  return location.hostname.endsWith("gradescope.com");
}

function isSubmissionPage() {
  const path = location.pathname.toLowerCase();
  const title = document.title.toLowerCase();
  const bodyText = (document.body?.innerText ?? "").toLowerCase();
  const hasFileViewer = Boolean(document.querySelector("section.fileViewer"));

  return (
    path.includes("/submissions") ||
    path.includes("/submission") ||
    title.includes("submission") ||
    bodyText.includes("submission files") ||
    bodyText.includes("files submitted") ||
    bodyText.includes("submitted files") ||
    hasFileViewer
  );
}


function hexToRgba(hex, alpha) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function injectStyles() {
  if (styleInjected) {
    return;
  }

  const ruleStyles = RULES.map((rule) => `
    .${ISSUE_CLASS_PREFIX}${rule.id} {
      background: ${hexToRgba(rule.color, 0.18)} !important;
      outline: 1px solid ${rule.color} !important;
      outline-offset: -2px !important;
      border-radius: 2px !important;
    }`).join("\n");

  const style = document.createElement("style");
  style.textContent = `
    .${HIGHLIGHT_LINE_CLASS} {
      border-radius: 2px !important;
    }
${ruleStyles}

    .${HIGHLIGHT_VIEWER_CLASS} {
      outline: 1px solid rgba(31, 53, 87, 0.18) !important;
      outline-offset: -1px !important;
    }

    .${PIRATE_BADGE_CLASS} {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-left: 8px;
      font-size: 13px;
      line-height: 1;
      vertical-align: middle;
      user-select: none;
      pointer-events: none;
    }

    .${PIRATE_BADGE_CLASS}[data-copirate-badge="true"] {
      color: #ff9f1c;
    }
  `;
  document.documentElement.appendChild(style);
  styleInjected = true;
}

function findFileViewerSections() {
  return [...document.querySelectorAll("section.fileViewer")];
}

function findFileName(text) {
  const match = String(text ?? "").match(/[A-Za-z0-9_.-]+\.(?:arr|rkt)\b/i);
  return match ? match[0] : null;
}

function extractFileName(viewer) {
  const header = viewer.querySelector(".fileViewerHeader");
  const button = viewer.querySelector(".fileViewerHeader--toggleButton");
  const directCandidates = [
    viewer.getAttribute("data-filename"),
    viewer.getAttribute("data-file-name"),
    header?.getAttribute("aria-label"),
    button?.getAttribute("aria-label"),
    button?.textContent,
    header?.textContent,
    viewer.textContent,
  ].filter(Boolean);

  for (const candidate of directCandidates) {
    const fileName = findFileName(candidate);
    if (fileName) {
      return fileName;
    }
  }

  return null;
}

function isSupportedFile(fileName) {
  const lower = String(fileName ?? "").toLowerCase();
  return lower.endsWith(".arr") || lower.endsWith(".rkt");
}

function isArrFile(fileName) {
  return String(fileName ?? "").toLowerCase().endsWith(".arr");
}

function getLineRows(viewer) {
  return [...viewer.querySelectorAll(".textFileRow")]
    .filter((node) => node instanceof HTMLElement)
    .map((node) => ({
      row: node,
      lineNumberNode: node.querySelector(".textFileRow--lineNumber"),
      codeNode: node.querySelector(".textFileRow--code"),
    }))
    .filter(({ codeNode }) => Boolean(codeNode));
}

function getLineNumber(lineNumberNode, row) {
  const directAttribute = lineNumberNode?.getAttribute("data-line-number") ?? row?.getAttribute("data-line-number");
  if (directAttribute) {
    const parsed = Number.parseInt(directAttribute, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  const text = lineNumberNode?.textContent?.trim() ?? row?.getAttribute("aria-label") ?? "";
  const match = String(text).match(/\b(\d+)\b/);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

function getDisplayedLineText(codeNode) {
  if (!codeNode) {
    return "";
  }

  const walker = document.createTreeWalker(codeNode, NodeFilter.SHOW_TEXT);
  let text = "";

  while (walker.nextNode()) {
    text += walker.currentNode.nodeValue ?? "";
  }

  return text
    .replace(/\u00a0/g, " ")
    .replace(/\r?\n/g, "")
    .replace(/\s+$/, "");
}

function clearHighlights() {
  for (const node of document.querySelectorAll(`.${HIGHLIGHT_LINE_CLASS}`)) {
    node.classList.remove(HIGHLIGHT_LINE_CLASS, ...ISSUE_CLASSES);
    node.removeAttribute("data-copirate-highlighted");
    node.removeAttribute("data-copirate-issue-id");
    const originalTitle = node.getAttribute("data-copirate-original-title");
    if (originalTitle !== null) {
      if (originalTitle) {
        node.setAttribute("title", originalTitle);
      } else {
        node.removeAttribute("title");
      }
      node.removeAttribute("data-copirate-original-title");
    }
  }

  for (const node of document.querySelectorAll(`.${HIGHLIGHT_VIEWER_CLASS}`)) {
    node.classList.remove(HIGHLIGHT_VIEWER_CLASS);
    node.removeAttribute("data-copirate-viewer-highlighted");
  }

  for (const node of document.querySelectorAll(`.${PIRATE_BADGE_CLASS}[data-copirate-badge='true']`)) {
    node.remove();
  }
}

function buildIssueTitle(lineNumber, issues) {
  const issueLines = (issues ?? []).map((issue) => {
    const maybe = RULE_BY_ID[issue.id]?.heuristic ? " (possible)" : "";
    return `- ${issue.id}${maybe}: ${issue.detail}`;
  });
  return `Copirate issues on line ${lineNumber ?? "?"}:\n${issueLines.join("\n")}`;
}

function highlightLine(row, lineNumber, issues) {
  if (!row.hasAttribute("data-copirate-original-title")) {
    row.setAttribute("data-copirate-original-title", row.getAttribute("title") ?? "");
  }
  const primaryIssue = issues[0] ?? null;
  row.classList.add(HIGHLIGHT_LINE_CLASS);
  if (primaryIssue?.id && RULE_BY_ID[primaryIssue.id]) {
    row.classList.add(`${ISSUE_CLASS_PREFIX}${primaryIssue.id}`);
    row.setAttribute("data-copirate-issue-id", primaryIssue.id);
  }
  row.setAttribute("data-copirate-highlighted", "true");
  row.title = buildIssueTitle(lineNumber, issues);
}

function highlightViewer(viewer) {
  viewer.classList.add(HIGHLIGHT_VIEWER_CLASS);
  viewer.setAttribute("data-copirate-viewer-highlighted", "true");
}

function addPirateBadge(viewer) {
  const header = viewer.querySelector(".fileViewerHeader");
  const button = viewer.querySelector(".fileViewerHeader--toggleButton");
  const target = button ?? header;

  if (!target || target.querySelector(`.${PIRATE_BADGE_CLASS}`)) {
    return;
  }

  const fileName = extractFileName(viewer);
  if (!fileName || !isSupportedFile(fileName)) {
    return;
  }

  const badge = document.createElement("span");
  badge.className = PIRATE_BADGE_CLASS;
  badge.setAttribute("data-copirate-badge", "true");
  badge.textContent = "🏴‍☠️";
  badge.title = "Copirate";
  target.appendChild(badge);
}

function readViewerLines(viewer) {
  return getLineRows(viewer).map(({ row, lineNumberNode, codeNode }) => ({
    row,
    lineNumber: getLineNumber(lineNumberNode, row),
    text: getDisplayedLineText(codeNode),
  }));
}

// Test blocks from every .arr file in the submission, so a function tested in
// a separate tests file isn't reported as missing-tests in the code file.
function collectSubmissionTestCode(viewers) {
  return viewers
    .filter((viewer) => isArrFile(extractFileName(viewer)))
    .map((viewer) => extractTestCode(readViewerLines(viewer).map((record) => record.text)))
    .join("\n");
}

function scanFileViewer(viewer, submissionTestCode = "") {
  const fileName = extractFileName(viewer);
  if (!fileName || !isSupportedFile(fileName)) {
    return null;
  }

  addPirateBadge(viewer);

  const lineRecords = readViewerLines(viewer);
  const violations = [];
  const issuesByLine = new Map();

  const addIssue = (lineNumber, issue) => {
    if (!Number.isFinite(lineNumber)) {
      return;
    }
    const existing = issuesByLine.get(lineNumber) ?? [];
    existing.push(issue);
    issuesByLine.set(lineNumber, existing);
  };

  const analyze = isArrFile(fileName) ? analyzePyret : analyzeRacket;
  analyze(lineRecords.map((record) => record.text), { externalTestCode: submissionTestCode }).forEach((issues, index) => {
    for (const issue of issues) {
      addIssue(lineRecords[index].lineNumber, issue);
    }
  });

  for (const record of lineRecords) {
    const issues = sortIssues(issuesByLine.get(record.lineNumber) ?? []);
    if (issues.length === 0) {
      continue;
    }

    violations.push({
      fileName,
      lineNumber: record.lineNumber,
      lineText: record.text,
      issues,
    });
    highlightLine(record.row, record.lineNumber, issues);
  }

  if (violations.length > 0) {
    highlightViewer(viewer);
  }

  return {
    fileName,
    totalLines: lineRecords.length,
    violations,
  };
}

function scanPage() {
  if (isScanning) {
    return lastScan;
  }

  isScanning = true;
  if (observer) {
    observer.disconnect();
  }

  if (!isGradescopeHost()) {
    lastScan = {
      isGradescopeHost: false,
      isSubmissionPage: false,
      fileViewers: [],
      violations: [],
      summary: { totalFiles: 0, filesWithViolations: 0, totalViolations: 0 },
    };
    isScanning = false;
    return lastScan;
  }

  try {
    injectStyles();
    clearHighlights();

    const fileViewers = [];
    const violations = [];
    const submissionPage = isSubmissionPage();

    if (submissionPage) {
      const viewers = findFileViewerSections();
      const submissionTestCode = collectSubmissionTestCode(viewers);
      for (const viewer of viewers) {
        const result = scanFileViewer(viewer, submissionTestCode);
        if (!result) {
          continue;
        }

        fileViewers.push(result);
        violations.push(...result.violations);
      }
    }

    lastScan = {
      isGradescopeHost: true,
      isSubmissionPage: submissionPage,
      fileViewers,
      violations,
      summary: {
        totalFiles: fileViewers.length,
        filesWithViolations: fileViewers.filter((fileViewer) => fileViewer.violations.length > 0).length,
        totalViolations: violations.length,
      },
    };

    return lastScan;
  } finally {
    isScanning = false;
    if (observer) {
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
    }
  }
}

function scheduleScan() {
  if (scanQueued || isScanning) {
    return;
  }

  scanQueued = true;
  clearTimeout(rescanTimer);
  rescanTimer = setTimeout(() => {
    scanQueued = false;
    scanPage();
  }, 150);
}

function ensureObserver() {
  if (observer || !isGradescopeHost()) {
    return;
  }

  observer = new MutationObserver(() => {
    if (isScanning) {
      return;
    }
    scheduleScan();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "GET_PAGE_STATE") {
    if (!lastScan) {
      scanPage();
    }

    sendResponse({
      ok: true,
      pageState: lastScan,
    });
    return false;
  }

  if (message?.type === "RUN_CHECKS") {
    sendResponse({ ok: true, result: scanPage() });
    return false;
  }

  return false;
});

if (isGradescopeHost()) {
  ensureObserver();
  scheduleScan();
}
