const esc = (s) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

let selectedFile = null;
let allDiseases = [];

// Theme toggle
const rootEl = document.documentElement;
const themeToggle = document.getElementById("themeToggle");
const themeIcon = themeToggle?.querySelector(".theme-icon");

function applyTheme(theme) {
  if (theme) {
    rootEl.setAttribute("data-theme", theme);
    localStorage.setItem("cropai-theme", theme);
  }
  const isDark =
    rootEl.getAttribute("data-theme") === "dark" ||
    (!rootEl.getAttribute("data-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (themeIcon) themeIcon.textContent = isDark ? "🌙" : "☀️";
}

applyTheme(localStorage.getItem("cropai-theme"));
themeToggle?.addEventListener("click", () => {
  const currentlyDark =
    rootEl.getAttribute("data-theme") === "dark" ||
    (!rootEl.getAttribute("data-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches);
  applyTheme(currentlyDark ? "light" : "dark");
});

// Tabs
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab, .tab-panel").forEach((el) => el.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-selected", "false"));
    btn.classList.add("active");
    btn.setAttribute("aria-selected", "true");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "history") loadHistory();
    if (btn.dataset.tab === "kb" && allDiseases.length === 0) loadKB();
  });
});

// System health
async function checkHealth() {
  const badge = document.getElementById("statusBadge");
  const textEl = badge.querySelector(".status-text") || badge;
  try {
    const r = await fetch("/api/health");
    const h = await r.json();
    badge.classList.remove("is-offline");
    textEl.textContent = h.classifier_loaded
      ? `Model Ready (${h.unet_loaded ? "U-Net" : "HSV"} + ${h.db_backend})`
      : `Severity Mode (${h.db_backend})`;
  } catch {
    badge.classList.add("is-offline");
    textEl.textContent = "Offline";
  }
}
checkHealth();

// Sync crop select & quick crop chips
const cropHint = document.getElementById("cropHint");
const cropChips = document.querySelectorAll(".crop-chip");

function syncCropChips(value) {
  cropChips.forEach((c) => c.classList.toggle("active", c.dataset.crop === value));
}

cropChips.forEach((chip) => {
  chip.addEventListener("click", () => {
    cropHint.value = chip.dataset.crop;
    syncCropChips(chip.dataset.crop);
  });
});
cropHint.addEventListener("change", () => syncCropChips(cropHint.value));

// File upload & drag/drop
const fileInput = document.getElementById("fileInput");
const dropZone = document.getElementById("dropZone");
const previewImg = document.getElementById("previewImg");
const previewEmpty = document.getElementById("previewEmpty");
const previewFrame = document.getElementById("previewFrame");
const previewFileName = document.getElementById("previewFileName");

function setFile(file) {
  if (!file) return;
  selectedFile = file;
  previewImg.src = URL.createObjectURL(file);
  previewImg.hidden = false;
  previewEmpty.hidden = true;
  if (previewFrame) previewFrame.hidden = false;
  if (previewFileName) previewFileName.textContent = file.name || "leaf-image";
}

fileInput.addEventListener("change", (e) => setFile(e.target.files[0]));
dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("drag"); });
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag"));
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag");
  if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
});

// Weather presets
document.querySelectorAll(".preset-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.getElementById("tempInput").value = chip.dataset.temp;
    document.getElementById("humInput").value = chip.dataset.hum;
    document.getElementById("rainInput").value = chip.dataset.rain;
    document.getElementById("weatherLoc").textContent = `Applied preset: ${chip.textContent.trim()}`;
  });
});

// Live weather lookup
document.getElementById("fetchWeatherBtn").addEventListener("click", async () => {
  const city = document.getElementById("cityInput").value.trim();
  const locEl = document.getElementById("weatherLoc");
  const btn = document.getElementById("fetchWeatherBtn");
  const label = btn.querySelector(".btn-label") || btn;
  if (!city) {
    locEl.textContent = "Enter a city name first.";
    return;
  }
  locEl.textContent = "Fetching weather…";
  btn.disabled = true;
  label.textContent = "Fetching…";
  try {
    const r = await fetch(`/api/weather?city=${encodeURIComponent(city)}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.detail || "Lookup failed");
    document.getElementById("tempInput").value = j.temp_c ?? "";
    document.getElementById("humInput").value = j.humidity ?? "";
    document.getElementById("rainInput").value = j.rain_mm ?? 0;
    locEl.textContent = `Loaded weather for ${j.location}`;
  } catch (err) {
    locEl.textContent = `Weather error: ${err.message}`;
  } finally {
    btn.disabled = false;
    label.textContent = "Fetch Live Weather";
  }
});

// Animate progress bars & gauges after render
function animateMeters(container) {
  requestAnimationFrame(() => {
    container.querySelectorAll(".bar-fill[data-width]").forEach((bar) => {
      bar.style.width = bar.dataset.width;
    });
    container.querySelectorAll(".gauge-fg[data-offset]").forEach((circle) => {
      circle.style.strokeDashoffset = circle.dataset.offset;
    });
  });
}

// Run diagnosis
document.getElementById("analyseBtn").addEventListener("click", async () => {
  if (!selectedFile) {
    dropZone.classList.add("drag");
    setTimeout(() => dropZone.classList.remove("drag"), 500);
    return alert("Please select a leaf image first.");
  }
  const btn = document.getElementById("analyseBtn");
  const btnText = btn.querySelector(".btn-text") || btn;
  const out = document.getElementById("resultArea");

  btn.disabled = true;
  btnText.textContent = "Scanning Leaf Tissue…";
  previewFrame?.classList.add("scanning");
  out.innerHTML = `
    <div class="card loading-card reveal-up">
      <div class="spinner-ring" aria-hidden="true"></div>
      <div>
        <strong>Analysing leaf image…</strong>
        <div class="muted small-inline">Running quality checks, lesion segmentation, and advisory engine</div>
      </div>
    </div>`;

  const fd = new FormData();
  fd.append("file", selectedFile);
  fd.append("lang", document.getElementById("langSelect").value);
  fd.append("crop_hint", document.getElementById("cropHint").value);
  const t = document.getElementById("tempInput").value;
  const h = document.getElementById("humInput").value;
  const rVal = document.getElementById("rainInput").value;
  if (t !== "") fd.append("temp_c", t);
  if (h !== "") fd.append("humidity", h);
  if (rVal !== "") fd.append("rain_mm", rVal);

  try {
    const res = await fetch("/api/predict", { method: "POST", body: fd });
    const j = await res.json();
    if (!res.ok) throw new Error(j.detail || "Prediction failed");
    renderResult(j);
    out.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    out.innerHTML = `<div class="card reveal-up">Error: ${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btnText.textContent = "Analyse Leaf";
    previewFrame?.classList.remove("scanning");
  }
});

function renderResult(j) {
  const rec = j.recommendation;
  const warnings = (j.quality?.warnings || [])
    .map((w) => `<div class="alert">⚠ ${esc(w)}</div>`)
    .join("");
  const notice = j.model_notice ? `<div class="alert">ℹ ${esc(j.model_notice)}</div>` : "";

  const top3Html = (j.top3 || []).length
    ? j.top3
        .map(
          (t) => `<div class="bar-row">
            <div class="bar-label"><span>${esc(t.class.replace(/___/g, " — ").replace(/_/g, " "))}</span><span>${(t.p * 100).toFixed(1)}%</span></div>
            <div class="bar-track"><div class="bar-fill" data-width="${(t.p * 100).toFixed(1)}%"></div></div>
          </div>`
        )
        .join("")
    : `<p class="muted small">Classifier weights not trained yet — showing segmentation &amp; severity estimate.</p>`;

  const gradcamBox = j.gradcam_png_b64
    ? `<figure class="img-box" data-zoom><img src="data:image/png;base64,${j.gradcam_png_b64}" alt="Grad-CAM"><figcaption>Grad-CAM Explanation</figcaption></figure>`
    : "";

  const weatherCard = j.weather_risk
    ? `<div class="card reveal-up delay-2">
        <h3>Environmental Disease Risk</h3>
        <span class="pill pill-${esc(j.weather_risk.level)}">${esc(j.weather_risk.level)} Risk</span>
        <p class="small">${esc(j.weather_risk.advisory)}</p>
        <p class="muted small">Temp: ${j.weather_risk.inputs.temp_c}°C · Humidity: ${j.weather_risk.inputs.humidity}% · Rain: ${j.weather_risk.inputs.rain_mm} mm (heuristic)</p>
      </div>`
    : "";

  const sevPct = Math.max(0, Math.min(Number(j.severity_pct) || 0, 100));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const targetOffset = circumference - (sevPct / 100) * circumference;

  const out = document.getElementById("resultArea");
  out.innerHTML = `
    ${warnings}
    ${notice}
    <div class="grid-2">
      <div class="card reveal-up">
        <div class="muted small">${esc(rec.crop)} · ${esc(rec.cause)}</div>
        <div class="big-title">${esc(rec.disease)}</div>
        ${j.confidence != null ? `<p>Confidence: <strong>${(j.confidence * 100).toFixed(1)}%</strong></p>` : ""}
        <p class="small">${esc(rec.symptoms)}</p>
        ${top3Html}
      </div>

      <div class="card reveal-up delay-1">
        <h3>Severity Estimation</h3>
        <div class="severity-row">
          <div class="gauge-wrap" aria-hidden="true">
            <svg class="gauge-svg" viewBox="0 0 84 84">
              <circle class="gauge-bg" cx="42" cy="42" r="${radius}"></circle>
              <circle class="gauge-fg sev-${esc(j.severity_level)}" cx="42" cy="42" r="${radius}"
                stroke-dasharray="${circumference.toFixed(2)}"
                stroke-dashoffset="${circumference.toFixed(2)}"
                data-offset="${targetOffset.toFixed(2)}"></circle>
            </svg>
            <div class="gauge-text">${j.severity_pct}%</div>
          </div>
          <div>
            <div class="big-title" style="margin-bottom:4px">${j.severity_pct}% <span class="pill pill-${esc(j.severity_level)}">${esc(j.severity_level)}</span></div>
            <p class="muted small" style="margin:0">Affected pixels: ${j.lesion_pixels} / ${j.leaf_pixels} (${esc(j.segmentation_method)})</p>
          </div>
        </div>
        <div class="bar-track" style="margin:10px 0"><div class="bar-fill" data-width="${sevPct}%"></div></div>
        <p class="muted small">Thresholds (0–5% Low, 5–20% Moderate, &gt;20% High) are illustrative.</p>
      </div>
    </div>

    <div class="card reveal-up delay-2">
      <h3>Visual Evidence <span class="muted small-inline">(click any image to enlarge)</span></h3>
      <div class="grid-3">
        <figure class="img-box" data-zoom><img src="data:image/png;base64,${j.original_png_b64}" alt="Original"><figcaption>Original (256×256)</figcaption></figure>
        <figure class="img-box" data-zoom><img src="data:image/png;base64,${j.overlay_png_b64}" alt="Lesion Overlay"><figcaption>Highlighted Affected Region</figcaption></figure>
        ${gradcamBox}
      </div>
    </div>

    ${weatherCard}

    <div class="card reveal-up delay-3">
      <h3>Recommended Next Steps</h3>
      <ol class="steps-list">${rec.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      <p class="muted small">${esc(rec.disclaimer)}</p>
    </div>
  `;

  animateMeters(out);
  bindZoomCards(out);
}

// Lightbox modal for visual evidence
const imgModal = document.getElementById("imgModal");
const imgModalImg = document.getElementById("imgModalImg");
const imgModalCaption = document.getElementById("imgModalCaption");
const imgModalClose = document.getElementById("imgModalClose");

function bindZoomCards(scope) {
  scope.querySelectorAll("[data-zoom]").forEach((fig) => {
    fig.addEventListener("click", () => {
      const img = fig.querySelector("img");
      const cap = fig.querySelector("figcaption");
      if (!img) return;
      imgModalImg.src = img.src;
      imgModalCaption.textContent = cap ? cap.textContent : "";
      imgModal.hidden = false;
      imgModal.setAttribute("aria-hidden", "false");
    });
  });
}

function closeImgModal() {
  if (!imgModal) return;
  imgModal.hidden = true;
  imgModal.setAttribute("aria-hidden", "true");
}

imgModalClose?.addEventListener("click", closeImgModal);
imgModal?.querySelector(".img-modal-backdrop")?.addEventListener("click", closeImgModal);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && imgModal && !imgModal.hidden) closeImgModal();
});

// History tab
async function loadHistory() {
  const r = await fetch("/api/history?limit=50");
  const data = await r.json();
  const s = data.stats;

  document.getElementById("historyStats").innerHTML = `
    <div class="kpi reveal-up"><div class="muted small">Total Scans</div><div class="val">${s.total_scans}</div></div>
    <div class="kpi reveal-up delay-1"><div class="muted small">Avg Severity</div><div class="val">${s.avg_severity_pct}%</div></div>
    <div class="kpi reveal-up delay-2"><div class="muted small">High Severity Cases</div><div class="val">${s.by_severity?.High || 0}</div></div>
  `;

  const sevBars = ["Low", "Moderate", "High"]
    .map((lvl) => {
      const cnt = s.by_severity?.[lvl] || 0;
      const pct = s.total_scans ? Math.round((100 * cnt) / s.total_scans) : 0;
      return `<div class="bar-row"><div class="bar-label"><span>${lvl}</span><span>${cnt}</span></div><div class="bar-track"><div class="bar-fill" data-width="${pct}%"></div></div></div>`;
    })
    .join("");

  const disBars = Object.entries(s.by_disease || {})
    .slice(0, 5)
    .map(([name, cnt]) => {
      const pct = s.total_scans ? Math.round((100 * cnt) / s.total_scans) : 0;
      return `<div class="bar-row"><div class="bar-label"><span>${esc(name)}</span><span>${cnt}</span></div><div class="bar-track"><div class="bar-fill" data-width="${pct}%"></div></div></div>`;
    })
    .join("");

  const chartsEl = document.getElementById("historyCharts");
  chartsEl.innerHTML = `
    <div class="kpi reveal-up"><h3>Severity Distribution</h3>${sevBars}</div>
    <div class="kpi reveal-up delay-1"><h3>Top Conditions</h3>${disBars || '<p class="muted small">No scans yet.</p>'}</div>
  `;
  animateMeters(chartsEl);

  const tbody = document.querySelector("#historyTable tbody");
  tbody.innerHTML = data.items
    .map(
      (it) => `<tr>
        <td>${esc(it.created_at.slice(0, 19).replace("T", " "))}</td>
        <td>${esc(it.crop)}</td>
        <td>${esc(it.disease_name)}</td>
        <td>${it.confidence != null ? (it.confidence * 100).toFixed(1) + "%" : "—"}</td>
        <td>${it.severity_pct}% (${esc(it.severity_level)})</td>
        <td>${esc(it.weather_risk_level || "—")}</td>
      </tr>`
    )
    .join("");
}

document.getElementById("clearHistoryBtn").addEventListener("click", async () => {
  await fetch("/api/history", { method: "DELETE" });
  loadHistory();
});

// Knowledge Base tab
async function loadKB() {
  const r = await fetch("/api/diseases");
  const data = await r.json();
  allDiseases = data.diseases || [];
  renderKB();
}

function renderKB() {
  const crop = document.getElementById("cropFilter").value;
  const items = crop === "All" ? allDiseases : allDiseases.filter((d) => d.crop === crop);
  document.getElementById("kbGrid").innerHTML = items
    .map(
      (d, idx) => `<div class="kb-item" style="animation-delay:${Math.min(idx * 35, 350)}ms">
        <span class="pill ${d.healthy ? "pill-Low" : "pill-Moderate"}">${esc(d.crop)}</span>
        <h3>${esc(d.name)}</h3>
        <div class="muted small">${esc(d.cause)}</div>
        <p class="small">${esc(d.symptoms)}</p>
      </div>`
    )
    .join("");
}
document.getElementById("cropFilter").addEventListener("change", renderKB);
