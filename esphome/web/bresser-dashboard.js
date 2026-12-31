const MOCKUP = window.BRESSER_DASHBOARD_MOCKUP__ === true;
const DASHBOARD_VERSION = "4.2.0";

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
  unknownDevices: "text_sensor/Unknown Bresser devices",
  weatherForecast: "text_sensor/Weather Forecast",
  forecastSource: "text_sensor/Forecast Source",
  forecastCode: "sensor/Forecast Code",
  cloudCover: "sensor/Cloud Cover",
  cloudCoverStale: "binary_sensor/Cloud Cover Stale",
  fogRisk: "binary_sensor/Fog Risk",
  frostRisk: "binary_sensor/Frost Risk"
});

const ENTITY_IDS = new Set(Object.values(ENTITY));
const WEATHER_ENTITY_IDS = new Set([
  ENTITY.temperature, ENTITY.humidity, ENTITY.dewPoint,
  ENTITY.absoluteHumidity, ENTITY.dewPointSpread,
  ENTITY.windChill, ENTITY.heatIndex, ENTITY.feelsLike,
  ENTITY.windSpeed, ENTITY.windGust, ENTITY.windDirection,
  ENTITY.rain, ENTITY.illuminance, ENTITY.uv, ENTITY.rssi
]);

const STORAGE_KEY = "bresser-weather-dashboard-history-v1";
const PREFS_STORAGE_KEY = "bresser-weather-dashboard-prefs-v1";
const MAX_POINTS = 720;
const PRESSURE_TENDENCY_STEP_HPA = 1.5;

const HIDEABLES = Object.freeze([
  { label: "Records card", selector: "#cardRecords" },
  { label: "Trends charts", selector: "#sectionTrends" },
  { label: "Station health & diagnostics", selector: "#sectionHealth" }
]);

const CARDINAL_LABELS = Object.freeze([["N", 0], ["E", 90], ["S", 180], ["W", 270]]);
const COMPASS_RINGS = Object.freeze([0.52, 0.78, 1]);
const EMPTY_WIND_BINS = Object.freeze(Array(16).fill(0));
const UV_GAUGE = Object.freeze({ minimum: 0, maximum: 12, unit: "UVI", colorKey: "amber", label: "UV INDEX" });
const RSSI_GAUGE = Object.freeze({ minimum: -100, maximum: -40, unit: "dBm", colorKey: "emerald", label: "RSSI" });

const PALETTE_VARS = Object.freeze({
  bg: "--bg", surface: "--surface", raised: "--raised", well: "--well",
  line: "--line", lineStrong: "--line-strong", text: "--text", muted: "--muted",
  faint: "--faint", cyan: "--cyan", ice: "--ice", amber: "--amber", orange: "--orange",
  emerald: "--emerald", crimson: "--crimson", neutral: "--neutral",
  gridMinor: "--grid-minor", violet: "--violet"
});
const PALETTE_FALLBACK = Object.freeze({
  bg: "#0A0E14", surface: "#111822", raised: "#17202D", well: "#0D131B",
  line: "#212C3B", lineStrong: "#324155", text: "#EDF2F7", muted: "#93A4B8",
  faint: "#6C7E93", cyan: "#56D4E8", ice: "#9AE6F4", amber: "#F5B942", orange: "#F08A4B",
  emerald: "#3CD096", crimson: "#F86475", neutral: "#8B98A5",
  gridMinor: "#161F2B", violet: "#B695F8"
});
const palette = { ...PALETTE_FALLBACK };

const state = new Map();
const history = MOCKUP ? [...(window.BRESSER_DASHBOARD_MOCKUP_BROWSER_HISTORY__ || [])] : loadHistory();
const frameEvents = [];
let weatherDirty = false;
let chartsDirty = true;
let lastSampleFrame = history.length > 0 ? history[history.length - 1].frame : null;
let selectedRange = 60 * 60 * 1000;
let eventSource = null;
let polling = false;
let sampleTimer = null;
let renderTimer = null;
let resizeTimer = null;
let espSyncTimer = null;
let lastDataAt = null;
let lastSseActivityAt = null;
let hiddenAt = null;
let receiverUptime = null;
let connectionMode = "";
let connectionText = "";
let deviceHistory = [];
let deviceRawHistory = [];
let deviceRecords = {};
let deviceWindDirection = { samples: 0, coverage_s: 0, bins: Array(16).fill(0) };
let deviceHistoryError = "";
let deviceHistoryLoading = false;
let lastFrameAt = null;
let lastFrameCounter = null;
let heartbeatTimer = null;
let instrumentAnimation = null;
let lastInstrumentAnimationTime = null;

const reducedMotionQuery = typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const themeQuery = typeof window.matchMedia === "function"
  ? window.matchMedia("(prefers-color-scheme: light)") : null;

const instrumentMotion = {
  initialized: false,
  settled: false,
  direction: 0, targetDirection: 0,
  speed: 0, targetSpeed: 0,
  gust: 0, targetGust: 0,
  uv: 0, targetUv: 0,
  rssi: -100, targetRssi: -100,
  windValid: false, uvValid: false, rssiValid: false
};

/* ------------------------------------------------------------------ */
/* Helpers, Psychrometrics & Formatting                               */
/* ------------------------------------------------------------------ */

const byId = id => document.getElementById(id);

function setText(id, value) {
  const el = byId(id);
  if (el && el.textContent !== value) el.textContent = value;
}

function setStatus(id, value, tone = "") {
  const el = byId(id);
  if (!el) return;
  if (el.textContent !== value) el.textContent = value;
  const base = el.dataset.baseClass || "";
  const nextClass = base ? `${base}${tone ? " " + tone : ""}` : tone;
  if (el.className !== nextClass) el.className = nextClass;
}

function markChartsDirty() {
  chartsDirty = true;
}

function refreshPalette() {
  if (typeof getComputedStyle !== "function") return;
  const styles = getComputedStyle(document.documentElement);
  for (const key of Object.keys(PALETTE_VARS)) {
    const val = styles.getPropertyValue(PALETTE_VARS[key]).trim();
    if (val) palette[key] = val;
  }
}

function payloadNumber(payload) {
  if (!payload) return null;
  if (typeof payload.value === "number" && Number.isFinite(payload.value)) return payload.value;
  if (typeof payload.value === "string" && payload.value.trim() !== "") {
    const num = Number(payload.value);
    if (Number.isFinite(num)) return num;
  }
  const num = Number.parseFloat(payload.state);
  return Number.isFinite(num) ? num : null;
}

const numberFor = key => payloadNumber(state.get(ENTITY[key]));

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
    const upper = payload.state.toUpperCase();
    if (upper === "ON") return true;
    if (upper === "OFF") return false;
  }
  return null;
}

// Client-side derived climate formulas matching BresserAnalytics so XIAO raw/5m
// history endpoints populate all charts cleanly without an open browser tab.
function calcDewPoint(t, rh) {
  if (!Number.isFinite(t) || !Number.isFinite(rh) || t <= -237.7 || rh <= 0 || rh > 100) return null;
  const alpha = (17.27 * t) / (237.7 + t) + Math.log(rh / 100);
  const denom = 17.27 - alpha;
  if (Math.abs(denom) < 1e-6) return null;
  const dp = (237.7 * alpha) / denom;
  return Number.isFinite(dp) ? dp : null;
}

function calcAbsHumidity(t, rh) {
  if (!Number.isFinite(t) || !Number.isFinite(rh) || t <= -237.7 || rh <= 0 || rh > 100) return null;
  const sat = 6.112 * Math.exp((17.27 * t) / (237.7 + t));
  const ah = 216.7 * (sat * rh / 100) / (273.15 + t);
  return Number.isFinite(ah) ? ah : null;
}

function calcFeelsLike(t, rh, windMs) {
  if (!Number.isFinite(t)) return null;
  if (Number.isFinite(windMs) && t <= 10 && windMs * 3.6 > 4.8) {
    const p = Math.pow(windMs * 3.6, 0.16);
    const chill = 13.12 + 0.6215 * t - 11.37 * p + 0.3965 * t * p;
    if (Number.isFinite(chill)) return chill;
  }
  if (Number.isFinite(rh) && t >= 27 && rh >= 40) {
    const f = t * 9 / 5 + 32;
    let hi = 0.5 * (f + 61 + (f - 68) * 1.2 + rh * 0.094);
    hi = (hi + f) * 0.5;
    if (hi >= 80) {
      hi = -42.379 + 2.04901523 * f + 10.14333127 * rh - 0.22475541 * f * rh
        - 0.00683783 * f * f - 0.05481717 * rh * rh + 0.00122874 * f * f * rh
        + 0.00085282 * f * rh * rh - 0.00000199 * f * f * rh * rh;
      if (rh > 85 && f >= 80 && f <= 87) hi += ((rh - 85) / 10) * ((87 - f) / 5);
    }
    const c = (hi - 32) * 5 / 9;
    if (Number.isFinite(c)) return c;
  }
  return t;
}

function enrichDeviceSample(pt) {
  const t = Number.isFinite(pt.temperature) ? pt.temperature : null;
  const rh = Number.isFinite(pt.humidity) ? pt.humidity : null;
  const ws = Number.isFinite(pt.wind_speed) ? pt.wind_speed : (Number.isFinite(pt.windSpeed) ? pt.windSpeed : null);
  const wg = Number.isFinite(pt.wind_gust) ? pt.wind_gust : (Number.isFinite(pt.windGust) ? pt.windGust : null);
  const dp = Number.isFinite(pt.dewPoint) ? pt.dewPoint : calcDewPoint(t, rh);
  const ah = Number.isFinite(pt.absoluteHumidity) ? pt.absoluteHumidity : calcAbsHumidity(t, rh);
  const fl = Number.isFinite(pt.feelsLike) ? pt.feelsLike : calcFeelsLike(t, rh, ws);
  return {
    time: pt.time,
    temperature: t,
    humidity: rh,
    dewPoint: dp,
    absoluteHumidity: ah,
    dewPointSpread: t !== null && dp !== null ? t - dp : null,
    feelsLike: fl,
    windSpeed: ws,
    windGust: wg,
    rain: Number.isFinite(pt.rain) ? pt.rain : null,
    pressure: Number.isFinite(pt.pressure) ? pt.pressure : null,
    pressureRelative: Number.isFinite(pt.pressure_relative) ? pt.pressure_relative
      : (Number.isFinite(pt.pressureRelative) ? pt.pressureRelative : null),
    rssi: Number.isFinite(pt.rssi) ? pt.rssi : null
  };
}

const formatNumber = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d) : "—";
const formatSigned = (v, d = 1) => Number.isFinite(v) ? `${v > 0 ? "+" : ""}${v.toFixed(d)}` : "—";
const formatInteger = v => Number.isFinite(v) ? Math.round(v).toLocaleString() : "—";

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

function formatAxisTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatRecordTime(ts) {
  if (!Number.isFinite(ts)) return "";
  return new Date(ts).toLocaleString([], {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false
  });
}

function formatUptime(seconds) {
  if (!Number.isFinite(seconds)) return "—";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function windCardinal(deg) {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

function uvCategory(v) {
  if (!Number.isFinite(v)) return { label: "—", tone: "" };
  if (v < 3) return { label: "Low", tone: "good" };
  if (v < 6) return { label: "Moderate", tone: "warn" };
  if (v < 8) return { label: "High", tone: "warn" };
  if (v < 11) return { label: "Very high", tone: "bad" };
  return { label: "Extreme", tone: "bad" };
}

function pressureTendencyInfo(v) {
  if (!Number.isFinite(v)) return { label: "Waiting", tone: "" };
  if (v >= PRESSURE_TENDENCY_STEP_HPA) return { label: "Rising", tone: "info" };
  if (v <= -PRESSURE_TENDENCY_STEP_HPA) return { label: "Falling", tone: "warn" };
  return { label: "Steady", tone: "good" };
}

function signalQuality(v) {
  if (!Number.isFinite(v)) return { label: "—", tone: "" };
  if (v >= -55) return { label: "Excellent", tone: "good" };
  if (v >= -67) return { label: "Good", tone: "good" };
  if (v >= -75) return { label: "Fair", tone: "" };
  if (v >= -85) return { label: "Weak", tone: "warn" };
  return { label: "Very weak", tone: "bad" };
}

function lightLevel(v) {
  if (!Number.isFinite(v)) return "—";
  if (v < 10) return "Dark";
  if (v < 1000) return "Dim / twilight";
  if (v < 10000) return "Overcast / shade";
  return "Bright daylight";
}

function dewSpreadHint(v) {
  if (!Number.isFinite(v)) return "";
  if (v <= 2) return "Condensation risk";
  if (v <= 5) return "Humid air";
  return "Dry margin";
}

/* ------------------------------------------------------------------ */
/* Preferences & Receiver Flash Sync (/api/bresser/prefs)             */
/* ------------------------------------------------------------------ */

function prefsDefaults() {
  return { version: 1, theme: "dark", range: 60 * 60 * 1000, density: "default", hidden: [] };
}

function loadPrefs() {
  const out = prefsDefaults();
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return out;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return out;
    if (p.theme === "dark" || p.theme === "light" || p.theme === "auto") out.theme = p.theme;
    if (Number.isFinite(p.range)) out.range = p.range;
    if (p.density === "compact") out.density = "compact";
    if (Array.isArray(p.hidden)) out.hidden = p.hidden.filter(s => typeof s === "string");
  } catch {
    return prefsDefaults();
  }
  return out;
}

const prefs = loadPrefs();

function savePrefs() {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch { /* ignore */ }
  syncSettingsToEsp();
}

function syncSettingsToEsp() {
  if (MOCKUP) return;
  if (espSyncTimer) clearTimeout(espSyncTimer);
  espSyncTimer = setTimeout(() => {
    espSyncTimer = null;
    fetch("/api/bresser/prefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefs })
    }).catch(() => {});
  }, 750);
}

async function fetchServerSettings() {
  if (MOCKUP) return;
  try {
    const res = await fetch("/api/bresser/prefs", { cache: "no-store" });
    if (!res.ok) return;
    const payload = await res.json();
    if (!payload || typeof payload !== "object" || !payload.prefs) return;
    const p = payload.prefs;
    if (p.theme === "dark" || p.theme === "light" || p.theme === "auto") prefs.theme = p.theme;
    if (Number.isFinite(p.range)) prefs.range = p.range;
    prefs.density = p.density === "compact" ? "compact" : "default";
    if (Array.isArray(p.hidden)) prefs.hidden = p.hidden.filter(s => typeof s === "string");
    try { localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
    applyPrefs();
    syncSettingsControls();
    queueRender();
  } catch { /* offline or first boot */ }
}

function resolvedTheme() {
  if (prefs.theme === "auto") return themeQuery && themeQuery.matches ? "light" : "dark";
  return prefs.theme;
}

function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
  refreshPalette();
  markChartsDirty();
  const toggle = byId("themeToggle");
  if (toggle) toggle.textContent = resolvedTheme() === "light" ? "🌙" : "☀️";
  drawInstrumentMotion();
  queueRender();
}

function applyPrefs() {
  selectedRange = Number.isFinite(prefs.range) ? prefs.range : 60 * 60 * 1000;
  document.body.classList.toggle("compact", prefs.density === "compact");
  for (const item of HIDEABLES) {
    const el = document.querySelector(item.selector);
    if (el) el.hidden = prefs.hidden.includes(item.selector);
  }
  document.querySelectorAll("[data-range]").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.range) === selectedRange);
  });
  applyTheme();
}

/* ------------------------------------------------------------------ */
/* Browser History, SSE Stream & Device API                           */
/* ------------------------------------------------------------------ */

function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return parsed.filter(pt => pt && Number.isFinite(pt.time) && pt.time >= cutoff).slice(-MAX_POINTS);
  } catch {
    return [];
  }
}

function saveHistory() {
  if (MOCKUP) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(history)); } catch { /* ignore */ }
}

function applyPayload(payload) {
  if (!payload || typeof payload.id !== "string" || !ENTITY_IDS.has(payload.id)) return;
  const now = Date.now();
  const prev = state.get(payload.id) || {};
  state.set(payload.id, { ...prev, ...payload, receivedAt: now });
  lastDataAt = now;
  lastSseActivityAt = now;
  if (WEATHER_ENTITY_IDS.has(payload.id) && Number.isFinite(payloadNumber(payload))) weatherDirty = true;
  if (payload.id === ENTITY.frames) recordFrame(payload);
  scheduleSample();
  queueRender();
}

function recordFrame(payload) {
  const value = payloadNumber(payload);
  if (!Number.isFinite(value) || lastFrameCounter === value) return;
  const prev = frameEvents[frameEvents.length - 1];
  if (prev && value < prev.value) frameEvents.length = 0;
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
  if (frame === lastSampleFrame || !weatherDirty) {
    weatherDirty = false;
    return;
  }
  const point = {
    time: Date.now(),
    frame,
    temperature: numberFor("temperature"),
    humidity: numberFor("humidity"),
    dewPoint: numberFor("dewPoint"),
    absoluteHumidity: numberFor("absoluteHumidity"),
    dewPointSpread: numberFor("dewPointSpread"),
    feelsLike: numberFor("feelsLike"),
    windSpeed: numberFor("windSpeed"),
    windGust: numberFor("windGust"),
    windDirection: numberFor("windDirection"),
    rain: numberFor("rain"),
    uv: numberFor("uv"),
    illuminance: numberFor("illuminance"),
    pressure: numberFor("pressure"),
    pressureRelative: numberFor("pressureRelative"),
    rssi: numberFor("rssi"),
    frameLoss: numberFor("frameLoss")
  };
  const weatherKeys = ["temperature", "humidity", "dewPoint", "windSpeed", "windGust", "rain", "uv", "illuminance"];
  weatherDirty = false;
  if (!weatherKeys.some(k => Number.isFinite(point[k]))) return;
  lastSampleFrame = frame;
  history.push(point);
  if (history.length > MAX_POINTS) history.splice(0, history.length - MAX_POINTS);

  // Also append live points onto the XIAO raw series so 15m/1h charts stay live between 60s polls
  if (deviceRawHistory.length > 0) {
    deviceRawHistory.push(enrichDeviceSample(point));
    if (deviceRawHistory.length > 400) deviceRawHistory.splice(0, deviceRawHistory.length - 400);
  }
  markChartsDirty();
  saveHistory();
  queueRender();
}

function setConnection(mode, text) {
  if (mode === connectionMode && text === connectionText) return;
  connectionMode = mode;
  connectionText = text;
  updateHeartbeat();
}

function reconnectEvents() {
  if (MOCKUP) return;
  if (eventSource) {
    try { eventSource.close(); } catch { /* ignore */ }
    eventSource = null;
  }
  setConnection("wait", "Reconnecting");
  connectEvents();
}

function connectEvents() {
  if (MOCKUP) {
    setConnection("live", "Mockup");
    return;
  }
  if (!("EventSource" in window)) {
    setConnection("wait", "Polling");
    pollAll();
    return;
  }
  if (eventSource) {
    try { eventSource.close(); } catch { /* ignore */ }
  }
  lastSseActivityAt = Date.now();
  eventSource = new EventSource("/events");
  eventSource.onopen = () => {
    lastSseActivityAt = Date.now();
    setConnection("live", "Live");
  };
  eventSource.onerror = () => setConnection("wait", "Reconnecting");
  eventSource.addEventListener("ping", event => {
    lastSseActivityAt = Date.now();
    try {
      const cfg = JSON.parse(event.data);
      if (Number.isFinite(cfg.uptime)) receiverUptime = cfg.uptime;
      if (cfg.title) document.title = `${cfg.title} · Weather`;
    } catch { return; }
    setConnection("live", "Live");
    queueRender();
  });
  eventSource.addEventListener("state", event => {
    lastSseActivityAt = Date.now();
    try {
      applyPayload(JSON.parse(event.data));
      setConnection("live", "Live");
    } catch { return; }
  });
}

async function pollAll() {
  if (MOCKUP || polling) return;
  polling = true;
  try {
    for (const id of ENTITY_IDS) {
      if (eventSource && eventSource.readyState === EventSource.OPEN) break;
      const path = id.split("/").map(encodeURIComponent).join("/");
      try {
        const res = await fetch(`/${path}?detail=all`, { cache: "no-store" });
        if (res.ok) applyPayload(await res.json());
      } catch { continue; }
    }
    if (state.size > 0 && (!eventSource || eventSource.readyState !== EventSource.OPEN)) {
      setConnection("wait", "Polling");
    }
  } finally {
    polling = false;
  }
}

async function fetchDeviceHistory() {
  if (deviceHistoryLoading) return;
  deviceHistoryLoading = true;
  try {
    let data;
    if (MOCKUP) {
      data = window.BRESSER_DASHBOARD_MOCKUP_DEVICE_HISTORY__;
    } else {
      const res = await fetch("/api/bresser/history?limit=288", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    }
    if (!data || !Array.isArray(data.samples)) throw new Error("Invalid history response");
    deviceHistory = data.samples.filter(pt => pt && Number.isFinite(pt.time)).map(enrichDeviceSample);
    deviceRecords = data.records && typeof data.records === "object" ? data.records : {};
    deviceWindDirection = data.wind_direction_5m && Array.isArray(data.wind_direction_5m.bins)
      ? data.wind_direction_5m
      : { samples: 0, coverage_s: 0, bins: Array(16).fill(0) };

    // Sequentially fetch XIAO raw ring buffer for 15m/1h charts so ESP32 heap allocations never overlap
    if (!MOCKUP && selectedRange > 0) {
      const rawLimit = selectedRange <= 900000 ? 100 : 320;
      try {
        const rawRes = await fetch(`/api/bresser/history?resolution=raw&limit=${rawLimit}`, { cache: "no-store" });
        if (rawRes.ok) {
          const rawData = await rawRes.json();
          if (rawData && Array.isArray(rawData.samples)) {
            deviceRawHistory = rawData.samples.filter(pt => pt && Number.isFinite(pt.time)).map(enrichDeviceSample);
          }
        }
      } catch { /* keep prior raw buffer if fetch hiccups */ }
    }
    deviceHistoryError = "";
    markChartsDirty();
  } catch (err) {
    deviceHistoryError = String(err && err.message ? err.message : err);
  } finally {
    deviceHistoryLoading = false;
    drawInstrumentMotion();
    queueRender();
  }
}

async function refreshEntity(id) {
  if (MOCKUP) return;
  const path = id.split("/").map(encodeURIComponent).join("/");
  const res = await fetch(`/${path}?detail=all`, { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  applyPayload(await res.json());
}

async function postEntity(path) {
  const res = await fetch(path, { method: "POST", cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

function frameRate() {
  if (MOCKUP) return 4.9;
  const cutoff = Date.now() - 5 * 60 * 1000;
  const recent = frameEvents.filter(e => e.time >= cutoff);
  if (recent.length < 2) return null;
  const mins = (recent[recent.length - 1].time - recent[0].time) / 60000;
  const count = recent[recent.length - 1].value - recent[0].value;
  return mins > 0 && count >= 0 ? count / mins : null;
}

function rainSessionDelta() {
  const pts = history.filter(pt => Number.isFinite(pt.rain));
  if (pts.length < 2) return null;
  const d = pts[pts.length - 1].rain - pts[0].rain;
  return d >= 0 ? d : null;
}

/* ------------------------------------------------------------------ */
/* Live Render & Instruments                                          */
/* ------------------------------------------------------------------ */

function queueRender() {
  if (renderTimer !== null) return;
  renderTimer = setTimeout(() => {
    renderTimer = null;
    render();
  }, 120);
}

function render() {
  const temperature = numberFor("temperature");
  const humidity = numberFor("humidity");
  const dewPoint = numberFor("dewPoint");
  const absHumidity = numberFor("absoluteHumidity");
  const dewSpread = numberFor("dewPointSpread");
  const feelsLike = numberFor("feelsLike");
  const windChill = numberFor("windChill");
  const heatIndex = numberFor("heatIndex");

  const windSpeed = numberFor("windSpeed");
  const windGust = numberFor("windGust");
  const windDirection = numberFor("windDirection");
  const windForce = numberFor("windForce");
  const windAverage = numberFor("windAverage");
  const windGustMax = numberFor("windGustMax");
  const windDirAvg = numberFor("windDirectionAverage");
  const gustFactor = numberFor("windGustFactor");

  const pressure = numberFor("pressure");
  const pressureRel = numberFor("pressureRelative");
  const pressureOffset = numberFor("pressureOffset");
  const pressureRate = numberFor("pressureRate");
  const pressureTendency = numberFor("pressureTendency");
  const pressureStale = boolFor("pressureStale");
  const stormWatch = boolFor("stormWatch");

  const rain = numberFor("rain");
  const rainRate5m = numberFor("rainRate5m");
  const rainRate10m = numberFor("rainRate10m");
  const rainRate1h = numberFor("rainRate1h");
  const rainTotal1h = numberFor("rainTotal1h");
  const rainEvent = numberFor("rainEventTotal");
  const rainReset = numberFor("rainTotalSinceReset");
  const rainActive = boolFor("rainActive");

  const uv = numberFor("uv");
  const illuminance = numberFor("illuminance");
  const rssi = numberFor("rssi");
  const frameLoss = numberFor("frameLoss");
  const online = boolFor("online");
  const batteryLow = boolFor("batteryLow");
  const linkStale = boolFor("linkStale");
  const linkOffline = boolFor("linkOffline");

  // Card 1: Temperature & Moisture
  setText("heroTemperature", formatNumber(temperature, 1));
  const feelsExtra = Number.isFinite(windChill)
    ? ` · Wind chill ${formatNumber(windChill, 1)}°`
    : Number.isFinite(heatIndex) ? ` · Heat index ${formatNumber(heatIndex, 1)}°` : "";
  setText("heroFeelsLike", Number.isFinite(feelsLike) ? `Feels like ${formatNumber(feelsLike, 1)} °C${feelsExtra}` : "Waiting for sensor");
  setText("heroHumidity", Number.isFinite(humidity) ? `${formatNumber(humidity, 0)}%` : "—");
  setText("heroDewPoint", Number.isFinite(dewPoint) ? `${formatNumber(dewPoint, 1)} °C` : "—");
  setText("heroDewPointSpread", Number.isFinite(dewSpread) ? `${formatNumber(dewSpread, 1)} °C` : "—");
  setText("heroDewPointHint", dewSpreadHint(dewSpread));
  setText("heroAbsoluteHumidity", Number.isFinite(absHumidity) ? `${formatNumber(absHumidity, 2)} g/m³` : "—");

  // Card 2: Wind
  const dirValid = Number.isFinite(windDirection);
  const dirNorm = dirValid ? ((windDirection % 360) + 360) % 360 : 0;
  setText("heroWindDirection", dirValid ? windCardinal(dirNorm) : "—");
  setText("heroWindDegrees", dirValid ? `${formatNumber(dirNorm, 0)}°` : "—");
  setStatus("heroWindForce", Number.isFinite(windForce) ? `Bft ${formatNumber(windForce, 0)}` : "Bft —",
    Number.isFinite(windForce) && windForce >= 6 ? "warn" : "");
  setText("windMean10m", Number.isFinite(windAverage) ? `${formatNumber(windAverage, 1)} m/s` : "—");
  setText("windGustMax10m", Number.isFinite(windGustMax) ? `${formatNumber(windGustMax, 1)} m/s` : "—");
  setText("windGustFactor", formatNumber(gustFactor, 2));
  setText("windDirMean10m", Number.isFinite(windDirAvg) ? `${windCardinal(windDirAvg)} (${formatNumber(windDirAvg, 0)}°)` : "—");
  setText("windRoseMeta", deviceWindDirection.samples > 0
    ? `5m rose · ${deviceWindDirection.samples} samples (${Number(deviceWindDirection.coverage_s) || 0}s)`
    : "5m wind rose awaiting samples");

  // Card 3: Barometer
  const tend = pressureTendencyInfo(pressureTendency);
  setText("heroPressure", formatNumber(pressureRel, 1));
  setStatus("pressureTendencyBadge", tend.label, tend.tone);
  setText("heroPressureTendency", Number.isFinite(pressureTendency)
    ? `${formatSigned(pressureTendency, 1)} hPa / 3h · ${formatSigned(pressureRate, 2)} hPa/h`
    : "Needs 2h of pressure history");
  const pBar = byId("pressureTrendBar");
  if (pBar) {
    if (!Number.isFinite(pressureTendency)) {
      pBar.style.width = "0%";
      pBar.style.left = "50%";
      pBar.style.background = "";
    } else {
      const pct = Math.max(0, Math.min(50, Math.abs(pressureTendency) / 6 * 50));
      pBar.style.width = `${pct}%`;
      pBar.style.left = pressureTendency >= 0 ? "50%" : `${50 - pct}%`;
      pBar.style.background = pressureTendency <= -PRESSURE_TENDENCY_STEP_HPA
        ? "var(--orange)"
        : pressureTendency >= PRESSURE_TENDENCY_STEP_HPA ? "var(--cyan)" : "var(--muted)";
    }
  }
  setText("heroPressureAbsolute", Number.isFinite(pressure) ? `${formatNumber(pressure, 1)} hPa` : "—");
  setText("heroPressureOffset", `${formatSigned(pressureOffset, 1)} hPa`);
  setStatus("heroStormWatch", stormWatch === null ? "—" : stormWatch ? "Active" : "Clear",
    stormWatch === null ? "" : stormWatch ? "bad" : "good");
  setStatus("pressureSourceState", pressureStale === null ? "—" : pressureStale ? "Stale" : "Fresh",
    pressureStale === null ? "" : pressureStale ? "warn" : "good");
  const forecastText = textFor("weatherForecast");
  const forecastSrc = textFor("forecastSource");
  setText("heroForecast", forecastText && forecastText !== "" ? forecastText : "Calibrating");
  setText("heroForecastSource", forecastSrc && forecastSrc !== "" ? `· ${forecastSrc}` : "");
  const offsetInput = byId("pressureOffsetInput");
  if (offsetInput && document.activeElement !== offsetInput && Number.isFinite(pressureOffset)) {
    offsetInput.value = pressureOffset.toFixed(1);
  }

  // Card 4: Precipitation
  setText("heroRainRate", formatNumber(rainRate5m, 2));
  setStatus("heroRainState", rainActive === null ? "—" : rainActive ? "Raining" : "Dry",
    rainActive === null ? "" : rainActive ? "info" : "good");
  setText("heroRainTotal1h", Number.isFinite(rainTotal1h) ? `${formatNumber(rainTotal1h, 2)} mm` : "—");
  setText("heroRainEvent", Number.isFinite(rainEvent) ? `${formatNumber(rainEvent, 2)} mm` : "—");
  setText("rainRate10m", Number.isFinite(rainRate10m) ? `${formatNumber(rainRate10m, 2)} mm/h` : "—");
  setText("rainRate1h", Number.isFinite(rainRate1h) ? `${formatNumber(rainRate1h, 2)} mm/h` : "—");
  setText("rainSinceReset", Number.isFinite(rainReset) ? `${formatNumber(rainReset, 2)} mm` : "—");
  setText("rainStationTotal", Number.isFinite(rain) ? `${formatNumber(rain, 1)} mm` : "—");
  const sessionRain = rainSessionDelta();
  setText("rainSessionDelta", sessionRain !== null ? `${formatSigned(sessionRain, 2)} mm` : "—");

  // Card 5: UV & Light
  const uvInfo = uvCategory(uv);
  setText("uvPanelValue", formatNumber(uv, 1));
  setStatus("uvBadge", uvInfo.label, uvInfo.tone);
  setText("illuminanceValue", Number.isFinite(illuminance) ? `${formatInteger(illuminance)} lx` : "—");
  setText("illuminanceFoot", lightLevel(illuminance));

  // Card 6: Records
  renderRecords();

  // Station Health Strip
  setStatus("onlineState", online === null ? "—" : online ? "Online" : "Offline",
    online === null ? "" : online ? "good" : "bad");
  setStatus("batteryState", batteryLow === null ? "—" : batteryLow ? "Low" : "OK",
    batteryLow === null ? "" : batteryLow ? "warn" : "good");
  const sig = signalQuality(rssi);
  setStatus("signalSummary", Number.isFinite(rssi) ? `${formatNumber(rssi, 0)} dBm (${sig.label})` : "—", sig.tone);
  const linkText = linkOffline === true ? "Offline 15m" : linkStale === true ? "Stale 45s" : linkStale === null ? "—" : "Receiving";
  const linkTone = linkOffline === true ? "bad" : linkStale === true ? "warn" : linkStale === null ? "" : "good";
  setStatus("linkState", Number.isFinite(frameLoss) && !linkOffline ? `${linkText} · ${formatNumber(frameLoss, 0)}% loss` : linkText, linkTone);
  const lastSeenRaw = textFor("lastSeen");
  const lastSeenEl = byId("lastSeenState");
  if (lastSeenEl) {
    const parsed = Date.parse(lastSeenRaw);
    if (Number.isFinite(parsed)) {
      lastSeenEl.textContent = formatTime(parsed);
      lastSeenEl.title = lastSeenRaw;
    } else {
      lastSeenEl.textContent = lastSeenRaw;
      lastSeenEl.removeAttribute("title");
    }
  }
  setText("transmitterState", textFor("transmitter"));

  // Chart header live values
  setText("climateNow", `${formatNumber(temperature, 1)}° · DP ${formatNumber(dewPoint, 1)}°`);
  setText("windNow", `${formatNumber(windSpeed, 1)} / ${formatNumber(windGust, 1)} m/s`);
  setText("humidityNow", `${formatNumber(humidity, 0)}%`);
  setText("pressureNow", `${formatNumber(pressureRel, 1)} hPa · ${tend.label}`);
  setText("rainHistoryNow", `${formatNumber(rainRate5m, 2)} mm/h`);
  setText("moistureNow", `${formatNumber(absHumidity, 2)} g/m³ · ${formatNumber(dewSpread, 1)}°`);
  setText("rfNow", `${formatNumber(rssi, 0)} dBm · ${formatNumber(frameLoss, 1)}% loss`);
  setText("historyFooterNote", deviceHistoryError
    ? `XIAO history error: ${deviceHistoryError}`
    : `XIAO buffers: ${deviceRawHistory.length} raw frames · ${deviceHistory.length} × 5m buckets`);

  renderAlerts({
    temperature, windGust, uv, online, batteryLow, linkStale, linkOffline, pressureStale,
    plausibilityWarning: boolFor("plausibilityWarning"),
    plausibilityIssues: textFor("plausibilityIssues"),
    pressureFallingFast: boolFor("pressureFallingFast"),
    stormWatch, rainActive, windLull: boolFor("windLull"),
    fogRisk: boolFor("fogRisk"), frostRisk: boolFor("frostRisk")
  });
  renderDiagnostics();
  applyInstrumentStates();
  setInstrumentTargets(windDirection, windSpeed, windGust, uv, rssi);
  if (chartsDirty) renderCharts();
}

function renderRecords() {
  const container = byId("recordsList");
  if (!container) return;
  const defs = [
    ["temperature_min", "Temp min", " °C", 1],
    ["temperature_max", "Temp max", " °C", 1],
    ["humidity_min", "Humidity min", "%", 0],
    ["humidity_max", "Humidity max", "%", 0],
    ["wind_gust_max", "Peak gust", " m/s", 1],
    ["pressure_min", "Pressure min", " hPa", 1],
    ["pressure_max", "Pressure max", " hPa", 1],
    ["uv_max", "Peak UV", " UVI", 1]
  ];
  container.replaceChildren();
  let count = 0;
  for (const [key, label, unit, dec] of defs) {
    const rec = deviceRecords[key];
    if (!rec || !Number.isFinite(rec.value)) continue;
    count++;
    const row = document.createElement("div");
    row.className = "record-row";
    const name = document.createElement("span");
    name.textContent = label;
    const val = document.createElement("strong");
    val.textContent = `${formatNumber(rec.value, dec)}${unit}`;
    const time = document.createElement("small");
    time.textContent = formatRecordTime(rec.time);
    row.append(name, val, time);
    container.appendChild(row);
  }
  if (count === 0) {
    const empty = document.createElement("p");
    empty.className = "records-empty";
    empty.textContent = "Extremes appear once the receiver logs valid weather frames.";
    container.appendChild(empty);
  }
}

function renderAlerts(v) {
  const banner = byId("alertsBanner");
  const container = byId("alertsList");
  if (!banner || !container) return;
  const alerts = [];
  if (v.online === false) alerts.push(["danger", "Outdoor sensor is offline — check RF reception and batteries."]);
  if (v.batteryLow === true) alerts.push(["warning", "Outdoor sensor battery is low."]);
  if (v.linkOffline === true) alerts.push(["danger", "No decoded 7-in-1 frames for 15+ minutes."]);
  else if (v.linkStale === true) alerts.push(["warning", "Decoded 7-in-1 frames stale (>45 s)."]);
  if (v.plausibilityWarning === true) alerts.push(["warning", `Plausibility flag: ${v.plausibilityIssues}.`]);
  if (v.pressureStale === true) alerts.push(["warning", "Pressure MQTT feed is stale — tendency & storm watch paused."]);
  if (v.stormWatch === true) alerts.push(["danger", "Storm watch: falling pressure confirmed by strong gusts or rain."]);
  else if (v.pressureFallingFast === true) alerts.push(["warning", "Pressure falling rapidly (≥3 hPa / 3h)."]);
  if (v.rainActive === true) alerts.push(["info", "Rain event active."]);
  if (v.windLull === true) alerts.push(["info", "Wind lull detected relative to 5-min mean."]);
  if (v.fogRisk === true) alerts.push(["info", "Fog or condensation risk — low dew spread in calm air."]);
  if (v.frostRisk === true) alerts.push(["warning", "Radiation frost risk — rapid cooling toward freezing."]);
  if (Number.isFinite(v.temperature) && v.temperature <= 2) alerts.push(["info", "Frost risk — temperature at or below 2 °C."]);
  if (Number.isFinite(v.windGust) && v.windGust >= 10.8) alerts.push(["warning", "Strong gusts (Beaufort 6+)."]);
  if (Number.isFinite(v.uv) && v.uv >= 6) alerts.push(["warning", `High UV exposure (${uvCategory(v.uv).label.toLowerCase()}).`]);

  banner.hidden = alerts.length === 0;
  container.replaceChildren();
  for (const [tone, msg] of alerts) {
    const el = document.createElement("div");
    el.className = `alert ${tone}`;
    el.textContent = msg;
    container.appendChild(el);
  }
}

function renderDiagnostics() {
  const rate = frameRate();
  setText("diagnosticFrames", formatInteger(numberFor("frames")));
  setText("diagnosticDecoded", formatInteger(numberFor("decodedFrames")));
  setText("diagnosticRate", Number.isFinite(rate) ? `${formatNumber(rate, 1)} /min` : "—");
  setText("diagnosticRssi", Number.isFinite(numberFor("rssi")) ? `${formatNumber(numberFor("rssi"), 0)} dBm` : "—");
  const rssiAvg = numberFor("rssiAverage");
  const rssiMin = numberFor("rssiMinimum");
  setText("diagnosticRssiAvgMin", Number.isFinite(rssiAvg) || Number.isFinite(rssiMin)
    ? `${formatNumber(rssiAvg, 1)} / ${formatNumber(rssiMin, 1)} dBm` : "—");
  setText("diagnosticLoss", Number.isFinite(numberFor("frameLoss")) ? `${formatNumber(numberFor("frameLoss"), 1)}%` : "—");
  setText("diagnosticFrameInterval", Number.isFinite(numberFor("frameInterval")) ? `${formatNumber(numberFor("frameInterval"), 1)} s` : "—");
  setText("diagnosticJitter", Number.isFinite(numberFor("frameJitter")) ? `${formatNumber(numberFor("frameJitter"), 2)} s` : "—");
  setText("diagnosticUptime", formatUptime(receiverUptime));
  setText("diagnosticTransmitterStatus", textFor("transmitterStatus"));
  setText("diagnosticLastSeen", textFor("lastSeen"));
  setText("diagnosticUnknown", textFor("unknownDevices"));
  const startup = boolFor("startup");
  setText("diagnosticStartup", startup === null ? "—" : startup ? "ON (recent boot)" : "OFF");
  setText("diagnosticPlausibility", textFor("plausibilityIssues"));
  setText("diagnosticCloudCover", boolFor("cloudCoverStale") ? "Stale / —" : (Number.isFinite(numberFor("cloudCover")) ? `${formatNumber(numberFor("cloudCover"), 0)}%` : "—"));
  const engine = textFor("forecastSource");
  setText("diagnosticForecastEngine", engine && engine !== "" ? engine : "—");
  setText("diagnosticHistory", `${formatInteger(numberFor("historyRaw"))} raw · ${formatInteger(numberFor("historyAggregate"))} × 5m`);
  setText("rawFrame", textFor("rawFrame"));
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

function updateHeartbeat() {
  const dot = byId("connectionDot");
  if (!dot) return;
  const offline = boolFor("linkOffline") === true || boolFor("online") === false;
  const linkStale = boolFor("linkStale") === true;
  if (!Number.isFinite(lastFrameAt)) {
    setText("connectionText", offline ? "Offline" : connectionText || "Connecting");
    setText("heartbeatAge", lastDataAt ? formatTime(lastDataAt) : "—");
    dot.className = `live-dot ${offline ? "offline" : linkStale ? "stale" : connectionMode || ""}`;
    return;
  }
  const age = Math.max(0, Date.now() - lastFrameAt);
  const stale = linkStale || age > 45000;
  setText("connectionText", offline ? "Offline" : stale ? "Stale" : connectionText || "Live");
  setText("heartbeatAge", age < 60000
    ? `${(age / 1000).toFixed(1)}s`
    : `${Math.floor(age / 60000)}m ${Math.floor((age % 60000) / 1000)}s`);
  dot.className = `live-dot ${offline ? "offline" : stale ? "stale" : "live"}`;
  updateHeartbeatPulse();
}

function updateHeartbeatPulse() {
  const dot = byId("connectionDot");
  if (!dot) return;
  if (!Number.isFinite(lastFrameAt) || prefersReducedMotion()) {
    dot.style.opacity = "";
    dot.style.transform = "";
    return;
  }
  const age = Math.max(0, Date.now() - lastFrameAt);
  if (age >= 650) {
    dot.style.opacity = "";
    dot.style.transform = "";
    return;
  }
  const strength = 1 - age / 650;
  dot.style.opacity = String(0.55 + strength * 0.45);
  dot.style.transform = `scale(${1 + strength * 0.55})`;
}

function startHeartbeatClock() {
  if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(() => {
    if (document.visibilityState === "hidden") return;
    updateHeartbeat();
    // Watchdog: ESPHome sends SSE ping every 15s; if silent >45s on a visible tab, force-reconnect
    if (!MOCKUP && lastSseActivityAt && Date.now() - lastSseActivityAt > 45000) {
      reconnectEvents();
    }
  }, prefersReducedMotion() ? 1000 : 250);
  updateHeartbeat();
}

/* ------------------------------------------------------------------ */
/* Instrument Animations & Canvases                                   */
/* ------------------------------------------------------------------ */

const prefersReducedMotion = () => reducedMotionQuery ? reducedMotionQuery.matches : false;

function requestInstrumentFrame(cb) {
  return typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame(cb)
    : setTimeout(() => cb(Date.now()), 16);
}

function setInstrumentTargets(direction, speed, gust, uv, rssi) {
  const m = instrumentMotion;
  const windValid = Number.isFinite(direction) || Number.isFinite(speed) || Number.isFinite(gust);
  const norm = Number.isFinite(direction) ? ((direction % 360) + 360) % 360 : 0;
  if (!m.initialized) {
    m.direction = m.targetDirection = norm;
    m.speed = Number.isFinite(speed) ? speed : 0;
    m.gust = Number.isFinite(gust) ? gust : 0;
    m.uv = Number.isFinite(uv) ? uv : 0;
    m.rssi = Number.isFinite(rssi) ? rssi : -100;
    m.initialized = true;
  } else if (Number.isFinite(direction)) {
    const cur = ((m.targetDirection % 360) + 360) % 360;
    m.targetDirection += ((norm - cur + 540) % 360) - 180;
  }
  m.targetSpeed = Number.isFinite(speed) ? speed : 0;
  m.targetGust = Number.isFinite(gust) ? gust : 0;
  m.targetUv = Number.isFinite(uv) ? uv : 0;
  m.targetRssi = Number.isFinite(rssi) ? rssi : -100;
  m.windValid = windValid;
  m.uvValid = Number.isFinite(uv);
  m.rssiValid = Number.isFinite(rssi);
  m.settled = false;
  scheduleInstrumentAnimation();
}

function settleInstrumentMotion() {
  const m = instrumentMotion;
  m.direction = m.targetDirection;
  m.speed = m.targetSpeed;
  m.gust = m.targetGust;
  m.uv = m.targetUv;
  m.rssi = m.targetRssi;
  m.settled = true;
  drawInstrumentMotion();
}

function scheduleInstrumentAnimation() {
  if (!byId("windCompassCanvas") || document.visibilityState === "hidden") return;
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

function animateInstruments(ts) {
  instrumentAnimation = null;
  if (document.visibilityState === "hidden") return;
  const m = instrumentMotion;
  const elapsed = lastInstrumentAnimationTime === null ? 16 : Math.min(64, Math.max(1, ts - lastInstrumentAnimationTime));
  lastInstrumentAnimationTime = ts;
  const damp = prefersReducedMotion() ? 1 : 1 - Math.exp(-elapsed / 130);
  m.direction += (m.targetDirection - m.direction) * damp;
  m.speed += (m.targetSpeed - m.speed) * damp;
  m.gust += (m.targetGust - m.gust) * damp;
  m.uv += (m.targetUv - m.uv) * damp;
  m.rssi += (m.targetRssi - m.rssi) * damp;

  const settled = Math.abs(m.targetDirection - m.direction) < 0.02
    && Math.abs(m.targetSpeed - m.speed) < 0.005
    && Math.abs(m.targetGust - m.gust) < 0.005
    && Math.abs(m.targetUv - m.uv) < 0.005
    && Math.abs(m.targetRssi - m.rssi) < 0.01;
  const pulseActive = Number.isFinite(lastFrameAt) && Date.now() - lastFrameAt < 650 && !prefersReducedMotion();

  if (settled) {
    const redraw = !m.settled;
    m.direction = m.targetDirection;
    m.speed = m.targetSpeed;
    m.gust = m.targetGust;
    m.uv = m.targetUv;
    m.rssi = m.targetRssi;
    m.settled = true;
    if (redraw) drawInstrumentMotion();
  } else {
    m.settled = false;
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
  const m = instrumentMotion;
  const norm = ((m.direction % 360) + 360) % 360;
  setText("heroWindSpeed", formatNumber(m.speed, 1));
  setText("heroWindGust", formatNumber(m.gust, 1));
  drawWindInstrument(byId("windCompassCanvas"), norm, m.speed, m.gust, m.windValid, deviceWindDirection);
  drawLinearGauge(byId("uvGaugeChart"), m.uv, UV_GAUGE, m.uvValid);
  const diag = byId("diagnosticsDetails");
  if (diag && diag.open) {
    drawLinearGauge(byId("rssiGaugeChart"), m.rssi, RSSI_GAUGE, m.rssiValid);
  }
}

function prepareCanvas(canvas) {
  if (!canvas || canvas.clientWidth === 0) return null;
  const width = Math.max(1, Math.round(canvas.clientWidth));
  const height = Number(canvas.dataset.height) || Math.round(canvas.clientHeight) || 210;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.round(width * ratio);
  const ph = Math.round(height * ratio);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  if (canvas.style.height !== `${height}px`) canvas.style.height = `${height}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 1;
  return { ctx, width, height };
}

function strokeLine(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function drawWindInstrument(canvas, direction, speed, gust, valid, histogram) {
  const prep = prepareCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;
  const cx = width / 2;
  const cy = height / 2;
  const r = Math.max(28, Math.min(width * 0.36, height * 0.36));

  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.line;
  for (const scale of COMPASS_RINGS) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let deg = 0; deg < 360; deg += 15) {
    const major = deg % 90 === 0;
    const med = deg % 45 === 0;
    const a = (deg - 90) * Math.PI / 180;
    const inner = r - (major ? 7 : med ? 5 : 3);
    ctx.strokeStyle = major ? palette.muted : palette.lineStrong;
    ctx.lineWidth = major ? 1.4 : 1;
    strokeLine(ctx, cx + Math.cos(a) * inner, cy + Math.sin(a) * inner, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }

  const bins = histogram && Array.isArray(histogram.bins) && histogram.bins.length === 16
    ? histogram.bins : EMPTY_WIND_BINS;
  const samples = Number(histogram && histogram.samples) || 0;
  if (samples > 0) {
    const maxBin = Math.max(...bins, 1);
    const curBin = valid ? Math.floor((((direction % 360) + 360) % 360 + 11.25) / 22.5) % 16 : -1;
    for (let i = 0; i < 16; i++) {
      const count = Number(bins[i]) || 0;
      if (count <= 0) continue;
      const a = (i * 22.5 - 90) * Math.PI / 180;
      const inner = r * 0.16;
      const outer = inner + (r * 0.72 - inner) * (count / maxBin);
      ctx.beginPath();
      ctx.strokeStyle = i === curBin ? palette.cyan : palette.ice;
      ctx.globalAlpha = i === curBin ? 0.55 : 0.22;
      ctx.lineWidth = Math.max(5, r * 0.13);
      ctx.lineCap = "butt";
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "600 10px SFMono-Regular, ui-monospace, Consolas, monospace";
  ctx.fillStyle = palette.muted;
  for (const [label, deg] of CARDINAL_LABELS) {
    const a = (deg - 90) * Math.PI / 180;
    ctx.fillText(label, cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12));
  }

  if (valid) {
    if (speed > 0.05) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = palette.cyan;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.86, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.5 * Math.min(1, speed / 20));
      ctx.stroke();
    }
    if (gust > 0.05) {
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = palette.amber;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.94, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.5 * Math.min(1, gust / 20));
      ctx.stroke();
    }

    const a = (direction - 90) * Math.PI / 180;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const tipX = cx + cos * r * 0.68;
    const tipY = cy + sin * r * 0.68;
    ctx.strokeStyle = palette.cyan;
    ctx.lineWidth = 2;
    strokeLine(ctx, cx - cos * 10, cy - sin * 10, tipX, tipY);

    ctx.fillStyle = palette.cyan;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX + Math.cos(a + Math.PI * 0.82) * 9, tipY + Math.sin(a + Math.PI * 0.82) * 9);
    ctx.lineTo(tipX + Math.cos(a - Math.PI * 0.82) * 9, tipY + Math.sin(a - Math.PI * 0.82) * 9);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = palette.cyan;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = palette.faint;
    ctx.font = "10px SFMono-Regular, ui-monospace, Consolas, monospace";
    ctx.fillText("NO WIND DATA", cx, cy);
  }
}

function drawLinearGauge(canvas, value, config, valid) {
  const prep = prepareCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;
  const gaugeColor = palette[config.colorKey] || palette.amber;
  const left = 14;
  const right = width - 14;
  const baseline = height - 22;
  const isUv = config === UV_GAUGE;
  const divisions = isUv ? 12 : 6;

  ctx.font = "10px SFMono-Regular, ui-monospace, Consolas, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = palette.muted;
  ctx.fillText(config.label, left, 12);
  ctx.textAlign = "right";
  ctx.fillStyle = valid ? gaugeColor : palette.faint;
  ctx.fillText(valid ? `${value.toFixed(1)} ${config.unit}` : `— ${config.unit}`, right, 12);

  const barY = baseline - 5;
  const barH = 5;
  const segments = isUv
    ? [[0, 3 / 12, palette.emerald], [3 / 12, 6 / 12, palette.amber], [6 / 12, 8 / 12, palette.orange], [8 / 12, 1, palette.crimson]]
    : [[0, 0.35, palette.crimson], [0.35, 0.58, palette.amber], [0.58, 1, palette.emerald]];
  for (const [s, e, color] of segments) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(left + s * (right - left), barY, (e - s) * (right - left), barH);
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i <= divisions; i++) {
    const ratio = i / divisions;
    const px = left + ratio * (right - left);
    const major = i % (isUv ? 3 : 1) === 0;
    ctx.strokeStyle = major ? palette.lineStrong : palette.line;
    ctx.lineWidth = 1;
    strokeLine(ctx, px, barY - (major ? 4 : 2), px, baseline);
    if (major) {
      ctx.fillStyle = palette.faint;
      ctx.textAlign = i === 0 ? "left" : i === divisions ? "right" : "center";
      ctx.textBaseline = "top";
      ctx.fillText(String(Math.round(config.minimum + ratio * (config.maximum - config.minimum))), px, baseline + 5);
    }
  }

  if (valid) {
    const ratio = Math.max(0, Math.min(1, (value - config.minimum) / (config.maximum - config.minimum)));
    const px = left + ratio * (right - left);
    ctx.strokeStyle = gaugeColor;
    ctx.lineWidth = 2;
    strokeLine(ctx, px, 22, px, baseline);
    ctx.fillStyle = gaugeColor;
    ctx.beginPath();
    ctx.moveTo(px, barY - 2);
    ctx.lineTo(px - 4.5, barY - 9);
    ctx.lineTo(px + 4.5, barY - 9);
    ctx.closePath();
    ctx.fill();
  }
}

/* ------------------------------------------------------------------ */
/* Trend Charts (Nice-Number Y-Scales & XIAO-Backed Continuity)       */
/* ------------------------------------------------------------------ */

function niceStepAtOrAbove(raw) {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = Math.pow(10, exp);
  const f = raw / base;
  if (f <= 1) return 1 * base;
  if (f <= 2) return 2 * base;
  if (f <= 2.5) return 2.5 * base;
  if (f <= 5) return 5 * base;
  return 10 * base;
}

function decimalsForStep(step) {
  if (!Number.isFinite(step) || step <= 0) return 1;
  const r = Math.round(step * 1000) / 1000;
  if (Math.abs(r - Math.round(r)) < 1e-6) return 0;
  if (Math.abs(r * 10 - Math.round(r * 10)) < 1e-6) return 1;
  return 2;
}

function niceScale(dataMin, dataMax, lim = {}) {
  const floor = Number.isFinite(lim.floor) ? lim.floor : -Infinity;
  const ceiling = Number.isFinite(lim.ceiling) ? lim.ceiling : Infinity;
  const minSpan = lim.minSpan || 1;
  const dataSpan = Math.max(0, dataMax - dataMin);
  const targetSpan = Math.max(minSpan, dataSpan * 1.28);
  let step = niceStepAtOrAbove(targetSpan / 4);
  const mid = (dataMin + dataMax) / 2;

  for (let attempt = 0; attempt < 4; attempt++) {
    let lo = Math.round((mid - 2 * step) / step) * step;
    let hi = lo + 4 * step;
    if (lo > dataMin) {
      lo = Math.floor(dataMin / step) * step;
      hi = lo + 4 * step;
    }
    if (hi < dataMax) {
      hi = Math.ceil(dataMax / step) * step;
      lo = hi - 4 * step;
    }
    if (lo < floor) {
      lo = floor;
      hi = lo + 4 * step;
    }
    if (hi > ceiling) {
      hi = ceiling;
      lo = Math.max(floor, hi - 4 * step);
    }
    const margin = dataSpan > 0 ? step * 0.08 : 0;
    const fitsLow = lo <= dataMin - (lo > floor ? margin : 0);
    const fitsHigh = hi >= dataMax + (hi < ceiling ? margin : 0);
    if ((fitsLow && fitsHigh) || (lo === floor && hi === ceiling)) {
      return { min: lo, max: hi, step, decimals: decimalsForStep(step) };
    }
    step = niceStepAtOrAbove(step * 1.15);
  }
  const lo = Math.max(floor, Math.floor(dataMin / step) * step);
  const hi = Math.min(ceiling, lo + 4 * step);
  return { min: lo, max: hi, step: (hi - lo) / 4, decimals: decimalsForStep((hi - lo) / 4) };
}

function drawEmptyChart(canvas, message) {
  const prep = prepareCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;
  ctx.fillStyle = palette.faint;
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(message, width / 2, height / 2);
}

function drawChart(canvas, series, options, defaultSource = history) {
  if (!canvas || canvas.clientWidth === 0) return;
  const cutoff = selectedRange === 0 ? 0 : Date.now() - selectedRange;

  const seriesPoints = series.map(s => {
    const src = s.points || defaultSource;
    return src.filter(pt => pt && pt.time >= cutoff && Number.isFinite(pt[s.key]));
  });
  const anyPoints = seriesPoints.some(arr => arr.length > 0);
  if (!anyPoints) {
    const anySource = series.some(s => (s.points || defaultSource).length > 0);
    drawEmptyChart(canvas, anySource ? "No samples in this window" : options.empty);
    return;
  }

  const prep = prepareCanvas(canvas);
  if (!prep) return;
  const { ctx, width, height } = prep;

  const left = 48;
  const right = width - (options.rightUnit ? 48 : 16);
  const top = 24;
  const bottom = height - 28;

  let minTime = Infinity, maxTime = -Infinity;
  for (const pts of seriesPoints) {
    for (const pt of pts) {
      if (pt.time < minTime) minTime = pt.time;
      if (pt.time > maxTime) maxTime = pt.time;
    }
  }
  if (selectedRange > 0) {
    maxTime = Math.max(Date.now(), maxTime);
    minTime = maxTime - selectedRange;
  }
  if (minTime === maxTime) {
    minTime -= 30000;
    maxTime += 30000;
  }

  let minV = Infinity, maxV = -Infinity;
  let rMinV = Infinity, rMaxV = -Infinity;
  series.forEach((s, idx) => {
    for (const pt of seriesPoints[idx]) {
      const v = pt[s.key];
      if (s.axis === "right") {
        if (v < rMinV) rMinV = v;
        if (v > rMaxV) rMaxV = v;
      } else {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
  });
  const hasLeft = Number.isFinite(minV) && Number.isFinite(maxV);
  const hasRight = Number.isFinite(rMinV) && Number.isFinite(rMaxV);
  if (!hasLeft && !hasRight) {
    drawEmptyChart(canvas, options.empty);
    return;
  }
  if (!hasLeft) { minV = rMinV; maxV = rMaxV; }
  if (!hasRight) { rMinV = minV; rMaxV = maxV; }

  const rawMin = minV;
  const rawMax = maxV;
  const leftScale = niceScale(minV, maxV, { floor: options.minFloor, ceiling: options.maxCeiling, minSpan: options.minSpan });
  const rightScale = niceScale(rMinV, rMaxV, { floor: options.rightMinFloor, ceiling: options.rightMaxCeiling, minSpan: options.rightMinSpan });

  const x = t => left + (t - minTime) / (maxTime - minTime) * (right - left);
  const y = (v, axis = "left") => {
    const sc = axis === "right" ? rightScale : leftScale;
    return bottom - (v - sc.min) / (sc.max - sc.min) * (bottom - top);
  };

  // Grid & exact Y-axis labels
  ctx.font = "10px SFMono-Regular, ui-monospace, Consolas, monospace";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= 4; i++) {
    const ratio = i / 4;
    const ly = top + ratio * (bottom - top);
    ctx.strokeStyle = i === 4 ? palette.lineStrong : palette.gridMinor;
    ctx.lineWidth = 1;
    strokeLine(ctx, left, ly, right, ly);

    ctx.fillStyle = palette.faint;
    ctx.textAlign = "right";
    const lv = leftScale.max - ratio * (leftScale.max - leftScale.min);
    ctx.fillText(lv.toFixed(leftScale.decimals), left - 7, ly);
    if (options.rightUnit && hasRight) {
      ctx.textAlign = "left";
      const rv = rightScale.max - ratio * (rightScale.max - rightScale.min);
      ctx.fillText(rv.toFixed(rightScale.decimals), right + 7, ly);
    }
  }
  for (let i = 0; i <= 4; i++) {
    const lx = left + (i / 4) * (right - left);
    ctx.strokeStyle = i === 0 ? palette.line : palette.gridMinor;
    strokeLine(ctx, lx, top, lx, bottom);
  }

  ctx.fillStyle = palette.muted;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(options.unit, 4, 10);
  if (options.rightUnit) {
    ctx.textAlign = "right";
    ctx.fillText(options.rightUnit, width - 4, 10);
  }

  const leftSeries = series.filter(s => s.axis !== "right");
  if (leftSeries.length === 1 && rawMax > rawMin && options.type !== "bar") {
    const dec = Math.max(leftScale.decimals, rawMax - rawMin < 2 ? 1 : 0);
    ctx.fillStyle = palette.faint;
    ctx.textAlign = "right";
    ctx.fillText(`min ${rawMin.toFixed(dec)} · max ${rawMax.toFixed(dec)}`, right, 10);
  }

  ctx.textBaseline = "top";
  ctx.fillStyle = palette.faint;
  for (let i = 0; i <= 2; i++) {
    const ratio = i / 2;
    ctx.textAlign = i === 0 ? "left" : i === 2 ? "right" : "center";
    ctx.fillText(formatAxisTime(minTime + ratio * (maxTime - minTime)), left + ratio * (right - left), bottom + 8);
  }

  // Clipped data layer
  const endDots = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, right - left, bottom - top);
  ctx.clip();

  if (options.type === "bar") {
    const pts = seriesPoints[0];
    const barW = Math.max(5, Math.min(20, (300000 / (maxTime - minTime)) * (right - left) * 0.72));
    const zeroY = y(Math.max(0, leftScale.min), "left");
    ctx.fillStyle = series[0].color;
    ctx.globalAlpha = 0.82;
    for (const pt of pts) {
      const v = pt[series[0].key];
      if (!Number.isFinite(v) || v <= 0) continue;
      const px = x(pt.time);
      const py = y(v, series[0].axis);
      ctx.fillRect(px - barW / 2, Math.min(zeroY, py), barW, Math.max(2, Math.abs(zeroY - py)));
    }
    ctx.globalAlpha = 1;
  } else {
    series.forEach((s, idx) => {
      const pts = seriesPoints[idx];
      if (pts.length === 0) return;
      const gapMs = s.gapMs || options.gapMs || 90000;
      const segments = [];
      let seg = [];
      let prevTime = null;
      for (const pt of pts) {
        if (prevTime !== null && pt.time - prevTime > gapMs && seg.length) {
          segments.push(seg);
          seg = [];
        }
        seg.push([x(pt.time), y(pt[s.key], s.axis)]);
        prevTime = pt.time;
      }
      if (seg.length) segments.push(seg);

      if (series.length === 1) {
        ctx.fillStyle = s.color;
        ctx.globalAlpha = 0.1;
        for (const chunk of segments) {
          if (chunk.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(chunk[0][0], bottom);
          for (const [px, py] of chunk) ctx.lineTo(px, py);
          ctx.lineTo(chunk[chunk.length - 1][0], bottom);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (s.dash) ctx.setLineDash(s.dash);
      for (const chunk of segments) {
        if (chunk.length === 1) {
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(chunk[0][0], chunk[0][1], 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          chunk.forEach(([px, py], i) => i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py));
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      const lastSeg = segments[segments.length - 1];
      if (lastSeg && lastSeg.length) {
        const [lx, ly] = lastSeg[lastSeg.length - 1];
        endDots.push([lx, ly, s.color]);
      }
    });
  }
  ctx.restore();

  // Draw end dots unclipped so the latest point at the right edge is never sliced in half
  for (const [lx, ly, color] of endDots) {
    if (lx < left - 1 || lx > right + 1 || ly < top - 1 || ly > bottom + 1) continue;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function activeTrendSource() {
  if (selectedRange === 0) {
    return {
      points: deviceHistory.length > 0 ? deviceHistory : history,
      gapMs: deviceHistory.length > 0 ? 600000 : 120000
    };
  }
  if (deviceRawHistory.length > 0) {
    return { points: deviceRawHistory, gapMs: 90000 };
  }
  if (deviceHistory.length > 0) {
    return { points: deviceHistory, gapMs: 600000 };
  }
  return { points: history, gapMs: 90000 };
}

function renderCharts() {
  const { points, gapMs } = activeTrendSource();

  drawChart(byId("climateChart"), [
    { key: "temperature", color: palette.cyan },
    { key: "feelsLike", color: palette.emerald, dash: [2, 3], width: 1.6 },
    { key: "dewPoint", color: palette.violet, dash: [5, 3] }
  ], { unit: "°C", empty: "Waiting for temperature samples", minSpan: 2, gapMs }, points);

  drawChart(byId("windChart"), [
    { key: "windSpeed", color: palette.cyan },
    { key: "windGust", color: palette.amber }
  ], { unit: "m/s", empty: "Waiting for wind samples", minFloor: 0, minSpan: 2, gapMs }, points);

  drawChart(byId("humidityChart"), [
    { key: "humidity", color: palette.emerald }
  ], { unit: "%", empty: "Waiting for humidity samples", minFloor: 0, maxCeiling: 100, minSpan: 8, gapMs }, points);

  const pressurePts = selectedRange > 0 && deviceRawHistory.some(p => Number.isFinite(p.pressureRelative))
    ? { pts: deviceRawHistory, gap: 180000 }
    : { pts: deviceHistory, gap: 600000 };
  drawChart(byId("pressureChart"), [
    { key: "pressureRelative", color: palette.cyan },
    { key: "pressure", color: palette.violet, dash: [5, 3] }
  ], { unit: "hPa", empty: "Waiting for XIAO pressure history", minSpan: 4, gapMs: pressurePts.gap }, pressurePts.pts);

  drawChart(byId("rainHistoryChart"), [
    { key: "rain", color: palette.cyan }
  ], { unit: "mm / 5m", empty: "Waiting for XIAO 5m rain buckets", type: "bar", minFloor: 0, minSpan: 1, gapMs: 600000 }, deviceHistory);

  drawChart(byId("moistureChart"), [
    { key: "absoluteHumidity", color: palette.cyan },
    { key: "dewPointSpread", color: palette.violet, axis: "right", dash: [5, 3] }
  ], { unit: "g/m³", rightUnit: "°C", empty: "Waiting for moisture samples", minFloor: 0, minSpan: 1, rightMinFloor: 0, rightMinSpan: 2, gapMs }, points);

  const diag = byId("diagnosticsDetails");
  if (diag && diag.open) {
    drawChart(byId("rfChart"), [
      { key: "rssi", color: palette.emerald, points, gapMs },
      { key: "frameLoss", color: palette.orange, axis: "right", points: history, gapMs: 90000 }
    ], { unit: "dBm", rightUnit: "%", empty: "Waiting for RF samples", minSpan: 8, rightMinFloor: 0, rightMaxCeiling: 100, rightMinSpan: 4 }, points);
  }
  chartsDirty = false;
}

/* ------------------------------------------------------------------ */
/* Settings Popover & Controls                                        */
/* ------------------------------------------------------------------ */

function syncSettingsControls() {
  document.querySelectorAll("[data-pref-theme]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.prefTheme === prefs.theme);
  });
  document.querySelectorAll("[data-pref-density]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.prefDensity === prefs.density);
  });
  document.querySelectorAll("[data-pref-range]").forEach(btn => {
    btn.classList.toggle("active", Number(btn.dataset.prefRange) === prefs.range);
  });
  document.querySelectorAll("[data-hide-selector]").forEach(cb => {
    cb.checked = !prefs.hidden.includes(cb.dataset.hideSelector);
  });
}

function setSettingsOpen(open, focusId = null) {
  const panel = byId("settingsPanel");
  const btn = byId("settingsToggle");
  if (!panel || !btn) return;
  panel.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (open) {
    syncSettingsControls();
    if (focusId) {
      const target = byId(focusId);
      if (target) setTimeout(() => target.focus(), 30);
    }
  }
}

function bindControls() {
  byId("themeToggle")?.addEventListener("click", () => {
    prefs.theme = resolvedTheme() === "light" ? "dark" : "light";
    savePrefs();
    applyTheme();
    syncSettingsControls();
  });

  byId("settingsToggle")?.addEventListener("click", () => {
    const panel = byId("settingsPanel");
    setSettingsOpen(panel ? panel.hidden : false);
  });
  byId("settingsClose")?.addEventListener("click", () => setSettingsOpen(false));
  byId("openCalibrateBtn")?.addEventListener("click", () => setSettingsOpen(true, "pressureOffsetInput"));

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") setSettingsOpen(false);
  });
  document.addEventListener("pointerdown", e => {
    const panel = byId("settingsPanel");
    const btn = byId("settingsToggle");
    const cal = byId("openCalibrateBtn");
    if (!panel || panel.hidden) return;
    if (panel.contains(e.target) || btn?.contains(e.target) || cal?.contains(e.target)) return;
    setSettingsOpen(false);
  });

  document.querySelectorAll("[data-pref-theme]").forEach(btn => {
    btn.addEventListener("click", () => {
      prefs.theme = btn.dataset.prefTheme;
      savePrefs();
      applyTheme();
      syncSettingsControls();
    });
  });

  document.querySelectorAll("[data-pref-density]").forEach(btn => {
    btn.addEventListener("click", () => {
      prefs.density = btn.dataset.prefDensity;
      savePrefs();
      applyPrefs();
      syncSettingsControls();
      markChartsDirty();
      queueRender();
    });
  });

  document.querySelectorAll("[data-pref-range]").forEach(btn => {
    btn.addEventListener("click", () => {
      prefs.range = Number(btn.dataset.prefRange);
      selectedRange = prefs.range;
      savePrefs();
      applyPrefs();
      syncSettingsControls();
      fetchDeviceHistory();
      markChartsDirty();
      queueRender();
    });
  });

  document.querySelectorAll("[data-hide-selector]").forEach(cb => {
    cb.addEventListener("change", () => {
      const sel = cb.dataset.hideSelector;
      if (cb.checked) prefs.hidden = prefs.hidden.filter(x => x !== sel);
      else if (!prefs.hidden.includes(sel)) prefs.hidden.push(sel);
      savePrefs();
      applyPrefs();
      markChartsDirty();
      queueRender();
    });
  });

  document.querySelectorAll("[data-range]").forEach(btn => {
    btn.addEventListener("click", () => {
      selectedRange = Number(btn.dataset.range);
      prefs.range = selectedRange;
      savePrefs();
      document.querySelectorAll("[data-range]").forEach(b => b.classList.toggle("active", b === btn));
      syncSettingsControls();
      fetchDeviceHistory();
      markChartsDirty();
      queueRender();
    });
  });

  byId("diagnosticsDetails")?.addEventListener("toggle", () => {
    if (byId("diagnosticsDetails")?.open) {
      markChartsDirty();
      drawInstrumentMotion();
      renderCharts();
    }
  });

  byId("pressureOffsetForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const input = byId("pressureOffsetInput");
    const button = byId("pressureOffsetApply");
    const raw = input ? String(input.value).trim() : "";
    const val = raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(val) || val < -100 || val > 100) {
      setText("controlStatus", "Offset must be between −100 and +100 hPa.");
      return;
    }
    if (button) button.disabled = true;
    try {
      if (MOCKUP) {
        applyPayload({ id: ENTITY.pressureOffset, value: val, state: `${val.toFixed(1)} hPa`, uom: "hPa" });
        const abs = numberFor("pressure");
        if (Number.isFinite(abs)) {
          applyPayload({ id: ENTITY.pressureRelative, value: abs + val, state: `${(abs + val).toFixed(1)} hPa`, uom: "hPa" });
        }
        setText("controlStatus", "Mockup only — no device changed.");
      } else {
        await postEntity(`/number/${encodeURIComponent("Pressure Offset")}/set?value=${encodeURIComponent(val.toFixed(1))}`);
        await refreshEntity(ENTITY.pressureOffset);
        await fetchDeviceHistory();
        setText("controlStatus", `Saved offset ${formatSigned(val, 1)} hPa to receiver.`);
      }
      queueRender();
    } catch (err) {
      setText("controlStatus", `Offset update failed: ${err?.message || err}`);
    } finally {
      if (button) button.disabled = false;
    }
  });

  byId("resetRecords")?.addEventListener("click", async () => {
    if (MOCKUP) {
      setText("controlStatus", "Mockup only — records unchanged.");
      return;
    }
    if (!window.confirm("Reset all weather min/max records and rain-since-reset on the receiver?")) return;
    const btn = byId("resetRecords");
    if (btn) btn.disabled = true;
    try {
      await postEntity(`/button/${encodeURIComponent("Reset Weather Records")}/press`);
      await fetchDeviceHistory();
      setText("controlStatus", "Receiver weather records cleared.");
    } catch (err) {
      setText("controlStatus", `Reset failed: ${err?.message || err}`);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  byId("clearHistory")?.addEventListener("click", () => {
    if (MOCKUP) {
      setText("controlStatus", "Mockup only — browser history unchanged.");
      return;
    }
    if (!window.confirm("Clear live trend history stored in this browser?")) return;
    history.length = 0;
    frameEvents.length = 0;
    weatherDirty = false;
    lastSampleFrame = null;
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    markChartsDirty();
    setText("controlStatus", "Browser history cleared.");
    queueRender();
  });
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                          */
/* ------------------------------------------------------------------ */

function bootstrap() {
  if (!document.querySelector('meta[name="viewport"]')) {
    const meta = document.createElement("meta");
    meta.name = "viewport";
    meta.content = "width=device-width, initial-scale=1";
    document.head.appendChild(meta);
  }
  document.querySelector("esp-app")?.remove();

  const root = document.createElement("main");
  root.className = "app-shell";
  root.innerHTML = `
    <header class="topbar">
      <div class="identity-block">
        <div class="title-row">
          <h1>Bresser <span>7-in-1</span></h1>
          <div class="live-pill" aria-live="polite">
            <span id="connectionDot" class="live-dot"></span>
            <strong id="connectionText">Connecting</strong>
            <span class="live-sep">·</span>
            <span id="heartbeatAge">—</span>
          </div>
        </div>
        <p class="subtitle">Local 868.3 MHz telemetry · XIAO ESP32-S3</p>
      </div>

      <div class="header-actions">
        <button id="themeToggle" class="icon-btn square" type="button" aria-label="Toggle light/dark theme" title="Toggle theme">☀️</button>
        <button id="settingsToggle" class="icon-btn" type="button" aria-expanded="false" aria-controls="settingsPanel" aria-label="Dashboard settings">
          <span aria-hidden="true">⚙</span><span class="btn-label">Settings</span>
        </button>

        <div id="settingsPanel" class="settings-panel" role="dialog" aria-label="Dashboard settings" hidden>
          <div class="settings-header">
            <h2>Settings</h2>
            <button id="settingsClose" class="settings-close" type="button" aria-label="Close settings">×</button>
          </div>

          <fieldset class="settings-group">
            <legend>Appearance</legend>
            <div class="segmented" role="group" aria-label="Theme">
              <button type="button" data-pref-theme="dark">Dark</button>
              <button type="button" data-pref-theme="light">Light</button>
              <button type="button" data-pref-theme="auto">Auto</button>
            </div>
            <span class="settings-row-label">Density</span>
            <div class="segmented" role="group" aria-label="Density">
              <button type="button" data-pref-density="default">Normal</button>
              <button type="button" data-pref-density="compact">Compact</button>
            </div>
          </fieldset>

          <fieldset class="settings-group">
            <legend>Default Chart Range</legend>
            <div class="segmented" role="group" aria-label="Default range">
              <button type="button" data-pref-range="900000">15 min</button>
              <button type="button" data-pref-range="3600000">1 hour</button>
              <button type="button" data-pref-range="0">All</button>
            </div>
          </fieldset>

          <fieldset class="settings-group">
            <legend>Visible Sections</legend>
            ${HIDEABLES.map(item => `
              <label class="settings-check">
                <input type="checkbox" data-hide-selector="${item.selector}" checked>
                <span>${item.label}</span>
              </label>
            `).join("")}
          </fieldset>

          <fieldset class="settings-group">
            <legend>Receiver Calibration &amp; Data</legend>
            <label class="settings-row-label" for="pressureOffsetInput">Sea-level pressure offset (hPa)</label>
            <form id="pressureOffsetForm" class="offset-form">
              <input id="pressureOffsetInput" type="number" min="-100" max="100" step="0.1" value="0.0" inputmode="decimal">
              <button id="pressureOffsetApply" type="submit">Apply</button>
            </form>
            <div class="settings-actions">
              <button id="resetRecords" class="danger-btn" type="button">Reset receiver records</button>
              <button id="clearHistory" class="danger-btn" type="button">Clear browser history</button>
            </div>
            <p id="controlStatus" class="control-status" aria-live="polite"></p>
          </fieldset>

          <p class="settings-note">Dashboard v${DASHBOARD_VERSION} · Preferences sync to receiver flash (<code>/api/bresser/prefs</code>) and browser cache.</p>
        </div>
      </div>
    </header>

    <section id="alertsBanner" class="alerts-banner" aria-label="Active weather alerts" hidden>
      <div id="alertsList" aria-live="polite"></div>
    </section>

    <section class="primary-grid" aria-label="Current weather">
      <article class="card" data-weather-instrument>
        <div class="card-head"><h2 class="card-title">Temperature &amp; Moisture</h2></div>
        <div class="big-readout temp"><strong id="heroTemperature">—</strong><span class="unit">°C</span></div>
        <p id="heroFeelsLike" class="primary-sub">Waiting for sensor</p>
        <div class="stat-grid">
          <div class="stat-tile"><span>Humidity</span><strong id="heroHumidity">—</strong></div>
          <div class="stat-tile"><span>Dew point</span><strong id="heroDewPoint">—</strong></div>
          <div class="stat-tile"><span>Dew spread</span><strong id="heroDewPointSpread">—</strong><small id="heroDewPointHint"></small></div>
          <div class="stat-tile"><span>Abs. humidity</span><strong id="heroAbsoluteHumidity">—</strong></div>
        </div>
      </article>

      <article class="card" data-weather-instrument>
        <div class="card-head">
          <h2 class="card-title">Wind</h2>
          <span id="heroWindForce" class="badge" data-base-class="badge">Bft —</span>
        </div>
        <div class="wind-layout">
          <div class="wind-canvas-wrap">
            <canvas id="windCompassCanvas" data-height="156" role="img" aria-label="Live wind compass and 5-minute wind rose"></canvas>
            <p id="windRoseMeta" class="wind-meta">5m rose awaiting samples</p>
          </div>
          <div class="wind-numbers">
            <div class="wind-pair">
              <div class="wind-box"><strong id="heroWindSpeed">—</strong><span>m/s avg</span></div>
              <div class="wind-box gust"><strong id="heroWindGust">—</strong><span>m/s gust</span></div>
            </div>
            <div class="wind-dir-line">
              <strong id="heroWindDirection">—</strong>
              <span id="heroWindDegrees">—</span>
            </div>
          </div>
        </div>
        <dl class="kv-list">
          <div><dt>10m average / max gust</dt><dd><span id="windMean10m">—</span> · <span id="windGustMax10m">—</span></dd></div>
          <div><dt>10m mean direction</dt><dd id="windDirMean10m">—</dd></div>
          <div><dt>Gust factor</dt><dd id="windGustFactor">—</dd></div>
        </dl>
      </article>

      <article class="card" data-pressure-instrument>
        <div class="card-head">
          <h2 class="card-title">Barometer</h2>
          <span id="pressureTendencyBadge" class="badge" data-base-class="badge">Waiting</span>
        </div>
        <div class="big-readout"><strong id="heroPressure">—</strong><span class="unit">hPa</span></div>
        <p id="heroPressureTendency" class="primary-sub">Needs 2h of pressure history</p>
        <div class="tendency-block">
          <div class="tendency-bar"><span id="pressureTrendBar"></span></div>
          <div class="tendency-scale"><span>−6 hPa</span><span>3h trend</span><span>+6 hPa</span></div>
        </div>
        <dl class="kv-list">
          <div><dt>Absolute / offset</dt><dd><span id="heroPressureAbsolute">—</span> (<span id="heroPressureOffset">—</span>) <button id="openCalibrateBtn" class="link-btn" type="button">Edit</button></dd></div>
          <div><dt>Storm watch</dt><dd id="heroStormWatch">—</dd></div>
          <div><dt>MQTT source</dt><dd id="pressureSourceState">—</dd></div>
          <div><dt>Forecast</dt><dd><span id="heroForecast">—</span> <span id="heroForecastSource" class="muted-suffix"></span></dd></div>
        </dl>
      </article>

      <article class="card" data-weather-instrument>
        <div class="card-head">
          <h2 class="card-title">Precipitation</h2>
          <span id="heroRainState" class="badge" data-base-class="badge">—</span>
        </div>
        <div class="big-readout rain"><strong id="heroRainRate">—</strong><span class="unit">mm/h</span></div>
        <p class="primary-sub">5-minute rolling rate</p>
        <dl class="kv-list">
          <div><dt>Past 1 hour / event</dt><dd><span id="heroRainTotal1h">—</span> · <span id="heroRainEvent">—</span></dd></div>
          <div><dt>10m / 1h rate</dt><dd><span id="rainRate10m">—</span> · <span id="rainRate1h">—</span></dd></div>
          <div><dt>Since reset / station total</dt><dd><span id="rainSinceReset">—</span> · <span id="rainStationTotal">—</span></dd></div>
          <div><dt>Browser session delta</dt><dd id="rainSessionDelta">—</dd></div>
        </dl>
      </article>

      <article class="card" data-weather-instrument>
        <div class="card-head">
          <h2 class="card-title">UV &amp; Light</h2>
          <span id="uvBadge" class="badge" data-base-class="badge">—</span>
        </div>
        <div class="big-readout uv"><strong id="uvPanelValue">—</strong><span class="unit">UVI</span></div>
        <canvas id="uvGaugeChart" class="gauge-canvas" data-height="84" role="img" aria-label="UV index scale 0 to 12"></canvas>
        <div class="light-row">
          <span class="light-label">Illuminance</span>
          <div>
            <strong id="illuminanceValue">—</strong>
            <small id="illuminanceFoot">—</small>
          </div>
        </div>
      </article>

      <article id="cardRecords" class="card">
        <div class="card-head">
          <h2 class="card-title">Records</h2>
          <span class="badge">Since reset</span>
        </div>
        <div id="recordsList" class="records-list"></div>
      </article>
    </section>

    <section id="sectionTrends" class="section-block" aria-label="Weather trends">
      <div class="section-bar">
        <h2>Trends</h2>
        <div class="range-pills" role="group" aria-label="Chart time range">
          <button type="button" data-range="900000">15m</button>
          <button type="button" data-range="3600000" class="active">1h</button>
          <button type="button" data-range="0">All</button>
        </div>
      </div>

      <div class="charts-grid">
        <article class="chart-card" data-weather-instrument>
          <div class="chart-head"><h3>Temperature &amp; Dew Point</h3><span id="climateNow" class="chart-now">—</span></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Temp</span>
            <span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--emerald)"></span>Feels like</span>
            <span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--violet)"></span>Dew point</span>
          </div>
          <canvas id="climateChart" data-height="210" role="img" aria-label="Temperature, feels like and dew point chart"></canvas>
        </article>

        <article class="chart-card" data-weather-instrument>
          <div class="chart-head"><h3>Wind Speed &amp; Gust</h3><span id="windNow" class="chart-now">—</span></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Average</span>
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--amber)"></span>Gust</span>
          </div>
          <canvas id="windChart" data-height="210" role="img" aria-label="Wind speed and gust chart"></canvas>
        </article>

        <article class="chart-card" data-weather-instrument>
          <div class="chart-head"><h3>Relative Humidity</h3><span id="humidityNow" class="chart-now">—</span></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--emerald)"></span>Humidity</span>
          </div>
          <canvas id="humidityChart" data-height="210" role="img" aria-label="Relative humidity chart"></canvas>
        </article>

        <article class="chart-card" data-pressure-instrument>
          <div class="chart-head"><h3>Pressure</h3><span id="pressureNow" class="chart-now">—</span></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Relative</span>
            <span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--violet)"></span>Absolute</span>
          </div>
          <canvas id="pressureChart" data-height="210" role="img" aria-label="Pressure history chart"></canvas>
        </article>

        <article class="chart-card" data-weather-instrument>
          <div class="chart-head"><h3>Rainfall · 5m</h3><span id="rainHistoryNow" class="chart-now">—</span></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Per 5m bucket</span>
          </div>
          <canvas id="rainHistoryChart" data-height="210" role="img" aria-label="5-minute rainfall bar chart"></canvas>
        </article>

        <article class="chart-card" data-weather-instrument>
          <div class="chart-head"><h3>Moisture &amp; Dew Spread</h3><span id="moistureNow" class="chart-now">—</span></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Abs. humidity</span>
            <span class="legend-item"><span class="legend-dot legend-dash" style="--legend: var(--violet)"></span>Dew spread</span>
          </div>
          <canvas id="moistureChart" data-height="210" role="img" aria-label="Absolute humidity and dew-point spread chart"></canvas>
        </article>
      </div>
      <p id="historyFooterNote" class="section-footnote">Loading XIAO history…</p>
    </section>

    <section id="sectionHealth" class="section-block" aria-label="Station health and diagnostics">
      <div class="health-strip" data-rf-instrument>
        <div class="health-cell"><span>Sensor</span><strong id="onlineState">—</strong></div>
        <div class="health-cell"><span>Battery</span><strong id="batteryState">—</strong></div>
        <div class="health-cell"><span>RF signal</span><strong id="signalSummary">—</strong></div>
        <div class="health-cell"><span>Decoded link</span><strong id="linkState">—</strong></div>
        <div class="health-cell"><span>Last seen</span><strong id="lastSeenState">—</strong></div>
        <div class="health-cell"><span>Transmitter</span><strong id="transmitterState">—</strong></div>
      </div>

      <details id="diagnosticsDetails" class="diagnostics-drawer">
        <summary>Receiver diagnostics &amp; RF telemetry</summary>
        <div class="diagnostics-body">
          <dl class="diagnostics-grid">
            <div><dt>Raw frames</dt><dd id="diagnosticFrames">—</dd></div>
            <div><dt>Decoded frames</dt><dd id="diagnosticDecoded">—</dd></div>
            <div><dt>Frame rate</dt><dd id="diagnosticRate">—</dd></div>
            <div><dt>Live RSSI</dt><dd id="diagnosticRssi">—</dd></div>
            <div><dt>RSSI avg / min 15m</dt><dd id="diagnosticRssiAvgMin">—</dd></div>
            <div><dt>Estimated loss</dt><dd id="diagnosticLoss">—</dd></div>
            <div><dt>Interval avg</dt><dd id="diagnosticFrameInterval">—</dd></div>
            <div><dt>Interval jitter</dt><dd id="diagnosticJitter">—</dd></div>
            <div><dt>Receiver uptime</dt><dd id="diagnosticUptime">—</dd></div>
            <div><dt>Transmitter</dt><dd id="diagnosticTransmitterStatus">—</dd></div>
            <div><dt>Last seen (raw)</dt><dd id="diagnosticLastSeen">—</dd></div>
            <div><dt>Unknown devices</dt><dd id="diagnosticUnknown">—</dd></div>
            <div><dt>Startup flag</dt><dd id="diagnosticStartup">—</dd></div>
            <div><dt>Plausibility</dt><dd id="diagnosticPlausibility">—</dd></div>
            <div><dt>XIAO buffers</dt><dd id="diagnosticHistory">—</dd></div>
            <div><dt>Cloud cover</dt><dd id="diagnosticCloudCover">—</dd></div>
            <div><dt>Forecast engine</dt><dd id="diagnosticForecastEngine">—</dd></div>
          </dl>

          <div class="rf-panel-grid">
            <div class="sub-card">
              <h3>Live RSSI Gauge</h3>
              <canvas id="rssiGaugeChart" class="gauge-canvas" data-height="78" role="img" aria-label="Receiver RSSI gauge"></canvas>
            </div>
            <div class="sub-card">
              <div class="chart-head"><h3>RF Signal &amp; Frame Loss</h3><span id="rfNow" class="chart-now">—</span></div>
              <div class="chart-legend">
                <span class="legend-item"><span class="legend-dot" style="--legend: var(--emerald)"></span>RSSI</span>
                <span class="legend-item"><span class="legend-dot" style="--legend: var(--orange)"></span>Loss %</span>
              </div>
              <canvas id="rfChart" data-height="170" role="img" aria-label="RF signal and frame loss chart"></canvas>
            </div>
          </div>

          <details class="raw-frame">
            <summary>Last raw 868 MHz frame</summary>
            <code id="rawFrame">—</code>
          </details>
        </div>
      </details>
    </section>

    <footer class="footer">
      <span>ESPHome · XIAO ESP32-S3 · <span id="dashboardVersion"></span></span>
      <span>Long-term history &amp; automations: openHAB</span>
    </footer>
  `;

  document.body.appendChild(root);
  document.title = MOCKUP ? `Bresser Weather · Mockup v${DASHBOARD_VERSION}` : `Bresser Weather · v${DASHBOARD_VERSION}`;
  document.documentElement.dataset.dashboardVersion = DASHBOARD_VERSION;
  setText("dashboardVersion", `v${DASHBOARD_VERSION}`);

  bindControls();
  applyPrefs();
  syncSettingsControls();
  startHeartbeatClock();
  fetchServerSettings();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      hiddenAt = Date.now();
      return;
    }
    const awayMs = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = null;
    const frameStale = lastFrameAt !== null && Date.now() - lastFrameAt > 25000;
    if (!MOCKUP && (awayMs > 15000 || frameStale || !eventSource || eventSource.readyState !== EventSource.OPEN)) {
      reconnectEvents();
      fetchDeviceHistory();
    }
    updateHeartbeat();
    queueRender();
    scheduleInstrumentAnimation();
  });

  const onMotionChange = () => { startHeartbeatClock(); scheduleInstrumentAnimation(); };
  reducedMotionQuery?.addEventListener?.("change", onMotionChange);
  themeQuery?.addEventListener?.("change", () => { if (prefs.theme === "auto") applyTheme(); });

  window.addEventListener("resize", () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      markChartsDirty();
      drawInstrumentMotion();
      renderCharts();
    }, 150);
  });

  if (MOCKUP) {
    receiverUptime = 2 * 86400 + 3 * 3600 + 24 * 60;
    for (const payload of window.BRESSER_DASHBOARD_MOCKUP_ENTITIES__ || []) applyPayload(payload);
    connectEvents();
    fetchDeviceHistory();
  } else {
    connectEvents();
    fetchDeviceHistory();
    setInterval(fetchDeviceHistory, 60000);
    setTimeout(() => { if (state.size === 0) pollAll(); }, 4000);
    setInterval(() => { if (!eventSource || eventSource.readyState !== EventSource.OPEN) pollAll(); }, 60000);
  }

  queueRender();
}

bootstrap();
