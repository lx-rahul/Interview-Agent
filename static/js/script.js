/**
 * AI Interview Trainer — Frontend Script
 * =========================================
 * Handles form submission, API communication with the Flask backend,
 * dynamic rendering of AI-generated content, dark mode toggling,
 * loading states, error display, and clipboard copy.
 */

/* ==========================================================================
   DOM References
   ========================================================================== */
const interviewForm    = document.getElementById("interviewForm");
const jobRoleInput     = document.getElementById("jobRole");
const expLevelSelect   = document.getElementById("experienceLevel");
const skillsTextarea   = document.getElementById("technicalSkills");
const generateBtn      = document.getElementById("generateBtn");
const resetBtn         = document.getElementById("resetBtn");
const loadingOverlay   = document.getElementById("loadingOverlay");
const alertBanner      = document.getElementById("alertBanner");
const resultsSection   = document.getElementById("results");
const resultsMeta      = document.getElementById("resultsMeta");
const copyBtn          = document.getElementById("copyBtn");
const darkModeToggle   = document.getElementById("darkModeToggle");
const darkModeIcon     = document.getElementById("darkModeIcon");
const htmlEl           = document.documentElement;

/* ==========================================================================
   Dark Mode
   ========================================================================== */

/**
 * Persists the current theme preference in localStorage and updates the
 * toggle button icon to match.
 * @param {"light"|"dark"} theme
 */
function applyTheme(theme) {
  htmlEl.setAttribute("data-bs-theme", theme);
  localStorage.setItem("ait_theme", theme);

  if (theme === "dark") {
    darkModeIcon.className = "bi bi-sun-fill";
    darkModeToggle.title   = "Switch to light mode";
  } else {
    darkModeIcon.className = "bi bi-moon-stars-fill";
    darkModeToggle.title   = "Switch to dark mode";
  }
}

// Restore saved preference on page load
(function initTheme() {
  const saved = localStorage.getItem("ait_theme") || "light";
  applyTheme(saved);
})();

darkModeToggle.addEventListener("click", () => {
  const current = htmlEl.getAttribute("data-bs-theme");
  applyTheme(current === "dark" ? "light" : "dark");
});

/* ==========================================================================
   Form Validation
   ========================================================================== */

/**
 * Validates the form fields and adds Bootstrap's was-validated class.
 * @returns {boolean} true if all required fields are filled.
 */
function validateForm() {
  interviewForm.classList.add("was-validated");
  return interviewForm.checkValidity();
}

/* ==========================================================================
   Loading State Helpers
   ========================================================================== */

/** Shows the full-screen loading overlay and disables the generate button. */
function showLoading() {
  loadingOverlay.classList.remove("d-none");
  generateBtn.disabled = true;
  generateBtn.innerHTML = `
    <span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
    Generating…
  `;
}

/** Hides the loading overlay and re-enables the generate button. */
function hideLoading() {
  loadingOverlay.classList.add("d-none");
  generateBtn.disabled = false;
  generateBtn.innerHTML = `<i class="bi bi-cpu-fill me-2"></i>Generate Interview Questions`;
}

/* ==========================================================================
   Alert Banner Helpers
   ========================================================================== */

/**
 * Displays a dismissible Bootstrap alert above the results area.
 * @param {string} message   The message text to display.
 * @param {"danger"|"warning"|"success"|"info"} type  Bootstrap colour class.
 */
function showAlert(message, type = "danger") {
  alertBanner.className = `alert alert-${type} alert-dismissible fade show`;
  alertBanner.innerHTML = `
    <i class="bi bi-${type === "danger" ? "exclamation-triangle" : "info-circle"}-fill me-2"></i>
    ${escapeHtml(message)}
    <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
  `;
  alertBanner.classList.remove("d-none");
  alertBanner.scrollIntoView({ behavior: "smooth", block: "center" });
}

/** Hides the alert banner. */
function hideAlert() {
  alertBanner.classList.add("d-none");
  alertBanner.innerHTML = "";
}

/* ==========================================================================
   HTML Utilities
   ========================================================================== */

/**
 * Escapes HTML entities to prevent XSS when inserting user-supplied text.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Converts plain text with numbered/bulleted lines into a styled HTML list.
 * Lines starting with a digit+dot or a dash/asterisk become <li> elements.
 * @param {string} text  Raw text from the AI response.
 * @returns {string}     HTML string.
 */
function formatContentToHtml(text) {
  if (!text || text.trim() === "") {
    return `<p class="text-muted fst-italic">No content returned for this section.</p>`;
  }

  const lines = text.split("\n");
  const out = [];
  let listItems  = [];   // pending <li> elements
  let listType   = null; // "ol" or "ul"
  let inCode     = false;
  let codeLines  = [];
  let tableRows  = [];   // pending table rows

  /** Flush any buffered list items as an <ol> or <ul> */
  function flushList() {
    if (listItems.length === 0) return;
    const tag = listType === "ol" ? "ol" : "ul";
    out.push(`<${tag} class="mb-3 ps-3">${listItems.join("")}</${tag}>`);
    listItems = [];
    listType  = null;
  }

  /** Flush buffered markdown table rows as a <table> */
  function flushTable() {
    if (tableRows.length === 0) return;
    const [header, , ...body] = tableRows; // row[1] is the separator line
    const thCells = header.split("|").filter(c => c.trim()).map(
      c => `<th>${inlineMd(c.trim())}</th>`
    ).join("");
    const tbodyRows = body.map(row =>
      "<tr>" + row.split("|").filter(c => c.trim()).map(
        c => `<td>${inlineMd(c.trim())}</td>`
      ).join("") + "</tr>"
    ).join("");
    out.push(
      `<div class="table-responsive mb-3">` +
      `<table class="table table-bordered table-sm md-table">` +
      `<thead class="table-light"><tr>${thCells}</tr></thead>` +
      `<tbody>${tbodyRows}</tbody>` +
      `</table></div>`
    );
    tableRows = [];
  }

  /** Apply inline markdown: **bold**, *italic*, `code`, ~~strike~~ */
  function inlineMd(raw) {
    return escapeHtml(raw)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__(.+?)__/g, "<strong>$1</strong>")
      .replace(/\*([^*]+?)\*/g, "<em>$1</em>")
      .replace(/_([^_]+?)_/g, "<em>$1</em>")
      .replace(/`([^`]+?)`/g, '<code class="bg-light px-1 rounded">$1</code>')
      .replace(/~~(.+?)~~/g, "<s>$1</s>")
      .replace(/  $/g, "<br>");
  }

  for (let i = 0; i < lines.length; i++) {
    const line     = lines[i];
    const stripped = line.trim();

    // ── fenced code block toggle ─────────────────────────────────────────
    if (stripped.startsWith("```")) {
      if (!inCode) {
        flushList(); flushTable();
        inCode = true; codeLines = [];
      } else {
        out.push(
          `<pre class="bg-light border rounded p-3 mb-3 overflow-auto"><code>${
            escapeHtml(codeLines.join("\n"))
          }</code></pre>`
        );
        inCode = false; codeLines = [];
      }
      continue;
    }
    if (inCode) { codeLines.push(line); continue; }

    // ── markdown table row (contains "|") ────────────────────────────────
    if (stripped.startsWith("|") && stripped.endsWith("|")) {
      flushList();
      tableRows.push(stripped);
      continue;
    } else if (tableRows.length) {
      flushTable();
    }

    // ── skip blank lines ─────────────────────────────────────────────────
    if (stripped === "") { flushList(); continue; }

    // ── ### sub-heading ──────────────────────────────────────────────────
    if (stripped.startsWith("### ")) {
      flushList();
      out.push(`<h6 class="fw-semibold mt-3 mb-1">${inlineMd(stripped.slice(4))}</h6>`);
      continue;
    }

    // ── ## section heading ───────────────────────────────────────────────
    if (stripped.startsWith("## ")) {
      flushList();
      out.push(`<h6 class="fw-bold mt-2 mb-1">${inlineMd(stripped.slice(3))}</h6>`);
      continue;
    }

    // ── blockquote  "> ..." ───────────────────────────────────────────────
    if (stripped.startsWith("> ")) {
      flushList();
      out.push(
        `<blockquote class="border-start border-3 ps-3 text-muted fst-italic mb-2">${
          inlineMd(stripped.slice(2))
        }</blockquote>`
      );
      continue;
    }

    // ── checkbox  "[ ] ..." / "[x] ..." ──────────────────────────────────
    const checkMatch = stripped.match(/^\[(x| )\]\s+(.+)/i);
    if (checkMatch) {
      const checked = checkMatch[1].toLowerCase() === "x";
      if (listType && listType !== "ul") flushList();
      listType = "ul";
      listItems.push(
        `<li class="list-unstyled-item d-flex gap-2 align-items-start">` +
        `<input type="checkbox" class="form-check-input mt-1 flex-shrink-0" ${checked ? "checked" : ""} disabled>` +
        `<span>${inlineMd(checkMatch[2])}</span></li>`
      );
      continue;
    }

    // ── numbered list  "1. ..." ──────────────────────────────────────────
    const numMatch = stripped.match(/^(\d+)[.)]\s+(.+)/);
    if (numMatch) {
      if (listType && listType !== "ol") flushList();
      listType = "ol";
      listItems.push(`<li>${inlineMd(numMatch[2])}</li>`);
      continue;
    }

    // ── bullet list  "- ..." / "* ..." / "• ..." / "✅ ..." ─────────────
    const bulletMatch = stripped.match(/^[-*•✅]\s+(.+)/);
    if (bulletMatch) {
      if (listType && listType !== "ul") flushList();
      listType = "ul";
      listItems.push(`<li>${inlineMd(bulletMatch[1])}</li>`);
      continue;
    }

    // ── plain paragraph ───────────────────────────────────────────────────
    flushList();
    out.push(`<p class="mb-2">${inlineMd(stripped)}</p>`);
  }

  flushList();
  flushTable();
  return out.join("\n");
}

/* ==========================================================================
   Results Rendering
   ========================================================================== */

/**
 * Mapping from API response keys to their corresponding DOM element IDs.
 * Add new sections here when extending the AI response schema.
 */
const SECTION_MAP = {
  hr_questions:       "hr_questions_content",
  technical_questions:"technical_questions_content",
  model_answers:      "model_answers_content",
  preparation_tips:   "preparation_tips_content",
  common_mistakes:    "common_mistakes_content",
  revision_checklist: "revision_checklist_content",
};

/**
 * Populates each result card with the AI-generated content.
 * @param {Object} data  Parsed response object from the /generate endpoint.
 */
function renderResults(data) {
  Object.entries(SECTION_MAP).forEach(([key, elementId]) => {
    const el = document.getElementById(elementId);
    if (el) {
      el.innerHTML = formatContentToHtml(data[key] || "");
    }
  });
}

/**
 * Shows the results section and updates the metadata subtitle.
 * @param {string} jobRole
 * @param {string} expLevel
 */
function showResultsSection(jobRole, expLevel) {
  resultsSection.classList.remove("d-none");
  resultsMeta.textContent = `Generated for ${jobRole} · ${expLevel}`;
  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** Clears all result card bodies back to their placeholder state. */
function clearResults() {
  Object.values(SECTION_MAP).forEach(elementId => {
    const el = document.getElementById(elementId);
    if (el) {
      el.innerHTML = `<p class="text-muted placeholder-text">Content will appear here.</p>`;
    }
  });
  resultsSection.classList.add("d-none");
}

/* ==========================================================================
   API Call — /generate endpoint
   ========================================================================== */

/**
 * Posts candidate profile data to the Flask /generate endpoint and returns
 * the parsed JSON response.
 *
 * This function is the integration point for the IBM Watsonx Orchestrate agent.
 * The Flask backend (app.py → call_watsonx_orchestrate) handles the actual
 * API call to Watsonx Orchestrate; this function only communicates with Flask.
 *
 * @param {string} jobRole
 * @param {string} experienceLevel
 * @param {string} technicalSkills
 * @returns {Promise<Object>}  Resolved with the response JSON.
 */
async function fetchInterviewContent(jobRole, experienceLevel, technicalSkills) {
  const response = await fetch("/generate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify({ job_role: jobRole, experience_level: experienceLevel, technical_skills: technicalSkills }),
  });

  const json = await response.json();

  if (!response.ok) {
    // Surface the server-side error message
    throw new Error(json.error || `Server error: ${response.status}`);
  }

  return json;
}

/* ==========================================================================
   Form Submit Handler
   ========================================================================== */

interviewForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  hideAlert();

  if (!validateForm()) return;

  const jobRole    = jobRoleInput.value.trim();
  const expLevel   = expLevelSelect.value;
  const skills     = skillsTextarea.value.trim();

  showLoading();

  try {
    const result = await fetchInterviewContent(jobRole, expLevel, skills);

    if (result.success && result.data) {
      renderResults(result.data);
      showResultsSection(jobRole, expLevel);
    } else {
      throw new Error(result.error || "Unexpected response from server.");
    }
  } catch (err) {
    showAlert(err.message || "Something went wrong. Please try again.");
  } finally {
    hideLoading();
  }
});

/* ==========================================================================
   Reset Button
   ========================================================================== */

resetBtn.addEventListener("click", () => {
  // Clear form inputs and validation state
  interviewForm.reset();
  interviewForm.classList.remove("was-validated");

  // Clear results and hide section
  clearResults();
  hideAlert();

  // Scroll back to the top of the form
  document.getElementById("generator").scrollIntoView({ behavior: "smooth", block: "start" });
});

/* ==========================================================================
   Copy All Results to Clipboard
   ========================================================================== */

/**
 * Collects the text content of all result cards and copies it to the
 * system clipboard as plain text.
 */
copyBtn.addEventListener("click", async () => {
  const sections = [
    { label: "HR Interview Questions",     id: "hr_questions_content"        },
    { label: "Technical Interview Questions", id: "technical_questions_content" },
    { label: "Model Answers",              id: "model_answers_content"       },
    { label: "Interview Preparation Tips", id: "preparation_tips_content"    },
    { label: "Common Mistakes to Avoid",   id: "common_mistakes_content"     },
    { label: "Revision Checklist",         id: "revision_checklist_content"  },
  ];

  const lines = [];
  sections.forEach(({ label, id }) => {
    const el = document.getElementById(id);
    if (el) {
      lines.push(`=== ${label} ===`);
      lines.push(el.innerText.trim());
      lines.push("");
    }
  });

  const fullText = lines.join("\n");

  try {
    await navigator.clipboard.writeText(fullText);

    // Provide visual confirmation
    const original = copyBtn.innerHTML;
    copyBtn.innerHTML = `<i class="bi bi-check2-all me-2 text-success"></i>Copied!`;
    copyBtn.classList.add("btn-success");
    copyBtn.classList.remove("btn-outline-primary");

    setTimeout(() => {
      copyBtn.innerHTML = original;
      copyBtn.classList.remove("btn-success");
      copyBtn.classList.add("btn-outline-primary");
    }, 2500);

  } catch {
    showAlert("Clipboard access denied. Please copy the content manually.", "warning");
  }
});

/* ==========================================================================
   Smooth scroll for in-page anchor links
   ========================================================================== */
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
  anchor.addEventListener("click", (e) => {
    const targetId = anchor.getAttribute("href").slice(1);
    const target   = document.getElementById(targetId);
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth", block: "start" });

      // Close mobile navbar if open
      const navCollapse = document.getElementById("navContent");
      if (navCollapse && navCollapse.classList.contains("show")) {
        const bsCollapse = bootstrap.Collapse.getInstance(navCollapse);
        bsCollapse?.hide();
      }
    }
  });
});
