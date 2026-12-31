const MOCKUP = window.BRESSER_DASHBOARD_MOCKUP__ === true;

const ENTITY = Object.freeze({
  temperature: "sensor/Temperature",
  humidity: "sensor/Humidity",
  dewPoint: "sensor/Dew Point",
  absoluteHumidity: "sensor/Absolute Humidity",
  dewPointSpread: "sensor/Dew Point Spread",
  windChill: "sensor/Wind Chill",
  heatIndex: "sensor/Heat Index",
  feelsLike: "sensor/Feels Like",
  windSpeed: "sensor/Wind Speed",
  windGust: "sensor/Wind Gust",
  windDirection: "sensor/Wind Direction",
  windForce: "sensor/Wind Force",
  rain: "sensor/Rain",
  rainRate5m: "sensor/Rain Rate 5m",
  rainRate1h: "sensor/Rain Rate 1h",
  rainRate10m: "sensor/Rain Rate 10m",
  rainTotal1h: "sensor/Rain Total 1h",
  rainTotalSinceReset: "sensor/Rain Total Since Reset",
  rainEventTotal: "sensor/Rain Event Total",
  windAverage: "sensor/Wind Average 10m",
  windGustMax: "sensor/Wind Gust Max 10m",
  windDirectionAverage: "sensor/Wind Direction Average 10m",
  windGustFactor: "sensor/Wind Gust Factor",
  illuminance: "sensor/Illuminance",
  uv: "sensor/UV Index",
  rssi: "sensor/Signal",
  rssiAverage: "sensor/RSSI Average 15m",
  rssiMinimum: "sensor/RSSI Minimum 15m",
  frames: "sensor/Frames Received",
  decodedFrames: "sensor/Decoded Frames",
  frameLoss: "sensor/Estimated Frame Loss",
  frameInterval: "sensor/Frame Interval Average",
  frameJitter: "sensor/Frame Interval Jitter",
  pressure: "sensor/Pressure",
  pressureRelative: "sensor/Pressure Relative",
  pressureOffset: "number/Pressure Offset",
  pressureRate: "sensor/Pressure Rate",
  pressureTendency: "sensor/Pressure Tendency 3h",
  historyRaw: "sensor/History Raw Samples",
  historyAggregate: "sensor/History Aggregate Samples",
  online: "binary_sensor/Online",
  batteryLow: "binary_sensor/Battery Low",
  startup: "binary_sensor/Startup",
  rainActive: "binary_sensor/Rain Active",
  windLull: "binary_sensor/Wind Lull",
  linkStale: "binary_sensor/Decoded Link Stale",
  linkOffline: "binary_sensor/Decoded Link Offline",
  plausibilityWarning: "binary_sensor/Measurement Plausibility Warning",
  pressureStale: "binary_sensor/Pressure Input Stale",
  pressureFallingFast: "binary_sensor/Pressure Falling Fast",
  stormWatch: "binary_sensor/Storm Watch",
  lastSeen: "text_sensor/Last Seen",
  plausibilityIssues: "text_sensor/Plausibility Issues",
  transmitter: "text_sensor/Transmitter ID",
  transmitterStatus: "text_sensor/Transmitter Status",
  rawFrame: "text_sensor/Last Raw Frame",
  unknownDevices: "text_sensor/Unknown Bresser devices"
});

const ENTITY_IDS = new Set(Object.values(ENTITY));
const WEATHER_ENTITY_IDS = new Set([
  ENTITY.temperature,
  ENTITY.humidity,
  ENTITY.dewPoint,
  ENTITY.absoluteHumidity,
  ENTITY.dewPointSpread,
  ENTITY.windChill,
  ENTITY.heatIndex,
  ENTITY.feelsLike,
  ENTITY.windSpeed,
  ENTITY.windGust,
  ENTITY.windDirection,
  ENTITY.rain,
  ENTITY.illuminance,
  ENTITY.uv,
  ENTITY.rssi
]);
const STORAGE_KEY = "bresser-weather-dashboard-history-v1";
const LAYOUT_STORAGE_KEY = "bresser-weather-dashboard-layout-v1";
// Bump on every dashboard change; shown in the footer and settings panel so you can
// confirm which build a flashed receiver is actually serving.
const DASHBOARD_VERSION = "3.2.0";
const LAYOUT_SECTION_DEFAULTS = Object.freeze([
  { id: "status", title: "Station status", selector: ".status-strip" },
  { id: "current", title: "Current conditions", selector: ".metrics-grid" },
  { id: "analytics", title: "Weather analytics", selector: ".panel-grid" },
  { id: "trends", title: "Trends", selector: ".charts-section" },
  { id: "insights", title: "Alerts & diagnostics", selector: ".bottom-grid" }
]);
const MAX_POINTS = 720;
const PRESSURE_TENDENCY_STEP_HPA = 1.5;
const state = new Map();
const history = MOCKUP ? [...(window.BRESSER_DASHBOARD_MOCKUP_BROWSER_HISTORY__ || [])] : loadHistory();
const frameEvents = [];
let weatherDirty = false;
let lastSampleFrame = history.length > 0 ? history[history.length - 1].frame : null;
let selectedRange = 60 * 60 * 1000;
let eventSource = null;
let polling = false;
let sampleTimer = null;
let renderTimer = null;
let lastDataAt = null;
let receiverUptime = null;
let connectionMode = "";
let connectionText = "";
let deviceHistory = [];
let deviceRecords = {};
let deviceWindDirection = { samples: 0, coverage_s: 0, bins: Array(16).fill(0) };
let deviceHistoryError = "";
let deviceHistoryLoading = false;
let layoutEditing = false;
let layoutDrag = null;
let layoutStorageAvailable = true;
let lastFrameAt = null;
let lastFrameCounter = null;
let heartbeatTimer = null;
let instrumentAnimation = null;
let lastInstrumentAnimationTime = null;
const reducedMotionQuery = typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)")
  : null;
const instrumentMotion = {
  initialized: false,
  settled: false,
  direction: 0,
  targetDirection: 0,
  speed: 0,
  targetSpeed: 0,
  gust: 0,
  targetGust: 0,
  uv: 0,
  targetUv: 0,
  rssi: -100,
  targetRssi: -100,
  windValid: false,
  uvValid: false,
  rssiValid: false
};
const CARDINAL_LABELS = Object.freeze([["N", 0], ["E", 90], ["S", 180], ["W", 270]]);
const COMPASS_RINGS = Object.freeze([0.55, 0.82, 1]);
const EMPTY_WIND_BINS = Object.freeze(Array(16).fill(0));

// Theme palette: every canvas/chart color resolves from the CSS custom properties so the
// Settings panel can re-theme the page (dark default, light override) without touching JS.
const PALETTE_VARS = Object.freeze({
  bg: "--bg", surface: "--surface", raised: "--raised", well: "--well",
  line: "--line", lineStrong: "--line-strong", text: "--text", muted: "--muted",
  faint: "--faint", cyan: "--cyan", ice: "--ice", amber: "--amber", orange: "--orange",
  emerald: "--emerald", crimson: "--crimson", neutral: "--neutral", gridMinor: "--grid-minor", violet: "--violet"
});
const PALETTE_FALLBACK = Object.freeze({
  bg: "#0B0F14", surface: "#121820", raised: "#171F27", well: "#080C11",
  line: "#2A333D", lineStrong: "#3B4752", text: "#E7EDF2", muted: "#9AA8B5",
  faint: "#7F8D99", cyan: "#67D5E8", ice: "#A5E8F2", amber: "#F2B84B", orange: "#F08A4B",
  emerald: "#42D39A", crimson: "#FF5D6C", neutral: "#8B98A5", gridMinor: "#171F27", violet: "#B392F0"
});
const palette = { ...PALETTE_FALLBACK };
function refreshPalette() {
  if (typeof getComputedStyle !== "function") return;
  const styles = getComputedStyle(document.documentElement);
  for (const key of Object.keys(PALETTE_VARS)) {
    const value = styles.getPropertyValue(PALETTE_VARS[key]).trim();
    if (value) palette[key] = value;
  }
}

const PREFS_STORAGE_KEY = "bresser-weather-dashboard-prefs-v1";
const themeQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: light)") : null;

function prefsDefaults() {
  return { version: 1, theme: "dark", range: 60 * 60 * 1000, density: "default", hidden: [] };
}

function loadPrefs() {
  const prefs = prefsDefaults();
  let raw;
  try {
    raw = localStorage.getItem(PREFS_STORAGE_KEY);
  } catch {
    return prefs;
  }
  if (!raw) return prefs;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return prefs;
    if (parsed.theme === "dark" || parsed.theme === "light" || parsed.theme === "auto") prefs.theme = parsed.theme;
    if (Number.isFinite(parsed.range)) prefs.range = parsed.range;
    if (parsed.density === "compact") prefs.density = "compact";
    if (Array.isArray(parsed.hidden)) prefs.hidden = parsed.hidden.filter(item => typeof item === "string");
  } catch {
    return prefsDefaults();
  }
  return prefs;
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be blocked; the ESP-side copy is the source of truth anyway.
  }
  syncSettingsToEsp();
}

// Dashboard settings live on the ESP32-S3 itself (flash-backed via
// /api/bresser/prefs), so they survive browser wipes, device changes and firmware
// updates. localStorage is only a local cache of what the ESP last reported.
async function fetchServerSettings() {
  if (MOCKUP) return;
  let payload;
  try {
    const response = await fetch("/api/bresser/prefs", { cache: "no-store" });
    if (!response.ok) return;
    payload = await response.json();
  } catch {
    return;
  }
  if (!payload || typeof payload !== "object") return;
  if (payload.prefs && typeof payload.prefs === "object") {
    if (payload.prefs.theme === "dark" || payload.prefs.theme === "light" || payload.prefs.theme === "auto") prefs.theme = payload.prefs.theme;
    if (Number.isFinite(payload.prefs.range)) prefs.range = payload.prefs.range;
    if (payload.prefs.density === "compact") prefs.density = "compact";
    if (Array.isArray(payload.prefs.hidden)) prefs.hidden = payload.prefs.hidden.filter(item => typeof item === "string");
  }
  if (payload.layout && payload.layout.activeProfile) {
    const active = payload.layout.activeProfile;
    const profile = currentLayoutState.profiles[active] ? currentLayoutState.profiles[active] : sanitizeProfile(null);
    if (Array.isArray(payload.layout.order)) profile.order = payload.layout.order.filter(item => typeof item === "string");
    if (payload.layout.collapsed && typeof payload.layout.collapsed === "object") profile.collapsed = payload.layout.collapsed;
    currentLayoutState.profiles[active] = profile;
    currentLayoutState.activeProfile = active;
  }
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(currentLayoutState));
  } catch {
    // Ignore: ESP-side storage still holds the settings.
  }
  applyPrefs();
  applyLayoutState(activeProfile());
  refreshProfileSelect();
  if (byId("settingsPanel")) buildSettingsPanel();
  syncThemeToggle();
  setText("layoutStatus", MOCKUP ? layoutSavedMessage() : "Restored from the receiver · saved on flash and in this browser");
  queueRender();
}

let espSyncTimer = null;
function syncSettingsToEsp() {
  if (MOCKUP) return;
  if (espSyncTimer) clearTimeout(espSyncTimer);
  espSyncTimer = setTimeout(() => {
    espSyncTimer = null;
    const active = currentLayoutState.profiles[currentLayoutState.activeProfile] || sanitizeProfile(null);
    fetch("/api/bresser/prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prefs,
        layout: { activeProfile: currentLayoutState.activeProfile, order: active.order, collapsed: active.collapsed }
      })
    }).catch(() => {});
  }, 750);
}

const prefs = loadPrefs();

function resolvedTheme() {
  if (prefs.theme === "auto") return themeQuery && themeQuery.matches ? "light" : "dark";
  return prefs.theme;
}

function applyTheme() {
  markChartsDirty();
  document.documentElement.dataset.theme = resolvedTheme();
  refreshPalette();
  queueRender();
}

function syncThemeToggle() {
  const toggle = byId("themeToggle");
  if (toggle) toggle.textContent = resolvedTheme() === "light" ? "🌙" : "☀️";
}

const HIDEABLES = Object.freeze([
  { label: "Section · Station status", selector: '[data-section="status"]' },
  { label: "Section · Current conditions", selector: '[data-section="current"]' },
  { label: "Section · Weather analytics", selector: '[data-section="analytics"]' },
  { label: "Section · Trends", selector: '[data-section="trends"]' },
  { label: "Section · Alerts & diagnostics", selector: '[data-section="insights"]' },
  { label: "Hero · temperature", selector: ".hero-temperature" },
  { label: "Hero · wind", selector: ".hero-wind" },
  { label: "Hero · pressure", selector: ".hero-pressure" },
  { label: "Hero · rain", selector: ".hero-rain" },
  { label: "Panel · wind direction", selector: "#panelWindDirection" },
  { label: "Panel · wind rose", selector: "#panelWindRose" },
  { label: "Panel · UV exposure", selector: "#panelUv" },
  { label: "Panel · rain monitor", selector: "#panelRain" },
  { label: "Panel · pressure & tendency", selector: "#panelPressure" },
  { label: "Panel · weather records", selector: "#panelRecords" },
  { label: "Panel · weather indicators", selector: "#panelAlerts" },
  { label: "Panel · receiver diagnostics", selector: "#panelDiagnostics" },
  { label: "Chart · climate", selector: "#cardClimate" },
  { label: "Chart · wind", selector: "#cardWind" },
  { label: "Chart · humidity", selector: "#cardHumidity" },
  { label: "Chart · moisture", selector: "#cardMoisture" },
  { label: "Chart · pressure", selector: "#cardPressure" },
  { label: "Chart · rain history", selector: "#cardRainHistory" },
  { label: "Chart · RF signal", selector: "#cardRf" }
]);

function applyHidden() {
  for (const item of HIDEABLES) {
    const element = document.querySelector(item.selector);
    if (element) element.hidden = prefs.hidden.includes(item.selector);
  }
}

function applyPrefs() {
  applyTheme();
  syncThemeToggle();
  selectedRange = Number.isFinite(prefs.range) ? prefs.range : 60 * 60 * 1000;
  document.querySelectorAll("[data-range]").forEach(button => {
    button.classList.toggle("active", Number(button.dataset.range) === selectedRange);
  });
  document.body.classList.toggle("compact", prefs.density === "compact");
  applyHidden();
}

const UV_GAUGE = { minimum: 0, maximum: 12, unit: "UVI", colorKey: "amber", label: "UV INDEX" };
const RSSI_GAUGE = { minimum: -100, maximum: -40, unit: "dBm", colorKey: "emerald", label: "RSSI" };

function byId(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = value;
}

function setStatus(id, value, tone = "") {
  setText(id, value);
  const element = byId(id);
  if (element) element.className = tone;
}

function payloadNumber(payload) {
  if (!payload) return null;
  if (typeof payload.value === "number" && Number.isFinite(payload.value)) return payload.value;
  if (typeof payload.value === "string" && payload.value.trim() !== "") {
    const value = Number(payload.value);
    if (Number.isFinite(value)) return value;
  }
  const value = Number.parseFloat(payload.state);
  return Number.isFinite(value) ? value : null;
}

function numberFor(key) {
  return payloadNumber(state.get(ENTITY[key]));
}

function textFor(key) {
  const payload = state.get(ENTITY[key]);
  if (!payload) return "—";
  const value = payload.state ?? payload.value;
  return value === undefined || value === null || value === "" ? "—" : String(value);
}

function boolFor(key) {
  const payload = state.get(ENTITY[key]);
  if (!payload) return null;
  if (typeof payload.value === "boolean") return payload.value;
  if (typeof payload.state === "string") {
    if (payload.state.toUpperCase() === "ON") return true;
    if (payload.state.toUpperCase() === "OFF") return false;
  }
  return null;
}

function unitFor(key, fallback) {
  const payload = state.get(ENTITY[key]);
  return payload && payload.uom ? payload.uom : fallback;
}

function formatNumber(value, decimals = 1) {
  return Number.isFinite(value) ? value.toFixed(decimals) : "—";
}

function formatSigned(value, decimals = 1) {
  if (!Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(decimals)}`;
}

function formatInteger(value) {
  return Number.isFinite(value) ? Math.round(value).toLocaleString() : "—";
}

function formatTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function formatAxisTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatRecordTime(timestamp) {
  if (!Number.isFinite(timestamp)) return "time unavailable";
  return new Date(timestamp).toLocaleString([], {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false
  });
}

function formatUptime(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return parsed.filter(point => point && Number.isFinite(point.time) && point.time >= cutoff).slice(-MAX_POINTS);
  } catch {
    return [];
  }
}

function saveHistory() {
  if (MOCKUP) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  } catch {
    return;
  }
}

function applyPayload(payload) {
  if (!payload || typeof payload.id !== "string" || !ENTITY_IDS.has(payload.id)) return;
  const previous = state.get(payload.id) || {};
  state.set(payload.id, { ...previous, ...payload, receivedAt: Date.now() });
  lastDataAt = Date.now();
  if (WEATHER_ENTITY_IDS.has(payload.id) && Number.isFinite(payloadNumber(payload))) weatherDirty = true;
  if (payload.id === ENTITY.frames) recordFrame(payload);
  scheduleSample();
  queueRender();
}

function recordFrame(payload) {
  const value = payloadNumber(payload);
  if (!Number.isFinite(value)) return;
  if (lastFrameCounter === value) return;
  const previous = frameEvents[frameEvents.length - 1];
  if (previous && value < previous.value) frameEvents.length = 0;
  const now = Date.now();
  frameEvents.push({ time: now, value });
  if (frameEvents.length > 2000) frameEvents.splice(0, frameEvents.length - 2000);
  lastFrameCounter = value;
  lastFrameAt = now;
  updateHeartbeat();
  scheduleInstrumentAnimation();
}

function scheduleSample() {
  if (sampleTimer !== null) clearTimeout(sampleTimer);
  sampleTimer = setTimeout(() => {
    sampleTimer = null;
    sampleHistory();
  }, 400);
}

function sampleHistory() {
  if (MOCKUP) return;
  const frame = numberFor("frames");
  if (!Number.isFinite(frame)) return;
  if (frame === lastSampleFrame) {
    weatherDirty = false;
    return;
  }
  if (!weatherDirty) return;
  const point = {
    time: Date.now(),
    frame,
    temperature: numberFor("temperature"),
    humidity: numberFor("humidity"),
    dewPoint: numberFor("dewPoint"),
    absoluteHumidity: numberFor("absoluteHumidity"),
    dewPointSpread: numberFor("dewPointSpread"),
    windChill: numberFor("windChill"),
    heatIndex: numberFor("heatIndex"),
    feelsLike: numberFor("feelsLike"),
    windSpeed: numberFor("windSpeed"),
    windGust: numberFor("windGust"),
    windDirection: numberFor("windDirection"),
    windForce: numberFor("windForce"),
    rain: numberFor("rain"),
    uv: numberFor("uv"),
    illuminance: numberFor("illuminance"),
    rssi: numberFor("rssi"),
    rainRate: numberFor("rainRate5m"),
    rainRate10m: numberFor("rainRate10m"),
    rainTotal1h: numberFor("rainTotal1h"),
    rainTotalSinceReset: numberFor("rainTotalSinceReset"),
    rainEvent: numberFor("rainEventTotal"),
    windAverage: numberFor("windAverage"),
    windGustFactor: numberFor("windGustFactor"),
    pressure: numberFor("pressure"),
    pressureRelative: numberFor("pressureRelative"),
    pressureOffset: numberFor("pressureOffset"),
    pressureTendency: numberFor("pressureTendency"),
    frameLoss: numberFor("frameLoss")
  };
  const weatherKeys = ["temperature", "humidity", "dewPoint", "windSpeed", "windGust", "rain", "uv", "illuminance"];
  if (!weatherKeys.some(key => Number.isFinite(point[key]))) {
    weatherDirty = false;
    return;
  }
  weatherDirty = false;
  lastSampleFrame = frame;
  history.push(point);
  markChartsDirty();
  if (history.length > MAX_POINTS) history.splice(0, history.length - MAX_POINTS);
  saveHistory();
  queueRender();
}

function queueRender() {
  if (renderTimer !== null) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    render();
  }, 120);
}

function setConnection(mode, text) {
  if (mode === connectionMode && text === connectionText) return;
  connectionMode = mode;
  connectionText = text;
  const dot = byId("connectionDot");
  if (dot) dot.className = `connection-dot ${mode}`;
  setText("connectionText", text);
}

function connectEvents() {
  if (MOCKUP) {
    setConnection("live", "Mockup · representative data");
    return;
  }
  if (!("EventSource" in window)) {
    setConnection("wait", "Polling · live data");
    pollAll();
    return;
  }
  eventSource = new EventSource("/events");
  eventSource.onopen = () => setConnection("live", "Live · event stream");
  eventSource.onerror = () => {
    setConnection("wait", "Reconnecting · polling fallback");
  };
  eventSource.addEventListener("ping", event => {
    try {
      const config = JSON.parse(event.data);
      if (Number.isFinite(config.uptime)) receiverUptime = config.uptime;
      if (config.title) document.title = `${config.title} · Live`;
    } catch {
      return;
    }
    setConnection("live", "Live · event stream");
    queueRender();
  });
  eventSource.addEventListener("state", event => {
    try {
      applyPayload(JSON.parse(event.data));
      setConnection("live", "Live · event stream");
    } catch {
      return;
    }
  });
}

async function pollAll() {
  if (MOCKUP || polling) return;
  polling = true;
  try {
    for (const id of ENTITY_IDS) {
      if (eventSource && eventSource.readyState === EventSource.OPEN) break;
      const path = id.split("/").map(part => encodeURIComponent(part)).join("/");
      try {
        const response = await fetch(`/${path}?detail=all`, { cache: "no-store" });
        if (response.ok) applyPayload(await response.json());
      } catch {
        continue;
      }
    }
    if (state.size > 0 && (!eventSource || eventSource.readyState !== EventSource.OPEN)) {
      setConnection("wait", "Polling · live data");
    }
  } finally {
    polling = false;
  }
}

function windCardinal(degrees) {
  const directions = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return directions[Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16];
}

function uvCategory(value) {
  if (!Number.isFinite(value)) return "—";
  if (value < 3) return "Low";
  if (value < 6) return "Moderate";
  if (value < 8) return "High";
  if (value < 11) return "Very high";
  return "Extreme";
}

function pressureTendencyLabel(value) {
  if (!Number.isFinite(value)) return "—";
  if (value >= PRESSURE_TENDENCY_STEP_HPA) return "Rising";
  if (value <= -PRESSURE_TENDENCY_STEP_HPA) return "Falling";
  return "Steady";
}

function signalQuality(value) {
  if (!Number.isFinite(value)) return "—";
  if (value >= -55) return "Excellent";
  if (value >= -67) return "Good";
  if (value >= -75) return "Fair";
  if (value >= -85) return "Weak";
  return "Very weak";
}

function lightLevel(value) {
  if (!Number.isFinite(value)) return "—";
  if (value < 10) return "Dark";
  if (value < 1000) return "Dim / indoor light";
  if (value < 10000) return "Daylight";
  return "Bright daylight";
}

function dewPointSpreadLabel(value) {
  if (!Number.isFinite(value)) return "Waiting for moisture data";
  if (value <= 2) return "Low spread · condensation possible";
  if (value <= 5) return "Moderate moisture margin";
  return "Larger moisture margin";
}

function frameRate() {
  if (MOCKUP) return 4.9;
  const cutoff = Date.now() - 5 * 60 * 1000;
  const recent = frameEvents.filter(event => event.time >= cutoff);
  if (recent.length < 2) return null;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const minutes = (last.time - first.time) / 60000;
  const frames = last.value - first.value;
  return minutes > 0 && frames >= 0 ? frames / minutes : null;
}

function rainDelta() {
  const points = history.filter(point => Number.isFinite(point.rain));
  if (points.length < 2) return { value: null, reset: false };
  const first = points[0].rain;
  const last = points[points.length - 1].rain;
  return last >= first ? { value: last - first, reset: false } : { value: null, reset: true };
}

async function fetchDeviceHistory() {
  if (deviceHistoryLoading) return;
  deviceHistoryLoading = true;
  try {
    let data;
    if (MOCKUP) {
      data = window.BRESSER_DASHBOARD_MOCKUP_DEVICE_HISTORY__;
    } else {
      const response = await fetch("/api/bresser/history?limit=288", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json();
    }
    if (!data || !Array.isArray(data.samples)) throw new Error("Invalid history response");
    deviceHistory = data.samples.filter(point => point && Number.isFinite(point.time));
    markChartsDirty();
    deviceRecords = data.records && typeof data.records === "object" ? data.records : {};
    deviceWindDirection = data.wind_direction_5m && Array.isArray(data.wind_direction_5m.bins)
      ? data.wind_direction_5m
      : { samples: 0, coverage_s: 0, bins: Array(16).fill(0) };
    deviceHistoryError = "";
  } catch (error) {
    deviceHistoryError = String(error && error.message ? error.message : error);
  } finally {
    deviceHistoryLoading = false;
    queueRender();
  }
}

function render() {
  if (chartsDirty) renderCharts();
  const temperature = numberFor("temperature");
  const humidity = numberFor("humidity");
  const dewPoint = numberFor("dewPoint");
  const absoluteHumidity = numberFor("absoluteHumidity");
  const dewPointSpread = numberFor("dewPointSpread");
  const windSpeed = numberFor("windSpeed");
  const windGust = numberFor("windGust");
  const windDirection = numberFor("windDirection");
  const windForce = numberFor("windForce");
  const rain = numberFor("rain");
  const uv = numberFor("uv");
  const illuminance = numberFor("illuminance");
  const rssi = numberFor("rssi");
  const frames = numberFor("frames");
  const online = boolFor("online");
  const batteryLow = boolFor("batteryLow");
  const rainRate = numberFor("rainRate5m");
  const rainRate10m = numberFor("rainRate10m");
  const rainTotal1h = numberFor("rainTotal1h");
  const rainEvent = numberFor("rainEventTotal");
  const windAverage = numberFor("windAverage");
  const windGustMax = numberFor("windGustMax");
  const gustFactor = numberFor("windGustFactor");
  const frameLoss = numberFor("frameLoss");
  const frameJitter = numberFor("frameJitter");
  const pressure = numberFor("pressure");
  const pressureRelative = numberFor("pressureRelative");
  const pressureOffset = numberFor("pressureOffset");
  const pressureRate = numberFor("pressureRate");
  const pressureTendency = numberFor("pressureTendency");
  const pressureStale = boolFor("pressureStale");
  const linkStale = boolFor("linkStale");
  const linkOffline = boolFor("linkOffline");
  const feelsLike = numberFor("feelsLike");
  const windChill = numberFor("windChill");
  const heatIndex = numberFor("heatIndex");

  setText("connectionLast", MOCKUP ? "Representative data · design mockup" : lastDataAt ? `Updated ${formatTime(lastDataAt)}` : "Waiting for the first frame");
  setStatus("onlineState", online === null ? "—" : online ? "Online" : "Offline", online === null ? "" : online ? "good" : "bad");
  setStatus("batteryState", batteryLow === null ? "—" : batteryLow ? "Low" : "OK", batteryLow === null ? "" : batteryLow ? "warn" : "good");
  const lastSeenRaw = textFor("lastSeen");
  const lastSeenEl = byId("lastSeenState");
  if (lastSeenEl) {
    const parsedSeen = Date.parse(lastSeenRaw);
    if (Number.isFinite(parsedSeen)) {
      lastSeenEl.textContent = formatTime(parsedSeen);
      lastSeenEl.title = lastSeenRaw;
    } else {
      lastSeenEl.textContent = lastSeenRaw;
      lastSeenEl.removeAttribute("title");
    }
  }
  setText("transmitterState", textFor("transmitter"));
  setText("heartbeatFrame", `FRAME ${formatInteger(frames)}`);

  setText("heroTemperature", formatNumber(temperature, 1));
  setText("heroFeelsLike", formatNumber(feelsLike, 1));
  setText("heroDewPoint", formatNumber(dewPoint, 1));
  setText("heroHumidity", formatNumber(humidity, 0));
  setText("heroPressure", formatNumber(pressureRelative, 1));
  setText("heroPressureAbsolute", formatNumber(pressure, 1));
  setText("heroPressureTendency", Number.isFinite(pressureTendency)
    ? `${pressureTendencyLabel(pressureTendency).toUpperCase()} · ${formatSigned(pressureTendency, 1)} hPa / 3 h`
    : "TENDENCY · WAITING FOR HISTORY");
  setStatus("heroStormWatch", boolFor("stormWatch") === null ? "—" : boolFor("stormWatch") ? "ACTIVE" : "CLEAR",
    boolFor("stormWatch") === null ? "" : boolFor("stormWatch") ? "bad" : "good");
  setText("heroRainRate", formatNumber(rainRate, 2));
  setText("heroRainTotal", formatNumber(rainTotal1h, 3));
  setText("heroRainEvent", formatNumber(rainEvent, 3));
  setStatus("heroRainState", boolFor("rainActive") === null ? "—" : boolFor("rainActive") ? "ACTIVE" : "DRY",
    boolFor("rainActive") === null ? "" : boolFor("rainActive") ? "warn" : "good");

  setText("temperatureValue", formatNumber(temperature, 1));
  setText("temperatureUnit", unitFor("temperature", "°C"));
  const feelsLikeDetail = Number.isFinite(windChill)
    ? `Wind chill ${formatNumber(windChill, 1)} °C`
    : Number.isFinite(heatIndex) ? `Heat index ${formatNumber(heatIndex, 1)} °C` : "Matches air temperature";
  setText("temperatureFoot", `Feels like ${formatNumber(feelsLike, 1)} °C · ${feelsLikeDetail}`);
  setText("feelsLikeValue", formatNumber(feelsLike, 1));
  setText("feelsLikeFoot", feelsLikeDetail);
  setText("humidityValue", formatNumber(humidity, 0));
  setText("humidityUnit", unitFor("humidity", "%"));
  setText("dewPointValue", formatNumber(dewPoint, 1));
  setText("dewPointUnit", unitFor("dewPoint", "°C"));
  setText("absoluteHumidityValue", formatNumber(absoluteHumidity, 2));
  setText("absoluteHumidityUnit", unitFor("absoluteHumidity", "g/m³"));
  setText("dewPointSpreadValue", formatNumber(dewPointSpread, 1));
  setText("dewPointSpreadUnit", unitFor("dewPointSpread", "°C"));
  setText("dewPointSpreadFoot", dewPointSpreadLabel(dewPointSpread));
  setText("windSpeedValue", formatNumber(windSpeed, 1));
  setText("windSpeedUnit", unitFor("windSpeed", "m/s"));
  setText("windSpeedFoot", Number.isFinite(windForce) ? `Beaufort ${formatNumber(windForce, 0)}` : "Average wind");
  setText("windGustValue", formatNumber(windGust, 1));
  setText("windGustUnit", unitFor("windGust", "m/s"));
  setText("windForceValue", formatNumber(windForce, 0));
  setText("rainValue", formatNumber(rain, 3));
  setText("rainUnit", unitFor("rain", "mm"));
  setText("uvValue", formatNumber(uv, 1));
  setText("illuminanceValue", formatInteger(illuminance));
  setText("illuminanceUnit", unitFor("illuminance", "lx"));
  setText("illuminanceFoot", lightLevel(illuminance));
  setText("signalValue", formatNumber(rssi, 0));
  setText("signalUnit", unitFor("rssi", "dBm"));
  setText("signalQuality", signalQuality(rssi));
  setText("framesValue", formatInteger(frames));
  setStatus("pressureState", pressureStale === null ? "—" : pressureStale ? "Stale" : "Fresh", pressureStale === null ? "" : pressureStale ? "warn" : "good");
  const linkText = linkOffline === true ? "Offline 15m" : linkStale === true ? "Stale 45s" : linkStale === null ? "—" : "Receiving";
  const linkTone = linkOffline === true ? "bad" : linkStale === true ? "warn" : linkStale === null ? "" : "good";
  setStatus("linkState", linkText, linkTone);
  setText("rainRateValue", formatNumber(rainRate, 2));
  setText("rainRateUnit", unitFor("rainRate5m", "mm/h"));
  setText("rainRateFoot", `${Number.isFinite(rainRate10m) ? `${formatNumber(rainRate10m, 2)} mm/h over 10 min` : "10 min rate needs a full window"} · ${Number.isFinite(rainTotal1h) ? `${formatNumber(rainTotal1h, 3)} mm in the past hour` : "1 h total needs a full window"}`);
  setText("windAverageValue", formatNumber(windAverage, 2));
  setText("windAverageUnit", unitFor("windAverage", "m/s"));
  setText("windAverageFoot", Number.isFinite(windGustMax) ? `10 min maximum gust ${formatNumber(windGustMax, 1)} m/s` : "10 min rolling window");
  setText("gustFactorValue", formatNumber(gustFactor, 2));
  setText("gustFactorFoot", "10 min maximum gust ÷ mean wind");
  setText("frameLossValue", formatNumber(frameLoss, 1));
  setText("frameLossUnit", unitFor("frameLoss", "%"));
  setText("frameLossFoot", Number.isFinite(frameJitter) ? `Interval jitter ${formatNumber(frameJitter, 2)} s` : "Estimated from decoded 7-in-1 frames");
  setText("pressureValue", formatNumber(pressure, 1));
  setText("pressureUnit", unitFor("pressure", "hPa"));
  setText("pressurePanelValue", formatNumber(pressure, 1));
  setText("pressureRelativeValue", formatNumber(pressureRelative, 1));
  setText("pressureOffsetValue", `${formatSigned(pressureOffset, 1)} hPa`);
  const pressureOffsetInput = byId("pressureOffsetInput");
  if (pressureOffsetInput && document.activeElement !== pressureOffsetInput && Number.isFinite(pressureOffset)) {
    pressureOffsetInput.value = pressureOffset.toFixed(1);
  }
  const tendencyLabel = pressureTendencyLabel(pressureTendency);
  setText("pressureTrendFoot", Number.isFinite(pressureTendency) ? `${tendencyLabel} · 3 h tendency ${formatSigned(pressureTendency, 1)} hPa` : "3 h tendency needs fresh pressure history");
  setText("pressurePanelTendency", Number.isFinite(pressureTendency)
    ? `${tendencyLabel} · ${formatSigned(pressureTendency, 1)} hPa over 3 h · ${formatSigned(pressureRate, 2)} hPa/h`
    : "Waiting for at least two hours of fresh MQTT pressure samples");
  const pressureBar = byId("pressureTrendBar");
  if (pressureBar) {
    if (!Number.isFinite(pressureTendency)) {
      pressureBar.style.width = "0%";
      pressureBar.style.left = "50%";
      pressureBar.style.background = "";
    } else {
      const pct = Math.max(0, Math.min(50, Math.abs(pressureTendency) / 6 * 50));
      pressureBar.style.width = `${pct}%`;
      pressureBar.style.left = pressureTendency >= 0 ? "50%" : `${50 - pct}%`;
      pressureBar.style.background = pressureTendency <= -PRESSURE_TENDENCY_STEP_HPA
        ? "var(--orange)"
        : pressureTendency >= PRESSURE_TENDENCY_STEP_HPA
          ? "var(--cyan)"
          : "var(--muted)";
    }
  }

  const signalPercent = Number.isFinite(rssi) ? Math.max(0, Math.min(100, (rssi + 100) / 60 * 100)) : 0;
  const signalBar = byId("signalBar");
  if (signalBar) signalBar.style.width = `${signalPercent}%`;

  renderCompass(windDirection, numberFor("windDirectionAverage"), numberFor("windGustFactor"));
  renderUv(uv);
  renderRain(rain, numberFor("rainRate5m"), numberFor("rainEventTotal"));
  renderRecords();
  setInstrumentTargets(windDirection, windSpeed, windGust, uv, rssi, windForce);
  applyInstrumentStates();
  renderDiagnostics();
  renderAlerts({ temperature, windGust, uv, online, batteryLow, linkStale, linkOffline, pressureStale,
    plausibilityWarning: boolFor("plausibilityWarning"), plausibilityIssues: textFor("plausibilityIssues"),
    pressureFallingFast: boolFor("pressureFallingFast"), stormWatch: boolFor("stormWatch"),
    rainActive: boolFor("rainActive"), windLull: boolFor("windLull") });

  setText("climateNow", `${formatNumber(temperature, 1)} / ${formatNumber(feelsLike, 1)} / ${formatNumber(dewPoint, 1)} °C`);
  setText("windNow", `${formatNumber(windSpeed, 1)} / ${formatNumber(windGust, 1)} m/s`);
  setText("humidityNow", `${formatNumber(humidity, 0)} %`);
  setText("pressureNow", `${formatNumber(pressureRelative, 1)} hPa REL · ${tendencyLabel} ${formatSigned(pressureTendency, 1)} / 3 h`);
  setText("rainHistoryNow", `${formatNumber(rainRate, 2)} mm/h · event ${formatNumber(rainEvent, 3)} mm`);
  setText("moistureNow", `${formatNumber(absoluteHumidity, 2)} g/m³ · spread ${formatNumber(dewPointSpread, 1)} °C`);
  setText("rfNow", `${formatNumber(rssi, 0)} dBm · ${formatNumber(frameLoss, 1)}% loss`);
  setText("deviceHistoryStatus", deviceHistoryError
    ? `XIAO history unavailable: ${deviceHistoryError}`
    : `${deviceHistory.length} five-minute aggregates stored on the XIAO`);
  setText("historyNote", history.length > 0
    ? `${history.length} samples in this browser · ${deviceHistory.length} XIAO aggregates · openHAB for long-term history`
    : `Charts begin with real samples · ${deviceHistory.length} XIAO aggregates · openHAB for long-term history`);

}

let chartsDirty = true;
function markChartsDirty() { chartsDirty = true; }
function renderCharts() {
  drawChart(byId("climateChart"), [
    { key: "temperature", color: palette.cyan },
    { key: "feelsLike", color: palette.emerald },
    { key: "dewPoint", color: palette.violet, dash: [4, 3] }
  ], { unit: "°C", empty: "Waiting for temperature samples", minSpan: 2, gapMs: 90000 });
  drawChart(byId("windChart"), [
    { key: "windSpeed", color: palette.cyan },
    { key: "windGust", color: palette.amber }
  ], { unit: "m/s", empty: "Waiting for wind samples", minFloor: 0, minSpan: 2, gapMs: 90000 });
  drawChart(byId("humidityChart"), [
    { key: "humidity", color: palette.emerald }
  ], { unit: "%", empty: "Waiting for humidity samples", minFloor: 0, maxCeiling: 100, minSpan: 10, gapMs: 90000 });
  drawChart(byId("moistureChart"), [
    { key: "absoluteHumidity", color: palette.cyan },
    { key: "dewPointSpread", color: palette.violet, axis: "right", dash: [4, 3] }
  ], { unit: "g/m³", rightUnit: "°C", empty: "Waiting for moisture samples", minFloor: 0, minSpan: 1, rightMinFloor: 0, rightMinSpan: 2, gapMs: 90000 });
  drawChart(byId("pressureChart"), [
    { key: "pressure", color: palette.cyan },
    { key: "pressure_relative", color: palette.violet, dash: [4, 3] }
  ], { unit: "hPa", empty: "Waiting for XIAO pressure aggregates", minSpan: 4, gapMs: 600000 }, deviceHistory);
  drawChart(byId("rainHistoryChart"), [
    { key: "rain", color: palette.cyan }
  ], { unit: "mm / 5 min", empty: "Waiting for XIAO rain aggregates", type: "bar", minFloor: 0, minSpan: 1, gapMs: 600000 }, deviceHistory);
  drawChart(byId("rfChart"), [
    { key: "rssi", color: palette.emerald },
    { key: "frameLoss", color: palette.orange, axis: "right" }
  ], { unit: "dBm", rightUnit: "%", empty: "Waiting for RF samples", minSpan: 10, rightMinFloor: 0, rightMaxCeiling: 100, rightMinSpan: 5, gapMs: 90000 });
  chartsDirty = false;
}

function renderCompass(direction, averageDirection, gustFactor) {
  const valid = Number.isFinite(direction);
  const normalized = valid ? ((direction % 360) + 360) % 360 : 0;
  setText("compassDirection", valid ? windCardinal(normalized) : "—");
  setText("compassDegrees", valid ? `${formatNumber(normalized, 0)}° · reported direction` : "Waiting for direction");
  setText("heroWindDirection", valid ? windCardinal(normalized) : "—");
  setText("heroWindDegrees", valid ? `${formatNumber(normalized, 0)}°` : "—");
  setText("compassAverage", Number.isFinite(averageDirection)
    ? `10 min circular mean ${formatNumber(averageDirection, 0)}° · gust factor ${formatNumber(gustFactor, 2)}`
    : "10 min circular mean and gust factor need more samples");
}

function renderUv(uv) {
  const valid = Number.isFinite(uv);
  setText("uvPanelValue", formatNumber(uv, 1));
  setText("uvCategory", valid ? `${uvCategory(uv)} exposure` : "Waiting for UV data");
}

function prefersReducedMotion() {
  return reducedMotionQuery ? reducedMotionQuery.matches : false;
}

function requestInstrumentFrame(callback) {
  if (typeof window.requestAnimationFrame === "function") return window.requestAnimationFrame(callback);
  return setTimeout(() => callback(Date.now()), 16);
}

function setInstrumentTargets(direction, speed, gust, uv, rssi, windForce) {
  const motion = instrumentMotion;
  const windValid = Number.isFinite(direction) || Number.isFinite(speed) || Number.isFinite(gust);
  const normalized = Number.isFinite(direction) ? ((direction % 360) + 360) % 360 : 0;
  if (!motion.initialized) {
    motion.direction = normalized;
    motion.targetDirection = normalized;
    motion.speed = Number.isFinite(speed) ? speed : 0;
    motion.gust = Number.isFinite(gust) ? gust : 0;
    motion.uv = Number.isFinite(uv) ? uv : 0;
    motion.rssi = Number.isFinite(rssi) ? rssi : -100;
    motion.initialized = true;
  } else if (Number.isFinite(direction)) {
    const currentTarget = ((motion.targetDirection % 360) + 360) % 360;
    motion.targetDirection += ((normalized - currentTarget + 540) % 360) - 180;
  }
  motion.targetSpeed = Number.isFinite(speed) ? speed : 0;
  motion.targetGust = Number.isFinite(gust) ? gust : 0;
  motion.targetUv = Number.isFinite(uv) ? uv : 0;
  motion.targetRssi = Number.isFinite(rssi) ? rssi : -100;
  motion.windValid = windValid;
  motion.uvValid = Number.isFinite(uv);
  motion.rssiValid = Number.isFinite(rssi);
  motion.settled = false;
  setText("heroWindForce", formatNumber(windForce, 0));
  scheduleInstrumentAnimation();
}

function settleInstrumentMotion() {
  const motion = instrumentMotion;
  motion.direction = motion.targetDirection;
  motion.speed = motion.targetSpeed;
  motion.gust = motion.targetGust;
  motion.uv = motion.targetUv;
  motion.rssi = motion.targetRssi;
  motion.settled = true;
  drawInstrumentMotion();
}

function scheduleInstrumentAnimation() {
  if (!byId("heroWindCompass") || document.visibilityState === "hidden") return;
  if (prefersReducedMotion()) {
    if (instrumentAnimation !== null) {
      if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(instrumentAnimation);
      else clearTimeout(instrumentAnimation);
      instrumentAnimation = null;
    }
    settleInstrumentMotion();
    return;
  }
  if (instrumentAnimation === null) instrumentAnimation = requestInstrumentFrame(animateInstruments);
}

function animateInstruments(timestamp) {
  instrumentAnimation = null;
  if (document.visibilityState === "hidden") return;
  const motion = instrumentMotion;
  const elapsed = lastInstrumentAnimationTime === null ? 16 : Math.min(64, Math.max(1, timestamp - lastInstrumentAnimationTime));
  lastInstrumentAnimationTime = timestamp;
  const damping = prefersReducedMotion() ? 1 : 1 - Math.exp(-elapsed / 130);
  motion.direction += (motion.targetDirection - motion.direction) * damping;
  motion.speed += (motion.targetSpeed - motion.speed) * damping;
  motion.gust += (motion.targetGust - motion.gust) * damping;
  motion.uv += (motion.targetUv - motion.uv) * damping;
  motion.rssi += (motion.targetRssi - motion.rssi) * damping;
  const settled = Math.abs(motion.targetDirection - motion.direction) < 0.02
    && Math.abs(motion.targetSpeed - motion.speed) < 0.005
    && Math.abs(motion.targetGust - motion.gust) < 0.005
    && Math.abs(motion.targetUv - motion.uv) < 0.005
    && Math.abs(motion.targetRssi - motion.rssi) < 0.01;
  const pulseActive = Number.isFinite(lastFrameAt) && Date.now() - lastFrameAt < 700 && !prefersReducedMotion();
  if (settled) {
    const redraw = !motion.settled;
    motion.direction = motion.targetDirection;
    motion.speed = motion.targetSpeed;
    motion.gust = motion.targetGust;
    motion.uv = motion.targetUv;
    motion.rssi = motion.targetRssi;
    motion.settled = true;
    if (redraw) drawInstrumentMotion();
  } else {
    motion.settled = false;
    drawInstrumentMotion();
  }
  updateHeartbeatPulse();
  if (!settled || pulseActive) instrumentAnimation = requestInstrumentFrame(animateInstruments);
  else {
    lastInstrumentAnimationTime = null;
    updateHeartbeatPulse();
  }
}

function drawInstrumentMotion() {
  const motion = instrumentMotion;
  const normalized = ((motion.direction % 360) + 360) % 360;
  const arrow = byId("compassArrow");
  if (arrow) arrow.style.transform = `rotate(${motion.direction}deg)`;
  setText("heroWindSpeed", formatNumber(motion.speed, 1));
  setText("heroWindGust", formatNumber(motion.gust, 1));
  drawHeroCompass(byId("heroWindCompass"), normalized, motion.speed, motion.gust, motion.windValid);
  drawLinearGauge(byId("uvGaugeChart"), motion.uv, UV_GAUGE, motion.uvValid);
  drawLinearGauge(byId("rssiGaugeChart"), motion.rssi, RSSI_GAUGE, motion.rssiValid);
  drawWindRose(byId("windRoseChart"), deviceWindDirection, normalized);
}

function updateHeartbeat() {
  const dot = byId("heartbeatDot");
  if (!dot) return;
  const offline = boolFor("linkOffline") === true || boolFor("online") === false;
  const linkStale = boolFor("linkStale") === true;
  if (!Number.isFinite(lastFrameAt)) {
    setText("heartbeatAge", "—");
    setText("heartbeatState", offline ? "OFFLINE" : linkStale ? "STALE" : "WAITING");
    dot.className = `heartbeat-dot ${offline ? "offline" : linkStale ? "stale" : ""}`;
    return;
  }
  const age = Math.max(0, Date.now() - lastFrameAt);
  const stale = linkStale || age > 45000;
  setText("heartbeatAge", age < 60000
    ? `${(age / 1000).toFixed(1)} s`
    : `${Math.floor(age / 60000)}m ${Math.floor((age % 60000) / 1000)}s`);
  setText("heartbeatState", offline ? "OFFLINE" : stale ? "STALE" : "RECEIVING");
  dot.className = `heartbeat-dot ${offline ? "offline" : stale ? "stale" : "live"}`;
  updateHeartbeatPulse();
}

function startHeartbeatClock() {
  if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    if (document.visibilityState !== "hidden") updateHeartbeat();
  }, prefersReducedMotion() ? 1000 : 250);
  updateHeartbeat();
}

function updateHeartbeatPulse() {
  const dot = byId("heartbeatDot");
  if (!dot) return;
  if (!Number.isFinite(lastFrameAt) || prefersReducedMotion()) {
    dot.style.opacity = "";
    dot.style.transform = "";
    return;
  }
  const age = Math.max(0, Date.now() - lastFrameAt);
  if (age >= 700) {
    dot.style.opacity = "";
    dot.style.transform = "";
    return;
  }
  const strength = 1 - age / 700;
  dot.style.opacity = String(0.45 + strength * 0.55);
  dot.style.transform = `scale(${1 + strength * 0.65})`;
}

function applyInstrumentStates() {
  const root = document.querySelector(".app-shell");
  if (!root) return;
  root.classList.toggle("link-stale", boolFor("linkStale") === true);
  root.classList.toggle("link-offline", boolFor("linkOffline") === true);
  root.classList.toggle("station-offline", boolFor("online") === false);
  root.classList.toggle("plausibility-warning", boolFor("plausibilityWarning") === true);
  root.classList.toggle("pressure-stale", boolFor("pressureStale") === true);
  root.classList.toggle("pressure-alert", boolFor("pressureFallingFast") === true);
  root.classList.toggle("storm-watch", boolFor("stormWatch") === true);
  updateHeartbeat();
}

function buildCompassTicks() {
  const group = byId("compassFineTicks");
  if (!group) return;
  const namespace = "http://www.w3.org/2000/svg";
  for (let degrees = 0; degrees < 360; degrees += 5) {
    const major = degrees % 30 === 0;
    const angle = (degrees - 90) * Math.PI / 180;
    const inner = major ? 72 : 77;
    const line = document.createElementNS(namespace, "line");
    line.setAttribute("x1", String(100 + Math.cos(angle) * inner));
    line.setAttribute("y1", String(100 + Math.sin(angle) * inner));
    line.setAttribute("x2", String(100 + Math.cos(angle) * 82));
    line.setAttribute("y2", String(100 + Math.sin(angle) * 82));
    line.setAttribute("class", major ? "major" : "minor");
    group.appendChild(line);
  }
}

function renderRain(rain, rate, eventTotal) {
  setText("rainPanelValue", formatNumber(rain, 3));
  setText("rainAnalytics", `${formatNumber(rate, 2)} mm/h over 5 min · ${formatNumber(numberFor("rainRate10m"), 2)} mm/h over 10 min · event ${formatNumber(eventTotal, 3)} mm · ${boolFor("rainActive") ? "rain active" : "no active event"}`);
  setText("rainTotal1hValue", formatNumber(numberFor("rainTotal1h"), 3));
  setText("rainTotalResetValue", formatNumber(numberFor("rainTotalSinceReset"), 3));
  setText("rainRate1hValue", formatNumber(numberFor("rainRate1h"), 2));
  setText("rainPanelUnit", unitFor("rain", "mm"));
  const delta = rainDelta();
  if (delta.reset) {
    setText("rainDelta", "Rain counter reset detected · openHAB handles calendar totals");
  } else if (Number.isFinite(delta.value)) {
    setText("rainDelta", `Browser session change: ${formatSigned(delta.value, 3)} mm`);
  } else {
    setText("rainDelta", "Session delta appears after two rain samples");
  }
}

function renderRecords() {
  const container = byId("recordsList");
  if (!container) return;
  const definitions = [
    ["temperature_min", "Temperature min", "°C", 1],
    ["temperature_max", "Temperature max", "°C", 1],
    ["humidity_min", "Humidity min", "%", 0],
    ["humidity_max", "Humidity max", "%", 0],
    ["wind_gust_max", "Maximum gust", "m/s", 1],
    ["pressure_min", "Pressure min", "hPa", 1],
    ["pressure_max", "Pressure max", "hPa", 1],
    ["uv_max", "Maximum UV", "UVI", 1]
  ];
  container.replaceChildren();
  let visible = 0;
  for (const [key, label, unit, decimals] of definitions) {
    const record = deviceRecords[key];
    if (!record || !Number.isFinite(record.value)) continue;
    visible++;
    const row = document.createElement("div");
    row.className = "record-row";
    const name = document.createElement("span");
    name.textContent = label;
    const value = document.createElement("strong");
    value.textContent = `${formatNumber(record.value, decimals)} ${unit}`;
    const time = document.createElement("small");
    time.textContent = formatRecordTime(record.time);
    row.append(name, value, time);
    container.appendChild(row);
  }
  if (visible === 0) {
    const empty = document.createElement("p");
    empty.className = "records-empty";
    empty.textContent = "Records appear after valid weather samples. Reset clears extrema and the since-reset rain total.";
    container.appendChild(empty);
  }
}

function renderDiagnostics() {
  const rate = frameRate();
  setText("diagnosticFrames", formatInteger(numberFor("frames")));
  setText("diagnosticRate", Number.isFinite(rate) ? `${formatNumber(rate, 1)} frames/min` : "—");
  setText("diagnosticRssi", Number.isFinite(numberFor("rssi")) ? `${formatNumber(numberFor("rssi"), 0)} dBm` : "—");
  setText("diagnosticUptime", formatUptime(receiverUptime));
  setText("diagnosticTransmitter", textFor("transmitter"));
  setText("diagnosticTransmitterStatus", textFor("transmitterStatus"));
  setText("diagnosticLastSeen", textFor("lastSeen"));
  setText("diagnosticUnknown", textFor("unknownDevices"));
  setText("diagnosticDecoded", formatInteger(numberFor("decodedFrames")));
  setText("diagnosticLoss", Number.isFinite(numberFor("frameLoss")) ? `${formatNumber(numberFor("frameLoss"), 1)} %` : "—");
  setText("diagnosticJitter", Number.isFinite(numberFor("frameJitter")) ? `${formatNumber(numberFor("frameJitter"), 2)} s` : "—");
  setText("diagnosticFrameInterval", Number.isFinite(numberFor("frameInterval")) ? `${formatNumber(numberFor("frameInterval"), 1)} s` : "—");
  const rssiAvg = numberFor("rssiAverage");
  const rssiMin = numberFor("rssiMinimum");
  setText("diagnosticRssiAvgMin", Number.isFinite(rssiAvg) || Number.isFinite(rssiMin)
    ? `${Number.isFinite(rssiAvg) ? formatNumber(rssiAvg, 1) : "—"} / ${Number.isFinite(rssiMin) ? formatNumber(rssiMin, 1) : "—"} dBm`
    : "—");
  const startup = boolFor("startup");
  setText("diagnosticStartup", startup === null ? "—" : startup ? "ON (recent boot)" : "OFF");
  setText("diagnosticPressure", Number.isFinite(numberFor("pressureTendency")) ? `${pressureTendencyLabel(numberFor("pressureTendency"))} · ${formatSigned(numberFor("pressureTendency"), 1)} hPa / 3 h` : "—");
  setText("diagnosticPressureRelative", `${formatNumber(numberFor("pressureRelative"), 1)} hPa · offset ${formatSigned(numberFor("pressureOffset"), 1)} hPa`);
  setText("diagnosticLinkOffline", boolFor("linkOffline") === null ? "—" : boolFor("linkOffline") ? "Offline ≥15 min" : "Below 15 min");
  setText("diagnosticPlausibility", textFor("plausibilityIssues"));
  setText("diagnosticHistory", `${formatInteger(numberFor("historyRaw"))} raw · ${formatInteger(numberFor("historyAggregate"))} aggregates`);
  setText("rawFrame", textFor("rawFrame"));
}

function renderAlerts(values) {
  const container = byId("alertsList");
  if (!container) return;
  const alerts = [];
  if (values.online === false) alerts.push(["danger", "Outdoor sensor is reported offline. Check RF reception and power."]);
  if (values.batteryLow === true) alerts.push(["warning", "Outdoor sensor battery is low."]);
  if (values.linkOffline === true) alerts.push(["danger", "Decoded 7-in-1 frames have been offline for at least 15 minutes. Check RF reception and transmitter filtering."]);
  else if (values.linkStale === true) alerts.push(["warning", "Decoded 7-in-1 frames are stale for more than 45 seconds; openHAB notifications wait for 15 minutes."]);
  if (values.plausibilityWarning === true) alerts.push(["warning", `Measurement plausibility: ${values.plausibilityIssues}. Values are flagged, not discarded; confirm the ranges for your station model.`]);
  if (values.pressureStale === true) alerts.push(["warning", "Pressure input is missing or stale. Tendency and storm watch are disabled."]);
  if (values.pressureFallingFast === true) alerts.push(["warning", "Pressure is falling at least 3 hPa over the estimated 3 h tendency."]);
  if (values.stormWatch === true) alerts.push(["danger", "Experimental storm watch: falling pressure plus gust or rain confirmation. Not an official warning."]);
  if (values.rainActive === true) alerts.push(["info", "Rain event is active on the receiver."]);
  if (values.windLull === true) alerts.push(["info", "Wind lull detected against the recent five-minute mean."]);
  if (Number.isFinite(values.temperature) && values.temperature <= 2) alerts.push(["info", "Frost possible · temperature is at or below 2 °C."]);
  if (Number.isFinite(values.windGust) && values.windGust >= 10.8) alerts.push(["warning", "Strong gusts · Beaufort 6 or higher."]);
  if (Number.isFinite(values.uv) && values.uv >= 6) alerts.push(["warning", `UV exposure is ${uvCategory(values.uv).toLowerCase()}.`]);
  if (alerts.length === 0) {
    alerts.push([lastDataAt ? "good" : "info", lastDataAt ? "No active weather indicators." : "Waiting for the first receiver frame."]);
  }
  container.replaceChildren();
  for (const [tone, message] of alerts) {
    const element = document.createElement("div");
    element.className = `alert ${tone}`;
    element.textContent = message;
    container.appendChild(element);
  }
}

function fillRectangle(context, x, y, width, height) {
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(x + width, y);
  context.lineTo(x + width, y + height);
  context.lineTo(x, y + height);
  context.lineTo(x, y);
  context.fill();
}

function strokeLine(context, x1, y1, x2, y2) {
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
}

function drawHeroCompass(canvas, direction, speed, gust, valid) {
  if (!canvas) return;
  const prepared = prepareCanvas(canvas);
  if (!prepared) return;
  const { context, width, height } = prepared;
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.max(24, Math.min(width * 0.34, height * 0.34));
  context.lineWidth = 1;
  context.strokeStyle = palette.line;
  for (let index = 0; index < COMPASS_RINGS.length; index++) {
    context.beginPath();
    context.arc(centerX, centerY, radius * COMPASS_RINGS[index], 0, Math.PI * 2);
    context.stroke();
  }
  for (let degrees = 0; degrees < 360; degrees += 5) {
    const major = degrees % 30 === 0;
    const angle = (degrees - 90) * Math.PI / 180;
    const inner = radius - (major ? 10 : 5);
    context.strokeStyle = major ? palette.muted : palette.lineStrong;
    context.lineWidth = major ? 1.4 : 1;
    strokeLine(context,
      centerX + Math.cos(angle) * inner, centerY + Math.sin(angle) * inner,
      centerX + Math.cos(angle) * radius, centerY + Math.sin(angle) * radius);
  }
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "10px SFMono-Regular, Consolas, monospace";
  context.fillStyle = palette.muted;
  for (let index = 0; index < CARDINAL_LABELS.length; index++) {
    const angle = (CARDINAL_LABELS[index][1] - 90) * Math.PI / 180;
    context.fillText(CARDINAL_LABELS[index][0], centerX + Math.cos(angle) * (radius + 14), centerY + Math.sin(angle) * (radius + 14));
  }
  if (valid) {
    const speedRatio = Math.max(0, Math.min(1, speed / 20));
    const gustRatio = Math.max(0, Math.min(1, gust / 20));
    context.lineWidth = 3;
    context.strokeStyle = palette.cyan;
    context.beginPath();
    context.arc(centerX, centerY, radius * 0.72, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.5 * speedRatio);
    context.stroke();
    context.strokeStyle = palette.amber;
    context.beginPath();
    context.arc(centerX, centerY, radius * 0.86, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.5 * gustRatio);
    context.stroke();
    const angle = (direction - 90) * Math.PI / 180;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    context.strokeStyle = palette.ice;
    context.lineWidth = 2;
    strokeLine(context, centerX - cosine * 12, centerY - sine * 12, centerX + cosine * radius * 0.62, centerY + sine * radius * 0.62);
    const tipX = centerX + cosine * radius * 0.62;
    const tipY = centerY + sine * radius * 0.62;
    const leftAngle = angle + Math.PI * 0.82;
    const rightAngle = angle - Math.PI * 0.82;
    context.fillStyle = palette.ice;
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(tipX + Math.cos(leftAngle) * 10, tipY + Math.sin(leftAngle) * 10);
    context.lineTo(tipX + Math.cos(rightAngle) * 10, tipY + Math.sin(rightAngle) * 10);
    context.lineTo(tipX, tipY);
    context.fill();
    context.beginPath();
    context.arc(centerX, centerY, 4, 0, Math.PI * 2);
    context.fill();
  } else {
    context.fillStyle = palette.faint;
    context.fillText("WAITING FOR WIND", centerX, height - 8);
  }
}

function drawLinearGauge(canvas, value, config, valid) {
  if (!canvas) return;
  const gaugeColor = palette[config.colorKey] || config.color || palette.amber;
  const prepared = prepareCanvas(canvas);
  if (!prepared) return;
  const { context, width, height } = prepared;
  const left = 12;
  const right = width - 12;
  const baseline = height - 22;
  const divisions = config === UV_GAUGE ? 12 : 6;
  context.font = "10px SFMono-Regular, Consolas, monospace";
  context.textBaseline = "middle";
  context.textAlign = "left";
  context.fillStyle = palette.muted;
  context.fillText(config.label, left, 9);
  context.textAlign = "right";
  context.fillStyle = valid ? gaugeColor : palette.faint;
  context.fillText(valid ? `${value.toFixed(1)} ${config.unit}` : `— ${config.unit}`, right, 9);
  context.strokeStyle = palette.lineStrong;
  context.lineWidth = 1;
  strokeLine(context, left, baseline, right, baseline);
  for (let index = 0; index <= divisions; index++) {
    const ratio = index / divisions;
    const x = left + ratio * (right - left);
    const major = index % (config === UV_GAUGE ? 3 : 1) === 0;
    context.strokeStyle = config === UV_GAUGE
      ? ratio >= 0.75 ? palette.crimson : ratio >= 0.5 ? palette.orange : palette.amber
      : ratio >= 0.58 ? palette.emerald : ratio >= 0.35 ? palette.amber : palette.crimson;
    context.globalAlpha = major ? 0.9 : 0.35;
    strokeLine(context, x, baseline - (major ? 9 : 5), x, baseline);
    if (major) {
      context.globalAlpha = 1;
      context.fillStyle = palette.faint;
      context.textAlign = "center";
      context.textBaseline = "top";
      const label = config.minimum + ratio * (config.maximum - config.minimum);
      context.fillText(String(Math.round(label)), x, baseline + 5);
      context.textBaseline = "middle";
    }
  }
  context.globalAlpha = 1;
  if (valid) {
    const ratio = Math.max(0, Math.min(1, (value - config.minimum) / (config.maximum - config.minimum)));
    const x = left + ratio * (right - left);
    context.strokeStyle = gaugeColor;
    context.lineWidth = 2;
    strokeLine(context, x, 20, x, baseline - 10);
    context.fillStyle = gaugeColor;
    context.beginPath();
    context.moveTo(x, baseline - 8);
    context.lineTo(x - 4, baseline - 14);
    context.lineTo(x + 4, baseline - 14);
    context.lineTo(x, baseline - 8);
    context.fill();
  }
}

function drawWindRose(canvas, histogram, currentDirection) {
  if (!canvas) return;
  const bins = histogram && Array.isArray(histogram.bins) && histogram.bins.length === 16
    ? histogram.bins
    : EMPTY_WIND_BINS;
  const samples = Number(histogram && histogram.samples) || 0;
  if (samples === 0) {
    drawEmpty(canvas, "Waiting for five-minute wind-direction samples");
    return;
  }
  const prepared = prepareCanvas(canvas);
  if (!prepared) return;
  const { context, width, height } = prepared;
  const centerX = width / 2;
  const centerY = height / 2 - 7;
  const radius = Math.max(30, Math.min(76, width * 0.25, height * 0.32));
  const maximum = Math.max(...bins, 1);
  const currentBin = Number.isFinite(currentDirection)
    ? Math.floor((((currentDirection % 360) + 360) % 360 + 11.25) / 22.5) % 16
    : -1;
  context.strokeStyle = palette.line;
  context.lineWidth = 1;
  for (let index = 0; index < COMPASS_RINGS.length; index++) {
    context.beginPath();
    context.arc(centerX, centerY, radius * COMPASS_RINGS[index], 0, Math.PI * 2);
    context.stroke();
  }
  for (let degrees = 0; degrees < 360; degrees += 5) {
    const major = degrees % 30 === 0;
    const angle = (degrees - 90) * Math.PI / 180;
    const inner = radius + 3;
    const outer = radius + (major ? 9 : 6);
    context.strokeStyle = major ? palette.faint : palette.lineStrong;
    strokeLine(context,
      centerX + Math.cos(angle) * inner, centerY + Math.sin(angle) * inner,
      centerX + Math.cos(angle) * outer, centerY + Math.sin(angle) * outer);
  }
  for (let index = 0; index < 16; index++) {
    const angle = (index * 22.5 - 90) * Math.PI / 180;
    const inner = radius * 0.2;
    const outer = inner + (radius - inner) * (Number(bins[index]) || 0) / maximum;
    context.beginPath();
    context.strokeStyle = index === currentBin ? palette.cyan : palette.ice;
    context.globalAlpha = index === currentBin ? 1 : 0.42;
    context.lineWidth = index === currentBin ? 8 : 6;
    context.lineCap = "butt";
    context.moveTo(centerX + Math.cos(angle) * inner, centerY + Math.sin(angle) * inner);
    context.lineTo(centerX + Math.cos(angle) * outer, centerY + Math.sin(angle) * outer);
    context.stroke();
  }
  context.globalAlpha = 1;
  if (Number.isFinite(currentDirection)) {
    const angle = (currentDirection - 90) * Math.PI / 180;
    context.strokeStyle = palette.cyan;
    context.lineWidth = 1.5;
    strokeLine(context, centerX, centerY, centerX + Math.cos(angle) * radius * 0.92, centerY + Math.sin(angle) * radius * 0.92);
  }
  context.fillStyle = palette.muted;
  context.font = "10px SFMono-Regular, Consolas, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (let index = 0; index < CARDINAL_LABELS.length; index++) {
    const angle = (CARDINAL_LABELS[index][1] - 90) * Math.PI / 180;
    context.fillText(CARDINAL_LABELS[index][0], centerX + Math.cos(angle) * (radius + 18), centerY + Math.sin(angle) * (radius + 18));
  }
  context.textAlign = "left";
  context.fillStyle = palette.faint;
  context.fillText(`MAX ${maximum}`, 4, 10);
  context.textAlign = "center";
  context.fillText(`${samples} SAMPLES · ${Number(histogram.coverage_s) || 0}s COVERAGE`, centerX, height - 8);
}

function prepareCanvas(canvas) {
  if (!canvas) return null;
  const width = Math.max(1, Math.round(canvas.clientWidth || 600));
  const height = Number(canvas.dataset.height) || 230;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  if (canvas.style.height !== `${height}px`) canvas.style.height = `${height}px`;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.globalAlpha = 1;
  return { context, width, height };
}

function drawEmpty(canvas, message) {
  const prepared = prepareCanvas(canvas);
  if (!prepared) return;
  const { context, width, height } = prepared;
  context.fillStyle = palette.faint;
  context.font = "11px SFMono-Regular, Consolas, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(message, width / 2, height / 2);
}

function drawChart(canvas, series, options, sourcePoints = history) {
  if (!canvas) return;
  const cutoff = selectedRange === 0 ? 0 : Date.now() - selectedRange;
  const points = sourcePoints.filter(point => point.time >= cutoff && series.some(item => Number.isFinite(point[item.key])));
  if (points.length === 0) {
    drawEmpty(canvas, sourcePoints.length === 0 ? options.empty : "No samples in this range");
    return;
  }
  const prepared = prepareCanvas(canvas);
  if (!prepared) return;
  const { context, width, height } = prepared;
  const left = 48;
  const right = width - (options.rightUnit ? 52 : 16);
  const top = 24;
  const bottom = height - 32;
  let minTime, maxTime;
  if (selectedRange > 0) {
    maxTime = Math.max(Date.now(), ...points.map(point => point.time));
    minTime = maxTime - selectedRange;
  } else {
    minTime = Math.min(...points.map(point => point.time));
    maxTime = Math.max(...points.map(point => point.time));
  }
  if (minTime === maxTime) {
    minTime -= 30000;
    maxTime += 30000;
  }
  let minValue = Infinity;
  let maxValue = -Infinity;
  let rightMinValue = Infinity;
  let rightMaxValue = -Infinity;
  for (const point of points) {
    for (const item of series) {
      const value = point[item.key];
      if (!Number.isFinite(value)) continue;
      if (item.axis === "right") {
        rightMinValue = Math.min(rightMinValue, value);
        rightMaxValue = Math.max(rightMaxValue, value);
      } else {
        minValue = Math.min(minValue, value);
        maxValue = Math.max(maxValue, value);
      }
    }
  }
  const hasLeftValues = Number.isFinite(minValue) && Number.isFinite(maxValue);
  const hasRightValues = Number.isFinite(rightMinValue) && Number.isFinite(rightMaxValue);
  if (!hasLeftValues && !hasRightValues) {
    drawEmpty(canvas, options.empty);
    return;
  }
  if (!hasLeftValues) {
    minValue = rightMinValue;
    maxValue = rightMaxValue;
  }
  if (!hasRightValues) {
    rightMinValue = minValue;
    rightMaxValue = maxValue;
  }
  const sampleMinValue = minValue;
  const sampleMaxValue = maxValue;
  const padRange = (minimum, maximum, limits = {}) => {
    const minSpan = limits.minSpan || 0;
    let span = maximum - minimum;
    if (span < minSpan) {
      const mid = (maximum + minimum) / 2;
      minimum = mid - minSpan / 2;
      maximum = mid + minSpan / 2;
      span = minSpan;
    } else {
      const padding = span * 0.18;
      minimum -= padding;
      maximum += padding;
      span = maximum - minimum;
    }
    if (Number.isFinite(limits.floor) && Number.isFinite(limits.ceiling)) {
      span = Math.min(span, limits.ceiling - limits.floor);
    }
    if (Number.isFinite(limits.floor) && minimum < limits.floor) {
      maximum = Math.max(maximum, limits.floor + span);
      minimum = limits.floor;
    }
    if (Number.isFinite(limits.ceiling) && maximum > limits.ceiling) {
      minimum = Math.min(minimum, limits.ceiling - span);
      maximum = limits.ceiling;
    }
    if (Number.isFinite(limits.floor)) minimum = Math.max(minimum, limits.floor);
    return [minimum, maximum];
  };
  [minValue, maxValue] = padRange(minValue, maxValue, { floor: options.minFloor, ceiling: options.maxCeiling, minSpan: options.minSpan });
  [rightMinValue, rightMaxValue] = padRange(rightMinValue, rightMaxValue, { floor: options.rightMinFloor, ceiling: options.rightMaxCeiling, minSpan: options.rightMinSpan });
  const x = time => left + (time - minTime) / (maxTime - minTime) * (right - left);
  const y = (value, axis = "left") => {
    const minimum = axis === "right" ? rightMinValue : minValue;
    const maximum = axis === "right" ? rightMaxValue : maxValue;
    return bottom - (value - minimum) / (maximum - minimum) * (bottom - top);
  };
  const tickDecimals = span => {
    const step = span / 4;
    return step < 0.2 ? 2 : step < 2 ? 1 : 0;
  };

  const leftSeries = series.filter(item => item.axis !== "right");
  if (leftSeries.length === 1 && sampleMaxValue > sampleMinValue) {
    const bandTop = y(sampleMaxValue);
    const bandBottom = y(sampleMinValue);
    context.fillStyle = leftSeries[0].color;
    context.globalAlpha = 0.07;
    fillRectangle(context, left, bandTop, right - left, bandBottom - bandTop);
    context.globalAlpha = 0.38;
    context.strokeStyle = leftSeries[0].color;
    context.lineWidth = 1;
    strokeLine(context, left, bandTop, right, bandTop);
    strokeLine(context, left, bandBottom, right, bandBottom);
    context.globalAlpha = 1;
    context.fillStyle = palette.muted;
    context.font = "10px SFMono-Regular, Consolas, monospace";
    context.textAlign = "left";
    context.textBaseline = "top";
    const decimals = tickDecimals(sampleMaxValue - sampleMinValue);
    context.fillText(`MAX ${sampleMaxValue.toFixed(decimals)} · MIN ${sampleMinValue.toFixed(decimals)}`, left + 4, top + 3);
  }

  context.font = "10px SFMono-Regular, Consolas, monospace";
  context.textBaseline = "middle";
  const leftDecimals = tickDecimals(maxValue - minValue);
  const rightDecimals = tickDecimals(rightMaxValue - rightMinValue);
  for (let index = 0; index <= 8; index += 1) {
    const ratio = index / 8;
    const lineY = top + ratio * (bottom - top);
    const value = maxValue - ratio * (maxValue - minValue);
    context.beginPath();
    context.strokeStyle = index % 2 === 0 ? palette.line : palette.gridMinor;
    context.lineWidth = 1;
    context.moveTo(left, lineY);
    context.lineTo(right, lineY);
    context.stroke();
    if (index % 2 === 0) {
      context.fillStyle = palette.faint;
      context.textAlign = "right";
      context.fillText(value.toFixed(leftDecimals), left - 8, lineY);
      if (options.rightUnit && hasRightValues) {
        const rightValue = rightMaxValue - ratio * (rightMaxValue - rightMinValue);
        context.textAlign = "left";
        context.fillText(rightValue.toFixed(rightDecimals), right + 8, lineY);
      }
    }
  }
  for (let index = 0; index <= 8; index++) {
    const ratio = index / 8;
    const lineX = left + ratio * (right - left);
    context.strokeStyle = index % 4 === 0 ? palette.line : palette.gridMinor;
    strokeLine(context, lineX, top, lineX, bottom);
  }
  context.fillStyle = palette.muted;
  context.textAlign = "left";
  context.textBaseline = "middle";
  context.fillText(options.unit, 4, 10);
  if (options.rightUnit) {
    context.textAlign = "right";
    context.fillText(options.rightUnit, width - 4, 10);
  }
  context.textBaseline = "top";
  for (let index = 0; index <= 2; index += 1) {
    const ratio = index / 2;
    const time = minTime + ratio * (maxTime - minTime);
    context.fillStyle = palette.faint;
    context.textAlign = index === 0 ? "left" : index === 2 ? "right" : "center";
    context.fillText(formatAxisTime(time), left + ratio * (right - left), bottom + 12);
  }

  const gapMs = options.gapMs || 90000;
  context.save();
  context.beginPath();
  context.rect(left, top, right - left, bottom - top);
  context.clip();
  if (options.type === "bar") {
    const barWidth = Math.max(4, Math.min(18, (300000 / (maxTime - minTime)) * (right - left)));
    context.fillStyle = series[0].color;
    context.globalAlpha = 0.75;
    for (const point of points) {
      const value = point[series[0].key];
      if (!Number.isFinite(value)) continue;
      const pointX = x(point.time);
      const zeroY = y(Math.max(0, minValue), "left");
      const valueY = y(value, series[0].axis);
      fillRectangle(context, pointX - barWidth / 2, Math.min(zeroY, valueY), barWidth, Math.abs(zeroY - valueY));
    }
    context.globalAlpha = 1;
  }
  context.restore();
  for (const item of series) {
    if (options.type === "bar") break;
    context.beginPath();
    let drawing = false;
    let prevTime = null;
    for (const point of points) {
      const value = point[item.key];
      if (!Number.isFinite(value)) {
        drawing = false;
        prevTime = null;
        continue;
      }
      if (prevTime !== null && point.time - prevTime > gapMs) drawing = false;
      const pointX = x(point.time);
      const pointY = y(value, item.axis);
      if (!drawing) {
        context.moveTo(pointX, pointY);
        drawing = true;
      } else {
        context.lineTo(pointX, pointY);
      }
      prevTime = point.time;
    }
    context.strokeStyle = item.color;
    context.lineWidth = 1.7;
    context.lineJoin = "round";
    context.lineCap = "round";
    if (item.dash) context.setLineDash(item.dash);
    context.stroke();
    context.setLineDash([]);
    let last = null;
    for (let index = points.length - 1; index >= 0; index--) {
      if (Number.isFinite(points[index][item.key])) {
        last = points[index];
        break;
      }
    }
    if (last) {
      context.beginPath();
      context.fillStyle = item.color;
      context.arc(x(last.time), y(last[item.key], item.axis), 3, 0, Math.PI * 2);
      context.fill();
    }
  }
}

async function refreshEntity(id) {
  if (MOCKUP) return;
  const path = id.split("/").map(part => encodeURIComponent(part)).join("/");
  const response = await fetch(`/${path}?detail=all`, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  applyPayload(await response.json());
}

async function postEntity(path) {
  const response = await fetch(path, { method: "POST", cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

function bindControls() {
  document.querySelectorAll("[data-range]").forEach(button => {
    button.addEventListener("click", () => {
      selectedRange = Number(button.dataset.range);
      prefs.range = selectedRange;
      markChartsDirty();
      savePrefs();
      document.querySelectorAll("[data-range]").forEach(item => item.classList.toggle("active", item === button));
      queueRender();
    });
  });
  const clear = byId("clearHistory");
  if (clear) {
    clear.addEventListener("click", () => {
      if (MOCKUP) {
        setText("controlStatus", "Mockup only · browser history is unchanged");
        return;
      }
      if (!window.confirm("Clear the weather history stored in this browser?")) return;
      history.length = 0;
      frameEvents.length = 0;
      weatherDirty = false;
      lastSampleFrame = null;
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage may be blocked; the in-memory history is already cleared, so still re-render.
      }
      markChartsDirty();
      queueRender();
    });
  }
  const offsetForm = byId("pressureOffsetForm");
  if (offsetForm) {
    offsetForm.addEventListener("submit", async event => {
      event.preventDefault();
      const input = byId("pressureOffsetInput");
      const button = byId("pressureOffsetApply");
      const raw = input ? String(input.value).trim() : "";
      const value = raw === "" ? NaN : Number(raw);
      if (!Number.isFinite(value) || value < -100 || value > 100) {
        setText("controlStatus", "Pressure offset must be between −100 and +100 hPa");
        return;
      }
      if (button) button.disabled = true;
      try {
        if (MOCKUP) {
          applyPayload({ id: ENTITY.pressureOffset, value, state: `${value.toFixed(1)} hPa`, uom: "hPa" });
          const absolute = numberFor("pressure");
          if (Number.isFinite(absolute)) {
            applyPayload({ id: ENTITY.pressureRelative, value: absolute + value, state: `${(absolute + value).toFixed(1)} hPa`, uom: "hPa" });
          }
          setText("controlStatus", "Mockup only · no device was changed");
        } else {
          await postEntity(`/number/${encodeURIComponent("Pressure Offset")}/set?value=${encodeURIComponent(value.toFixed(1))}`);
          await refreshEntity(ENTITY.pressureOffset);
          await fetchDeviceHistory();
          setText("controlStatus", "Pressure offset saved on the receiver");
        }
        queueRender();
      } catch (error) {
        setText("controlStatus", `Offset update failed: ${String(error && error.message ? error.message : error)}`);
      } finally {
        if (button) button.disabled = false;
      }
    });
  }
  const resetRecords = byId("resetRecords");
  if (resetRecords) {
    resetRecords.addEventListener("click", async () => {
      if (MOCKUP) {
        setText("controlStatus", "Mockup only · records are unchanged");
        return;
      }
      if (!window.confirm("Clear all weather extrema and the since-reset rain total on the receiver?")) return;
      resetRecords.disabled = true;
      try {
        await postEntity(`/button/${encodeURIComponent("Reset Weather Records")}/press`);
        await fetchDeviceHistory();
        setText("controlStatus", "Weather records cleared on the receiver");
      } catch (error) {
        setText("controlStatus", `Record reset failed: ${String(error && error.message ? error.message : error)}`);
      } finally {
        resetRecords.disabled = false;
      }
    });
  }
}

function layoutDefaults() {
  const collapsed = {};
  for (const section of LAYOUT_SECTION_DEFAULTS) collapsed[section.id] = section.id === "current";
  return {
    version: 2,
    profiles: {
      default: {
        order: LAYOUT_SECTION_DEFAULTS.map(section => section.id),
        collapsed
      }
    },
    activeProfile: "default"
  };
}

let currentLayoutState = layoutDefaults();

function sanitizeProfile(parsed) {
  const order = [];
  for (const id of Array.isArray(parsed && parsed.order) ? parsed.order : []) {
    if (LAYOUT_SECTION_DEFAULTS.some(section => section.id === id) && !order.includes(id)) order.push(id);
  }
  for (const section of LAYOUT_SECTION_DEFAULTS) {
    if (!order.includes(section.id)) order.push(section.id);
  }
  const collapsed = {};
  for (const section of LAYOUT_SECTION_DEFAULTS) {
    collapsed[section.id] = Boolean(parsed && parsed.collapsed && parsed.collapsed[section.id]);
  }
  return { order, collapsed };
}

function activeProfile() {
  const profile = currentLayoutState.profiles[currentLayoutState.activeProfile];
  return profile || currentLayoutState.profiles.default;
}

function refreshProfileSelect() {
  const select = byId("layoutProfile");
  if (!select) return;
  select.replaceChildren();
  for (const name of Object.keys(currentLayoutState.profiles)) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    option.selected = name === currentLayoutState.activeProfile;
    select.appendChild(option);
  }
}

function layoutSavedMessage() {
  if (!layoutStorageAvailable) return "Browser storage unavailable · session only";
  return MOCKUP
    ? "Mockup layout saved in this browser"
    : "Layout saved on the receiver (flash) and in this browser · survives firmware updates";
}

function readLayoutState() {
  const fallback = layoutDefaults();
  let raw;
  try {
    raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
  } catch {
    layoutStorageAvailable = false;
    return { value: fallback, restored: false };
  }
  if (!raw) return { value: fallback, restored: false };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { value: fallback, restored: false };
  }
  if (!parsed || (parsed.version !== 1 && parsed.version !== 2)) {
    return { value: fallback, restored: false };
  }
  // v1 payloads (flat order/collapsed) migrate into a "default" profile.
  if (parsed.version === 1) {
    return {
      value: { version: 2, profiles: { default: sanitizeProfile(parsed) }, activeProfile: "default" },
      restored: true
    };
  }
  const rawProfiles = parsed.profiles && typeof parsed.profiles === "object" ? parsed.profiles : {};
  const profiles = {};
  for (const [name, profile] of Object.entries(rawProfiles)) {
    profiles[name] = sanitizeProfile(profile);
  }
  if (!Object.keys(profiles).length) profiles.default = sanitizeProfile(null);
  const activeProfileName = profiles[parsed.activeProfile] ? parsed.activeProfile : Object.keys(profiles)[0];
  return { value: { version: 2, profiles, activeProfile: activeProfileName }, restored: true };
}

function writeLayoutState() {
  const sections = [...document.querySelectorAll("#dashboardSections .dashboard-section")];
  const collapsed = {};
  for (const section of sections) collapsed[section.dataset.section] = section.classList.contains("collapsed");
  currentLayoutState.profiles[currentLayoutState.activeProfile] = {
    order: sections.map(section => section.dataset.section),
    collapsed
  };
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(currentLayoutState));
    layoutStorageAvailable = true;
  } catch {
    layoutStorageAvailable = false;
  }
  syncSettingsToEsp();
  setText("layoutStatus", layoutSavedMessage());
}

function dashboardSections() {
  return [...document.querySelectorAll("#dashboardSections .dashboard-section")];
}

function setSectionCollapsed(section, collapsed, save = true) {
  markChartsDirty();
  section.classList.toggle("collapsed", collapsed);
  const content = section.querySelector(".section-content");
  if (content) content.hidden = collapsed;
  const button = section.querySelector(".section-collapse");
  if (button) {
    button.textContent = collapsed ? "+" : "−";
    button.setAttribute("aria-expanded", String(!collapsed));
    button.setAttribute("aria-label", `${collapsed ? "Expand" : "Collapse"} ${section.dataset.title}`);
  }
  if (save) {
    writeLayoutState();
    queueRender();
  }
}

function applyLayoutState(layout) {
  const container = byId("dashboardSections");
  if (!container) return;
  for (const id of layout.order) {
    const section = container.querySelector(`[data-section="${id}"]`);
    if (section) container.appendChild(section);
  }
  for (const section of dashboardSections()) {
    setSectionCollapsed(section, Boolean(layout.collapsed[section.dataset.section]), false);
  }
}

function setLayoutEditing(enabled) {
  if (!enabled && layoutDrag) finishLayoutDrag();
  layoutEditing = enabled;
  const root = document.querySelector(".app-shell");
  if (root) root.classList.toggle("layout-editing", enabled);
  const edit = byId("layoutEdit");
  if (edit) {
    edit.textContent = enabled ? "Done" : "Edit layout";
    edit.setAttribute("aria-pressed", String(enabled));
  }
  for (const section of dashboardSections()) {
    const handle = section.querySelector(".section-drag-handle");
    if (handle) {
      handle.tabIndex = enabled ? 0 : -1;
      handle.setAttribute("aria-disabled", String(!enabled));
    }
  }
  setText("layoutStatus", enabled
    ? "Drag a handle, or focus one and use ↑ / ↓ · release to save"
    : (MOCKUP ? "Mockup layout saved in this browser" : "Saved on the receiver (flash) and in this browser"));
  queueRender();
}

function moveSection(section, direction) {
  const sibling = direction < 0 ? section.previousElementSibling : section.nextElementSibling;
  if (!sibling) return;
  if (direction < 0) sibling.before(section);
  else sibling.after(section);
  const handle = section.querySelector(".section-drag-handle");
  if (handle) handle.focus({ preventScroll: true });
  writeLayoutState();
  setText("layoutStatus", `${section.dataset.title} moved ${direction < 0 ? "up" : "down"} · ${layoutSavedMessage()}`);
  queueRender();
}

function finishLayoutDrag() {
  if (!layoutDrag) return;
  const drag = layoutDrag;
  layoutDrag = null;
  drag.element.classList.remove("dragging");
  document.body.classList.remove("section-dragging");
  if (drag.active) {
    writeLayoutState();
    queueRender();
  }
}

function bindLayoutDrag(handle, section) {
  handle.addEventListener("pointerdown", event => {
    if (!layoutEditing || layoutDrag || event.button !== 0) return;
    event.preventDefault();
    layoutDrag = {
      element: section,
      handle,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false
    };
  });
  document.addEventListener("pointermove", event => {
    if (!layoutDrag || layoutDrag.handle !== handle || event.pointerId !== layoutDrag.pointerId) return;
    const drag = layoutDrag;
    if (!drag.active && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
    if (!drag.active) {
      drag.active = true;
      drag.element.classList.add("dragging");
      document.body.classList.add("section-dragging");
    }
    event.preventDefault();
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest(".dashboard-section");
    if (target && target !== drag.element && target.parentElement === drag.element.parentElement) {
      const rectangle = target.getBoundingClientRect();
      if (event.clientY < rectangle.top + rectangle.height / 2) target.before(drag.element);
      else target.after(drag.element);
    }
    if (event.clientY < 70) window.scrollBy(0, -14);
    else if (event.clientY > window.innerHeight - 70) window.scrollBy(0, 14);
  });
  document.addEventListener("pointerup", event => {
    if (layoutDrag && layoutDrag.handle === handle && event.pointerId === layoutDrag.pointerId) finishLayoutDrag();
  });
  document.addEventListener("pointercancel", event => {
    if (layoutDrag && layoutDrag.handle === handle && event.pointerId === layoutDrag.pointerId) finishLayoutDrag();
  });
  handle.addEventListener("lostpointercapture", event => {
    if (layoutDrag && layoutDrag.handle === handle && event.pointerId === layoutDrag.pointerId) finishLayoutDrag();
  });
  handle.addEventListener("keydown", event => {
    if (!layoutEditing || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    moveSection(section, event.key === "ArrowUp" ? -1 : 1);
  });
}

function buildSettingsPanel() {
  const panel = byId("settingsPanel");
  if (!panel) return;
  panel.replaceChildren();

  const group = (legendText) => {
    const fieldset = document.createElement("fieldset");
    fieldset.className = "settings-group";
    const legend = document.createElement("legend");
    legend.textContent = legendText;
    fieldset.appendChild(legend);
    panel.appendChild(fieldset);
    return fieldset;
  };
  const optionRow = (parent, text, control) => {
    const label = document.createElement("label");
    label.className = "settings-option";
    label.append(control, document.createTextNode(text));
    parent.appendChild(label);
    return label;
  };

  const themeGroup = group("Theme");
  for (const option of ["dark", "light", "auto"]) {
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "prefTheme";
    radio.value = option;
    radio.checked = prefs.theme === option;
    radio.addEventListener("change", () => {
      prefs.theme = option;
      savePrefs();
      applyTheme();
      syncThemeToggle();
    });
    optionRow(themeGroup, ` ${option === "auto" ? "auto (system)" : option}`, radio);
  }

  const densityGroup = group("Density");
  const density = document.createElement("select");
  for (const [value, label] of [["default", "Default"], ["compact", "Compact"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.selected = prefs.density === value;
    density.appendChild(option);
  }
  density.addEventListener("change", () => {
    prefs.density = density.value;
    savePrefs();
    document.body.classList.toggle("compact", prefs.density === "compact");
  });
  optionRow(densityGroup, " layout density", density);

  const rangeGroup = group("Default chart range");
  const range = document.createElement("select");
  for (const [value, label] of [["900000", "15 min"], ["3600000", "1 hour"], ["0", "All"]]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    option.selected = Number(value) === prefs.range;
    range.appendChild(option);
  }
  range.addEventListener("change", () => {
    prefs.range = Number(range.value);
    selectedRange = prefs.range;
    markChartsDirty();
    savePrefs();
    document.querySelectorAll("[data-range]").forEach(button => {
      button.classList.toggle("active", Number(button.dataset.range) === selectedRange);
    });
    queueRender();
  });
  optionRow(rangeGroup, " applied on load", range);

  const visibilityGroup = group("Show / hide");
  for (const item of HIDEABLES) {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = !prefs.hidden.includes(item.selector);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        prefs.hidden = prefs.hidden.filter(entry => entry !== item.selector);
      } else if (!prefs.hidden.includes(item.selector)) {
        prefs.hidden.push(item.selector);
      }
      savePrefs();
      markChartsDirty();
      applyHidden();
      queueRender();
    });
    optionRow(visibilityGroup, ` ${item.label}`, checkbox);
  }

  const note = document.createElement("p");
  note.className = "settings-note";
  note.textContent = `Dashboard v${DASHBOARD_VERSION}. Settings are stored on the receiver (flash, /api/bresser/prefs) and cached in this browser.`;
  panel.appendChild(note);
}

function enhanceLayout() {
  const root = document.querySelector(".app-shell");
  const first = root && root.querySelector(".status-strip");
  if (!root || !first) return;
  const container = document.createElement("div");
  container.id = "dashboardSections";
  container.className = "dashboard-sections";
  first.before(container);
  container.insertAdjacentHTML("beforebegin", `
    <div class="layout-toolbar" role="group" aria-label="Dashboard layout controls">
      <span class="layout-title">Dashboard layout</span>
      <button id="layoutEdit" type="button" aria-pressed="false">Edit layout</button>
      <button id="layoutExpand" type="button">Expand all</button>
      <button id="layoutCollapse" type="button">Collapse all</button>
      <button id="layoutReset" type="button">Reset layout</button>
      <select id="layoutProfile" aria-label="Layout profile"></select>
      <button id="layoutProfileSave" type="button">Save as…</button>
      <button id="layoutSettings" type="button" aria-expanded="false" aria-controls="settingsPanel">Settings</button>
      <span id="layoutStatus" class="layout-status" aria-live="polite"></span>
      <div id="settingsPanel" class="settings-panel" hidden></div>
    </div>
  `);

  for (const definition of LAYOUT_SECTION_DEFAULTS) {
    const original = root.querySelector(definition.selector);
    if (!original) continue;
    const section = document.createElement("section");
    section.className = "dashboard-section";
    section.dataset.section = definition.id;
    section.dataset.title = definition.title;
    section.innerHTML = `
      <div class="section-chrome">
        <button type="button" class="section-drag-handle" aria-disabled="true" tabindex="-1">⠿</button>
        <span class="section-title"></span>
        <button type="button" class="section-collapse" aria-expanded="true">−</button>
      </div>
      <div class="section-content"></div>
    `;
    section.querySelector(".section-title").textContent = definition.title;
    const handle = section.querySelector(".section-drag-handle");
    handle.setAttribute("aria-label", `Reorder ${definition.title}. Drag or use the up and down arrow keys.`);
    handle.title = "Drag to reorder · arrow keys also work";
    const collapse = section.querySelector(".section-collapse");
    collapse.setAttribute("aria-label", `Collapse ${definition.title}`);
    collapse.addEventListener("click", () => {
      setSectionCollapsed(section, !section.classList.contains("collapsed"));
    });
    original.before(section);
    section.querySelector(".section-content").appendChild(original);
    container.appendChild(section);
    bindLayoutDrag(handle, section);
  }

  byId("layoutEdit").addEventListener("click", () => setLayoutEditing(!layoutEditing));
  const themeToggle = byId("themeToggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", () => {
      prefs.theme = resolvedTheme() === "light" ? "dark" : "light";
      savePrefs();
      applyTheme();
      syncThemeToggle();
      document.querySelectorAll('input[name="prefTheme"]').forEach(radio => {
        radio.checked = radio.value === prefs.theme;
      });
    });
  }
  byId("layoutExpand").addEventListener("click", () => {
    for (const section of dashboardSections()) setSectionCollapsed(section, false, false);
    writeLayoutState();
    queueRender();
  });
  byId("layoutCollapse").addEventListener("click", () => {
    for (const section of dashboardSections()) setSectionCollapsed(section, true, false);
    writeLayoutState();
    queueRender();
  });
  byId("layoutReset").addEventListener("click", () => {
    if (!window.confirm("Reset section order and collapsed sections of the active profile to the defaults?")) return;
    currentLayoutState.profiles[currentLayoutState.activeProfile] = layoutDefaults().profiles.default;
    applyLayoutState(activeProfile());
    writeLayoutState();
    setLayoutEditing(false);
    queueRender();
  });
  byId("layoutProfile").addEventListener("change", event => {
    currentLayoutState.activeProfile = event.target.value;
    applyLayoutState(activeProfile());
    writeLayoutState();
    setText("layoutStatus", `Profile “${currentLayoutState.activeProfile}” applied · ${layoutSavedMessage()}`);
    queueRender();
  });
  byId("layoutProfileSave").addEventListener("click", () => {
    const name = window.prompt("Save the current section order and collapsed state as profile:", "");
    if (!name || !name.trim()) return;
    const key = name.trim().slice(0, 40);
    writeLayoutState();
    const active = currentLayoutState.profiles[currentLayoutState.activeProfile];
    currentLayoutState.profiles[key] = { order: [...active.order], collapsed: { ...active.collapsed } };
    currentLayoutState.activeProfile = key;
    writeLayoutState();
    refreshProfileSelect();
    setText("layoutStatus", `Profile “${key}” saved · ${layoutSavedMessage()}`);
    queueRender();
  });
  byId("layoutSettings").addEventListener("click", () => {
    const panel = byId("settingsPanel");
    const button = byId("layoutSettings");
    if (!panel || !button) return;
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });
  const closeSettingsPanel = () => {
    const panel = byId("settingsPanel");
    const button = byId("layoutSettings");
    if (!panel || !button || panel.hidden) return;
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeSettingsPanel();
  });
  document.addEventListener("pointerdown", event => {
    const panel = byId("settingsPanel");
    const button = byId("layoutSettings");
    if (!panel || panel.hidden) return;
    if (panel.contains(event.target) || (button && button.contains(event.target))) return;
    closeSettingsPanel();
  });

  const initial = readLayoutState();
  currentLayoutState = initial.value;
  refreshProfileSelect();
  applyLayoutState(activeProfile());
  setLayoutEditing(false);
  buildSettingsPanel();
  if (!layoutStorageAvailable) setText("layoutStatus", layoutSavedMessage());
  else if (initial.restored) {
    setText("layoutStatus", MOCKUP
      ? "Mockup layout restored from this browser"
      : "Layout restored from this browser · survives firmware updates on this origin");
  } else {
    setText("layoutStatus", MOCKUP
      ? "Mockup · layout changes save in this browser"
      : "Default layout · changes save in this browser");
  }
}

function bootstrap() {
  if (!document.querySelector('meta[name="viewport"]')) {
    const meta = document.createElement("meta");
    meta.name = "viewport";
    meta.content = "width=device-width, initial-scale=1";
    document.head.appendChild(meta);
  }
  const stockApp = document.querySelector("esp-app");
  if (stockApp) stockApp.remove();
  const root = document.createElement("main");
  root.className = "app-shell";
  root.innerHTML = `
    <header class="topbar">
      <div class="identity-block">
        <div class="eyebrow">RX-01 · LOCAL TELEMETRY · 868.3 MHZ FSK</div>
        <h1>BRESSER <span>/ 7-in-1</span></h1>
        <p class="subtitle">XIAO ESP32-S3 · SX1262 receiver · local ESPHome telemetry</p>
      </div>
      <div class="header-telemetry">
       <div class="header-top-row">
        <div class="connection" aria-live="polite">
          <span id="connectionDot" class="connection-dot"></span>
          <span id="connectionText" class="connection-text">Connecting…</span>
          <small id="connectionLast">Waiting for the first frame</small>
        </div>
        <button id="themeToggle" class="theme-toggle" type="button" aria-label="Switch day/night theme" title="Day / night theme">☀️</button>
       </div>
        <div class="heartbeat" aria-label="868.3 MHz receiver frame heartbeat">
          <span id="heartbeatDot" class="heartbeat-dot"></span>
          <span class="heartbeat-label">RX FRAME</span>
          <strong id="heartbeatAge">—</strong>
          <span id="heartbeatState">WAITING</span>
          <span id="heartbeatFrame">FRAME —</span>
        </div>
      </div>
    </header>

    <section class="hero-flight-deck" aria-label="Primary weather telemetry">
      <article class="hero-instrument hero-temperature" data-weather-instrument>
        <div class="instrument-heading"><span>01 / OUTDOOR</span><span>TEMP</span></div>
        <div class="hero-temperature-row"><strong id="heroTemperature">—</strong><span>°C</span></div>
        <dl class="hero-readouts">
          <div><dt>Feels like</dt><dd><span id="heroFeelsLike">—</span> °C</dd></div>
          <div><dt>Dew point</dt><dd><span id="heroDewPoint">—</span> °C</dd></div>
          <div><dt>Humidity</dt><dd><span id="heroHumidity">—</span> %</dd></div>
        </dl>
      </article>
      <article class="hero-instrument hero-wind" data-weather-instrument>
        <div class="instrument-heading"><span>02 / WIND VECTOR</span><span>LIVE</span></div>
        <div class="hero-wind-layout">
          <canvas id="heroWindCompass" data-height="196" role="img" aria-label="Live wind direction compass with speed and gust arcs"></canvas>
          <div class="hero-wind-data">
            <div><strong id="heroWindSpeed">—</strong><span>m/s AVG</span></div>
            <div><strong id="heroWindGust">—</strong><span>m/s GUST</span></div>
            <p><span id="heroWindDirection">—</span> · <span id="heroWindDegrees">—</span></p>
            <p>BEAUFORT <span id="heroWindForce">—</span></p>
          </div>
        </div>
      </article>
      <article class="hero-instrument hero-pressure" data-pressure-instrument>
        <div class="instrument-heading"><span>03 / PRESSURE</span><span>3H</span></div>
        <div class="hero-primary-readout"><strong id="heroPressure">—</strong><span>hPa REL</span></div>
        <p id="heroPressureTendency" class="hero-tendency">—</p>
        <dl class="hero-readouts"><div><dt>Absolute</dt><dd><span id="heroPressureAbsolute">—</span> hPa</dd></div></dl>
        <div class="hero-state-line"><span>STORM WATCH</span><strong id="heroStormWatch">—</strong></div>
      </article>
      <article class="hero-instrument hero-rain" data-weather-instrument>
        <div class="instrument-heading"><span>04 / PRECIP</span><span>5 MIN</span></div>
        <div class="hero-primary-readout"><strong id="heroRainRate">—</strong><span>mm/h RATE</span></div>
        <dl class="hero-readouts">
          <div><dt>Past 1 h</dt><dd><span id="heroRainTotal">—</span> mm</dd></div>
          <div><dt>Event</dt><dd><span id="heroRainEvent">—</span> mm</dd></div>
        </dl>
        <div class="hero-state-line"><span>RAIN STATE</span><strong id="heroRainState">—</strong></div>
      </article>
    </section>

    <section class="status-strip" aria-label="Station status">
      <div class="status-item"><span class="status-label">Outdoor sensor</span><strong id="onlineState">—</strong></div>
      <div class="status-item"><span class="status-label">Battery</span><strong id="batteryState">—</strong></div>
      <div class="status-item"><span class="status-label">Last seen</span><strong id="lastSeenState">—</strong></div>
      <div class="status-item"><span class="status-label">Transmitter</span><strong id="transmitterState">—</strong></div>
      <div class="status-item"><span class="status-label">Pressure input</span><strong id="pressureState">—</strong></div>
      <div class="status-item"><span class="status-label">Decoded link</span><strong id="linkState">—</strong></div>
    </section>

    <section class="metrics-grid" aria-label="Current weather measurements">
      <div class="metric-group">
      <div class="metric-group-title">Climate</div>
      <div class="metric-row">
      <article class="metric metric-primary" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Temperature</span></div>
        <div class="metric-value"><span id="temperatureValue">—</span><span id="temperatureUnit" class="metric-unit">°C</span></div>
        <div id="temperatureFoot" class="metric-foot">Feels-like calculation uses valid formula domains</div>
      </article>
      <article class="metric" style="--accent: var(--emerald)" data-weather-instrument>
        <div class="metric-head"><span>Feels like</span></div>
        <div class="metric-value"><span id="feelsLikeValue">—</span><span class="metric-unit">°C</span></div>
        <div id="feelsLikeFoot" class="metric-foot">Wind chill · heat index · actual fallback</div>
      </article>
      <article class="metric" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Humidity</span></div>
        <div class="metric-value"><span id="humidityValue">—</span><span id="humidityUnit" class="metric-unit">%</span></div>
        <div class="metric-foot">Relative humidity</div>
      </article>
      <article class="metric" style="--accent: var(--ice)" data-weather-instrument>
        <div class="metric-head"><span>Dew point</span></div>
        <div class="metric-value"><span id="dewPointValue">—</span><span id="dewPointUnit" class="metric-unit">°C</span></div>
        <div class="metric-foot">Calculated on the receiver</div>
      </article>
      <article class="metric" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Absolute humidity</span></div>
        <div class="metric-value"><span id="absoluteHumidityValue">—</span><span id="absoluteHumidityUnit" class="metric-unit">g/m³</span></div>
        <div class="metric-foot">From temperature + relative humidity</div>
      </article>
      <article class="metric" style="--accent: var(--ice)" data-weather-instrument>
        <div class="metric-head"><span>Dew-point spread</span></div>
        <div class="metric-value"><span id="dewPointSpreadValue">—</span><span id="dewPointSpreadUnit" class="metric-unit">°C</span></div>
        <div id="dewPointSpreadFoot" class="metric-foot">Temperature − dew point</div>
      </article>
      </div></div>
      <div class="metric-group">
      <div class="metric-group-title">Wind</div>
      <div class="metric-row">
      <article class="metric" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Wind average</span></div>
        <div class="metric-value"><span id="windSpeedValue">—</span><span id="windSpeedUnit" class="metric-unit">m/s</span></div>
        <div id="windSpeedFoot" class="metric-foot">Average wind</div>
      </article>
      <article class="metric" style="--accent: var(--amber)" data-weather-instrument>
        <div class="metric-head"><span>Wind gust</span></div>
        <div class="metric-value"><span id="windGustValue">—</span><span id="windGustUnit" class="metric-unit">m/s</span></div>
        <div class="metric-foot">Latest reported gust</div>
      </article>
      <article class="metric" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Wind force</span></div>
        <div class="metric-value"><span id="windForceValue">—</span><span class="metric-unit">Bft</span></div>
        <div class="metric-foot">Beaufort estimate</div>
      </article>
      </div></div>
      <div class="metric-group">
      <div class="metric-group-title">Rain &amp; light</div>
      <div class="metric-row">
      <article class="metric" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Rain counter</span></div>
        <div class="metric-value"><span id="rainValue">—</span><span id="rainUnit" class="metric-unit">mm</span></div>
        <div class="metric-foot">Station total · not a rate</div>
      </article>
      <article class="metric" style="--accent: var(--amber)" data-weather-instrument>
        <div class="metric-head"><span>UV index</span></div>
        <div class="metric-value"><span id="uvValue">—</span><span class="metric-unit">UVI</span></div>
        <div class="metric-foot">Current exposure index</div>
      </article>
      <article class="metric" style="--accent: var(--amber)" data-weather-instrument>
        <div class="metric-head"><span>Illuminance</span></div>
        <div class="metric-value"><span id="illuminanceValue">—</span><span id="illuminanceUnit" class="metric-unit">lx</span></div>
        <div id="illuminanceFoot" class="metric-foot">—</div>
      </article>
      </div></div>
      <div class="metric-group">
      <div class="metric-group-title">Signal</div>
      <div class="metric-row">
      <article class="metric" style="--accent: var(--emerald)" data-rf-instrument>
        <div class="metric-head"><span>RF signal</span></div>
        <div class="metric-value"><span id="signalValue">—</span><span id="signalUnit" class="metric-unit">dBm</span></div>
        <div class="metric-foot"><span id="signalQuality">—</span> · receiver RSSI</div>
        <div class="signal-meter"><span id="signalBar"></span></div>
      </article>
      <article class="metric" style="--accent: var(--emerald)" data-rf-instrument>
        <div class="metric-head"><span>Frames received</span></div>
        <div class="metric-value"><span id="framesValue">—</span><span class="metric-unit">frames</span></div>
        <div class="metric-foot">Raw 868 MHz packets since boot</div>
      </article>
      </div></div>
      <div class="metric-group">
      <div class="metric-group-title">Rates &amp; pressure</div>
      <div class="metric-row">
      <article class="metric" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Rain rate 5 min</span></div>
        <div class="metric-value"><span id="rainRateValue">—</span><span id="rainRateUnit" class="metric-unit">mm/h</span></div>
        <div id="rainRateFoot" class="metric-foot">Rolling counter deltas</div>
      </article>
      <article class="metric metric-compact" style="--accent: var(--cyan)" data-weather-instrument>
        <div class="metric-head"><span>Wind mean 10 min</span></div>
        <div class="metric-value"><span id="windAverageValue">—</span><span id="windAverageUnit" class="metric-unit">m/s</span></div>
        <div id="windAverageFoot" class="metric-foot">Rolling window</div>
      </article>
      <article class="metric metric-compact" style="--accent: var(--amber)" data-weather-instrument>
        <div class="metric-head"><span>Gust factor</span></div>
        <div class="metric-value"><span id="gustFactorValue">—</span><span class="metric-unit">ratio</span></div>
        <div id="gustFactorFoot" class="metric-foot">Maximum gust ÷ mean wind</div>
      </article>
      <article class="metric metric-compact" style="--accent: var(--emerald)" data-rf-instrument>
        <div class="metric-head"><span>Estimated frame loss</span></div>
        <div class="metric-value"><span id="frameLossValue">—</span><span id="frameLossUnit" class="metric-unit">%</span></div>
        <div id="frameLossFoot" class="metric-foot">Decoded frames only</div>
      </article>
      <article class="metric metric-wide" style="--accent: var(--ice)" data-pressure-instrument>
        <div class="metric-head"><span>Pressure</span></div>
        <div class="metric-value"><span id="pressureValue">—</span><span id="pressureUnit" class="metric-unit">hPa</span></div>
        <div id="pressureTrendFoot" class="metric-foot">Selected source via openHAB MQTT</div>
      </article>
      </div></div>
    </section>

    <section class="panel-grid">
      <article id="panelWindDirection" class="panel" data-weather-instrument>
        <div class="panel-heading"><h2>Wind direction</h2><span>live compass</span></div>
        <div class="compass-layout">
          <svg class="compass" viewBox="0 0 200 200" role="img" aria-label="Wind direction compass">
            <circle class="compass-ring" cx="100" cy="100" r="86"></circle>
            <path class="compass-tick" d="M100 14v12M100 174v12M14 100h12M174 100h12M39 39l8 8M153 153l8 8M39 161l8-8M153 47l8-8"></path>
            <g id="compassFineTicks" class="compass-fine-ticks"></g>
            <text class="compass-label" x="100" y="34">N</text>
            <text class="compass-label" x="170" y="105">E</text>
            <text class="compass-label" x="100" y="178">S</text>
            <text class="compass-label" x="30" y="105">W</text>
            <g id="compassArrow" class="compass-arrow">
              <path d="M100 42 L113 106 L100 96 L87 106 Z"></path>
              <circle cx="100" cy="100" r="7"></circle>
            </g>
          </svg>
          <div class="compass-readout">
            <strong id="compassDirection" class="compass-direction">—</strong>
            <span id="compassDegrees" class="compass-degrees">Waiting for direction</span>
            <span class="compass-caption">Direction reported by the outdoor station</span>
            <span id="compassAverage" class="compass-caption">10 min circular mean and gust factor need more samples</span>
          </div>
        </div>
      </article>
      <article id="panelWindRose" class="panel" data-weather-instrument>
        <div class="panel-heading"><h2>Wind rose</h2><span>16 sectors · past 5 min</span></div>
        <canvas id="windRoseChart" role="img" aria-label="Five-minute wind direction histogram"></canvas>
        <p class="panel-footnote">Bar length shows sample count per direction. The cyan sector is the latest reported direction.</p>
      </article>
      <article id="panelUv" class="panel" data-weather-instrument>
        <div class="panel-heading"><h2>UV exposure</h2><span>0–12+ index</span></div>
        <div class="uv-value"><strong id="uvPanelValue">—</strong><span>UVI</span></div>
        <canvas id="uvGaugeChart" class="gauge-canvas" data-height="92" role="img" aria-label="UV index gauge from zero to twelve"></canvas>
                <p id="uvCategory" class="uv-category">Waiting for UV data</p>
      </article>
      <article id="panelRain" class="panel" data-weather-instrument>
        <div class="panel-heading"><h2>Rain monitor</h2><span>rate · event · counter</span></div>
        <div class="rain-value"><strong id="rainPanelValue">—</strong><span id="rainPanelUnit">mm</span></div>
        <p id="rainAnalytics" class="rain-delta">Waiting for rain counter samples</p>
        <dl class="data-list">
          <div><dt>Past 60 min total</dt><dd><span id="rainTotal1hValue">—</span> mm</dd></div>
          <div><dt>Since manual reset</dt><dd><span id="rainTotalResetValue">—</span> mm</dd></div>
          <div><dt>1 h average rate</dt><dd><span id="rainRate1hValue">—</span> mm/h</dd></div>
        </dl>
        <p id="rainDelta" class="rain-delta">Session delta appears after two rain samples</p>
        <div class="meter-caption"><span>Counter</span><span>openHAB → totals &amp; history</span></div>
      </article>
      <article id="panelPressure" class="panel" data-pressure-instrument>
        <div class="panel-heading"><h2>Pressure &amp; tendency</h2><span>openHAB → MQTT</span></div>
        <div class="pressure-comparison">
          <div><span>Absolute</span><div class="rain-value"><strong id="pressurePanelValue">—</strong><span>hPa</span></div></div>
          <div><span>Relative</span><div class="rain-value"><strong id="pressureRelativeValue">—</strong><span>hPa</span></div></div>
        </div>
        <p class="pressure-offset-readout">Configured offset <strong id="pressureOffsetValue">—</strong></p>
        <p id="pressurePanelTendency" class="rain-delta">Waiting for fresh pressure history</p>
        <div class="mini-meter"><span id="pressureTrendBar"></span></div>
        <div class="meter-caption"><span>−6 hPa</span><span>3 h regression · +6 hPa</span></div>
        <form id="pressureOffsetForm" class="control-row">
          <label for="pressureOffsetInput">Offset hPa</label>
          <input id="pressureOffsetInput" type="number" min="-100" max="100" step="0.1" value="0.0" inputmode="decimal">
          <button id="pressureOffsetApply" type="submit">Apply</button>
        </form>
      </article>
      <article id="panelRecords" class="panel records-panel">
        <div class="panel-heading"><h2>Weather records</h2><span>since boot / manual reset</span></div>
        <div id="recordsList" class="records-list"></div>
        <button id="resetRecords" class="record-reset" type="button">Reset receiver records</button>
      </article>
    </section>
    <p id="controlStatus" class="control-status" aria-live="polite"></p>

    <section class="charts-section">
      <div class="section-heading">
        <div><h2>Receiver charts</h2></div>
        <div class="range-buttons" aria-label="Chart time range">
          <button type="button" data-range="900000">15 min</button>
          <button type="button" data-range="3600000" class="active">1 hour</button>
          <button type="button" data-range="0">All</button>
        </div>
      </div>
      <div class="charts-grid">
        <article class="chart-card" data-weather-instrument id="cardClimate">
          <div class="chart-heading"><h3>Temperature · feels like · dew point</h3><span id="climateNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Temperature</span><span class="legend-item"><span class="legend-dot" style="--legend: var(--emerald)"></span>Feels like</span><span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--violet)"></span>Dew point</span></div>
          <canvas id="climateChart" role="img" aria-label="Temperature, feels-like and dew point trend chart"></canvas>
        </article>
        <article class="chart-card" data-weather-instrument id="cardWind">
          <div class="chart-heading"><h3>Wind average &amp; gust</h3><span id="windNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Average</span><span class="legend-item"><span class="legend-dot" style="--legend: var(--amber)"></span>Gust</span></div>
          <canvas id="windChart" role="img" aria-label="Wind speed and gust trend chart"></canvas>
        </article>
        <article class="chart-card" data-weather-instrument id="cardHumidity">
          <div class="chart-heading"><h3>Relative humidity</h3><span id="humidityNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--emerald)"></span>Humidity</span></div>
          <canvas id="humidityChart" role="img" aria-label="Relative humidity trend chart"></canvas>
        </article>
        <article class="chart-card" data-weather-instrument id="cardMoisture">
          <div class="chart-heading"><h3>Absolute humidity · dew-point spread</h3><span id="moistureNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Absolute humidity</span><span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--violet)"></span>Dew-point spread</span></div>
          <canvas id="moistureChart" role="img" aria-label="Absolute humidity and dew-point spread trend chart"></canvas>
        </article>
        <article class="chart-card" data-pressure-instrument id="cardPressure">
          <div class="chart-heading"><h3>Pressure · XIAO 5m</h3><span id="pressureNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Absolute</span><span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--violet)"></span>Relative</span></div>
          <canvas id="pressureChart" role="img" aria-label="Absolute and relative pressure history from the XIAO"></canvas>
        </article>
        <article class="chart-card" data-weather-instrument id="cardRainHistory">
          <div class="chart-heading"><h3>Rain · XIAO 5m</h3><span id="rainHistoryNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Rain per bucket</span></div>
          <canvas id="rainHistoryChart" role="img" aria-label="Rain history from the XIAO"></canvas>
        </article>
        <article class="chart-card" data-rf-instrument id="cardRf">
          <div class="chart-heading"><h3>RF signal · estimated frame loss</h3><span id="rfNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--emerald)"></span>RSSI</span><span class="legend-item"><span class="legend-dot" style="--legend: var(--orange)"></span>Estimated loss</span></div>
          <canvas id="rfChart" role="img" aria-label="RSSI and estimated frame loss trend chart"></canvas>
        </article>
      </div>
      <p id="deviceHistoryStatus" class="chart-footnote">Loading XIAO history…</p>
      <p id="historyNote" class="chart-footnote">Browser charts hold up to 720 real samples; the XIAO keeps bounded raw and five-minute buffers. Use openHAB persistence for long-term charts and alerts.</p>
    </section>

    <section class="bottom-grid">
      <article id="panelAlerts" class="panel">
        <div class="panel-heading"><h2>Weather indicators</h2><span>automatic</span></div>
        <div id="alertsList" class="alerts-list" aria-live="polite"></div>
      </article>
      <article id="panelDiagnostics" class="panel" data-rf-instrument>
        <div class="panel-heading"><h2>Receiver diagnostics</h2><span>RF &amp; decoder health</span></div>
        <details class="diagnostics-details">
        <summary>Show all signal &amp; decoder details</summary>
        <dl class="diagnostics-list">
          <div><dt>Frames</dt><dd id="diagnosticFrames">—</dd></div>
          <div><dt>Recent rate</dt><dd id="diagnosticRate">—</dd></div>
          <div><dt>RSSI</dt><dd id="diagnosticRssi">—</dd></div>
          <div><dt>Receiver uptime</dt><dd id="diagnosticUptime">—</dd></div>
          <div><dt>Transmitter ID</dt><dd id="diagnosticTransmitter">—</dd></div>
          <div><dt>Transmitter status</dt><dd id="diagnosticTransmitterStatus">—</dd></div>
          <div><dt>Last seen</dt><dd id="diagnosticLastSeen">—</dd></div>
          <div><dt>Unknown devices</dt><dd id="diagnosticUnknown">—</dd></div>
          <div><dt>Decoded frames</dt><dd id="diagnosticDecoded">—</dd></div>
          <div><dt>Estimated loss</dt><dd id="diagnosticLoss">—</dd></div>
          <div><dt>Interval jitter</dt><dd id="diagnosticJitter">—</dd></div>
          <div><dt>Interval average</dt><dd id="diagnosticFrameInterval">—</dd></div>
          <div><dt>RSSI avg / min 15m</dt><dd id="diagnosticRssiAvgMin">—</dd></div>
          <div><dt>Sensor startup flag</dt><dd id="diagnosticStartup">—</dd></div>
          <div><dt>Pressure tendency</dt><dd id="diagnosticPressure">—</dd></div>
          <div><dt>Relative pressure</dt><dd id="diagnosticPressureRelative">—</dd></div>
          <div><dt>Sustained offline</dt><dd id="diagnosticLinkOffline">—</dd></div>
          <div><dt>Plausibility</dt><dd id="diagnosticPlausibility">—</dd></div>
          <div><dt>XIAO history</dt><dd id="diagnosticHistory">—</dd></div>
        </dl>
        <div class="panel-subheading">RSSI · live receiver gauge</div>
        <canvas id="rssiGaugeChart" class="gauge-canvas gauge-canvas-compact" data-height="72" role="img" aria-label="Receiver RSSI gauge from minus 100 to minus 40 dBm"></canvas>
        <details class="raw-frame"><summary>Last raw 868 MHz frame</summary><code id="rawFrame">—</code></details>
        <button id="clearHistory" class="clear-button" type="button">Clear browser history</button>
        </details>
      </article>
    </section>

    <footer class="footer"><span>ESPHome · local CSS/JS · SSE + REST · /api/bresser/history · <span id="dashboardVersion"></span></span><span>Long-term persistence and automations: openHAB Main UI</span></footer>
  `;
  document.body.appendChild(root);
  document.title = (MOCKUP ? "Bresser dashboard · HTML mockup" : "Bresser dashboard · Live") + " · v" + DASHBOARD_VERSION;
  document.documentElement.dataset.dashboardVersion = DASHBOARD_VERSION;
  setText("dashboardVersion", "dashboard v" + DASHBOARD_VERSION);
  buildCompassTicks();
  startHeartbeatClock();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") return;
    updateHeartbeat();
    queueRender();
    scheduleInstrumentAnimation();
  });
  if (reducedMotionQuery) {
    const motionPreferenceChanged = () => {
      startHeartbeatClock();
      scheduleInstrumentAnimation();
    };
    if (typeof reducedMotionQuery.addEventListener === "function") reducedMotionQuery.addEventListener("change", motionPreferenceChanged);
    else if (typeof reducedMotionQuery.addListener === "function") reducedMotionQuery.addListener(motionPreferenceChanged);
  }
  enhanceLayout();
  bindControls();
  refreshPalette();
  applyPrefs();
  fetchServerSettings();
  if (themeQuery) {
    const onThemeMedia = () => {
      if (prefs.theme === "auto") applyTheme();
    };
    if (typeof themeQuery.addEventListener === "function") themeQuery.addEventListener("change", onThemeMedia);
    else if (typeof themeQuery.addListener === "function") themeQuery.addListener(onThemeMedia);
  }
  if (MOCKUP) {
    receiverUptime = 2 * 86400 + 3 * 3600 + 24 * 60;
    for (const payload of window.BRESSER_DASHBOARD_MOCKUP_ENTITIES__ || []) applyPayload(payload);
    connectEvents();
    fetchDeviceHistory();
  } else {
    connectEvents();
    fetchDeviceHistory();
    setInterval(fetchDeviceHistory, 60000);
    setTimeout(() => {
      if (state.size === 0) pollAll();
    }, 4000);
    setInterval(() => {
      if (!eventSource || eventSource.readyState !== EventSource.OPEN) pollAll();
    }, 60000);
  }
  window.addEventListener("resize", () => { markChartsDirty(); queueRender(); });
  queueRender();
}

bootstrap();
