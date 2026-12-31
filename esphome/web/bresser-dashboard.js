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
  emerald: "--emerald", crimson: "--crimson", neutral: "--neutral"
});
const PALETTE_FALLBACK = Object.freeze({
  bg: "#0B0F14", surface: "#121820", raised: "#171F27", well: "#080C11",
  line: "#2A333D", lineStrong: "#3B4752", text: "#E7EDF2", muted: "#9AA8B5",
  faint: "#7F8D99", cyan: "#67D5E8", ice: "#A5E8F2", amber: "#F2B84B", orange: "#F08A4B",
  emerald: "#42D39A", crimson: "#FF5D6C", neutral: "#8B98A5"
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
    return;
  }
}

const prefs = loadPrefs();

function resolvedTheme() {
  if (prefs.theme === "auto") return themeQuery && themeQuery.matches ? "light" : "dark";
  return prefs.theme;
}

function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
  refreshPalette();
  queueRender();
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
  selectedRange = Number.isFinite(prefs.range) ? prefs.range : 60 * 60 * 1000;
  document.querySelectorAll("[data-range]").forEach(button => {
    button.classList.toggle("active", Number(button.dataset.range) === selectedRange);
  });
  document.body.classList.toggle("compact", prefs.density === "compact");
  applyHidden();
}

const UV_GAUGE = { minimum: 0, maximum: 12, unit: "UVI", color: palette.amber, label: "UV INDEX" };
const RSSI_GAUGE = { minimum: -100, maximum: -40, unit: "dBm", color: palette.emerald, label: "RSSI" };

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
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function formatAxisTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatRecordTime(timestamp) {
  if (!Number.isFinite(timestamp)) return "time unavailable";
  return new Date(timestamp).toLocaleString([], {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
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
    pollAll();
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
  setText("lastSeenState", textFor("lastSeen"));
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
    : Number.isFinite(heatIndex) ? `Heat index ${formatNumber(heatIndex, 1)} °C` : "Actual temperature in the valid fallback range";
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
    pressureBar.style.width = Number.isFinite(pressureTendency) ? `${Math.max(0, Math.min(100, (pressureTendency + 6) / 12 * 100))}%` : "0%";
    pressureBar.style.background = !Number.isFinite(pressureTendency) ? "" : pressureTendency <= -PRESSURE_TENDENCY_STEP_HPA
      ? "var(--orange)"
      : pressureTendency >= PRESSURE_TENDENCY_STEP_HPA
        ? "var(--cyan)"
        : "var(--muted)";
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
  drawChart(byId("climateChart"), [
    { key: "temperature", color: palette.cyan },
    { key: "feelsLike", color: palette.emerald },
    { key: "dewPoint", color: palette.ice }
  ], { unit: "°C", empty: "Waiting for temperature samples" });
  drawChart(byId("windChart"), [
    { key: "windSpeed", color: palette.cyan },
    { key: "windGust", color: palette.amber }
  ], { unit: "m/s", empty: "Waiting for wind samples" });
  drawChart(byId("humidityChart"), [
    { key: "humidity", color: palette.emerald }
  ], { unit: "%", empty: "Waiting for humidity samples" });
  drawChart(byId("moistureChart"), [
    { key: "absoluteHumidity", color: palette.cyan },
    { key: "dewPointSpread", color: palette.ice, axis: "right" }
  ], { unit: "g/m³", rightUnit: "°C", empty: "Waiting for moisture samples" });
  drawChart(byId("pressureChart"), [
    { key: "pressure", color: palette.cyan },
    { key: "pressure_relative", color: palette.ice }
  ], { unit: "hPa", empty: "Waiting for XIAO pressure aggregates" }, deviceHistory);
  drawChart(byId("rainHistoryChart"), [
    { key: "rain", color: palette.cyan }
  ], { unit: "mm / 5 min", empty: "Waiting for XIAO rain aggregates" }, deviceHistory);
  drawChart(byId("rfChart"), [
    { key: "rssi", color: palette.emerald },
    { key: "frameLoss", color: palette.orange, axis: "right" }
  ], { unit: "dBm", rightUnit: "%", empty: "Waiting for RF samples" });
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
  const marker = byId("uvMarker");
  if (marker) marker.style.left = `${valid ? Math.max(0, Math.min(100, uv / 12 * 100)) : 0}%`;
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
    setText("rainDelta", `${formatNumber(delta.value, 3)} mm accumulated across browser history`);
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
  context.fillStyle = valid ? config.color : palette.faint;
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
    context.strokeStyle = config.color;
    context.lineWidth = 2;
    strokeLine(context, x, 20, x, baseline - 10);
    context.fillStyle = config.color;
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
