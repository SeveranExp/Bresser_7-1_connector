const MOCKUP = window.BRESSER_DASHBOARD_MOCKUP__ === true;
const DASHBOARD_VERSION = "4.1.0";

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
  if (v >= -75) return { label: "Fair",
