const ENTITY = Object.freeze({
  temperature: "sensor/Temperature",
  humidity: "sensor/Humidity",
  dewPoint: "sensor/Dew Point",
  windSpeed: "sensor/Wind Speed",
  windGust: "sensor/Wind Gust",
  windDirection: "sensor/Wind Direction",
  windForce: "sensor/Wind Force",
  rain: "sensor/Rain",
  rainRate5m: "sensor/Rain Rate 5m",
  rainRate1h: "sensor/Rain Rate 1h",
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
  pressureStale: "binary_sensor/Pressure Input Stale",
  pressureFallingFast: "binary_sensor/Pressure Falling Fast",
  stormWatch: "binary_sensor/Storm Watch",
  lastSeen: "text_sensor/Last Seen",
  transmitter: "text_sensor/Transmitter ID",
  rawFrame: "text_sensor/Last Raw Frame",
  unknownDevices: "text_sensor/Unknown Bresser devices"
});

const ENTITY_IDS = new Set(Object.values(ENTITY));
const WEATHER_ENTITY_IDS = new Set([
  ENTITY.temperature,
  ENTITY.humidity,
  ENTITY.windSpeed,
  ENTITY.windGust,
  ENTITY.windDirection,
  ENTITY.rain,
  ENTITY.illuminance,
  ENTITY.uv,
  ENTITY.rssi
]);
const STORAGE_KEY = "bresser-weather-dashboard-history-v1";
const MAX_POINTS = 720;
const state = new Map();
const history = loadHistory();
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
let deviceHistoryError = "";
let deviceHistoryLoading = false;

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
  const previous = frameEvents[frameEvents.length - 1];
  if (previous && previous.value === value) return;
  if (previous && value < previous.value) frameEvents.length = 0;
  frameEvents.push({ time: Date.now(), value });
  if (frameEvents.length > 2000) frameEvents.splice(0, frameEvents.length - 2000);
}

function scheduleSample() {
  if (sampleTimer !== null) clearTimeout(sampleTimer);
  sampleTimer = setTimeout(() => {
    sampleTimer = null;
    sampleHistory();
  }, 400);
}

function sampleHistory() {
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
    windSpeed: numberFor("windSpeed"),
    windGust: numberFor("windGust"),
    windDirection: numberFor("windDirection"),
    windForce: numberFor("windForce"),
    rain: numberFor("rain"),
    uv: numberFor("uv"),
    illuminance: numberFor("illuminance"),
    rssi: numberFor("rssi"),
    rainRate: numberFor("rainRate5m"),
    rainEvent: numberFor("rainEventTotal"),
    windAverage: numberFor("windAverage"),
    windGustFactor: numberFor("windGustFactor"),
    pressure: numberFor("pressure"),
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
  if (polling) return;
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

function heatIndex(temperature, humidity) {
  if (!Number.isFinite(temperature) || !Number.isFinite(humidity) || temperature < 27 || humidity < 40) return null;
  const fahrenheit = temperature * 9 / 5 + 32;
  const r = humidity;
  const index = -42.379 + 2.04901523 * fahrenheit + 10.14333127 * r
    - 0.22475541 * fahrenheit * r - 0.00683783 * fahrenheit * fahrenheit
    - 0.05481717 * r * r + 0.00122874 * fahrenheit * fahrenheit * r
    + 0.00085282 * fahrenheit * r * r
    - 0.00000118 * fahrenheit * fahrenheit * r * r;
  return (index - 32) * 5 / 9;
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

function frameRate() {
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
    const response = await fetch("/api/bresser/history?limit=288", { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data || !Array.isArray(data.samples)) throw new Error("Invalid history response");
    deviceHistory = data.samples.filter(point => point && Number.isFinite(point.time));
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
  const rainRate1h = numberFor("rainRate1h");
  const rainEvent = numberFor("rainEventTotal");
  const windAverage = numberFor("windAverage");
  const windGustMax = numberFor("windGustMax");
  const gustFactor = numberFor("windGustFactor");
  const frameLoss = numberFor("frameLoss");
  const frameJitter = numberFor("frameJitter");
  const pressure = numberFor("pressure");
  const pressureRate = numberFor("pressureRate");
  const pressureTendency = numberFor("pressureTendency");
  const pressureStale = boolFor("pressureStale");
  const linkStale = boolFor("linkStale");
  const heat = heatIndex(temperature, humidity);

  setText("connectionLast", lastDataAt ? `Updated ${formatTime(lastDataAt)}` : "Waiting for the first frame");
  setStatus("onlineState", online === null ? "—" : online ? "Online" : "Offline", online === null ? "" : online ? "good" : "bad");
  setStatus("batteryState", batteryLow === null ? "—" : batteryLow ? "Low" : "OK", batteryLow === null ? "" : batteryLow ? "warn" : "good");
  setText("lastSeenState", textFor("lastSeen"));
  setText("transmitterState", textFor("transmitter"));

  setText("temperatureValue", formatNumber(temperature, 1));
  setText("temperatureUnit", unitFor("temperature", "°C"));
  setText("temperatureFoot", heat === null ? "Heat index shown in warm conditions" : `Heat index ≈ ${formatNumber(heat, 1)} °C`);
  setText("humidityValue", formatNumber(humidity, 0));
  setText("humidityUnit", unitFor("humidity", "%"));
  setText("dewPointValue", formatNumber(dewPoint, 1));
  setText("dewPointUnit", unitFor("dewPoint", "°C"));
  setText("windSpeedValue", formatNumber(windSpeed, 1));
  setText("windSpeedUnit", unitFor("windSpeed", "m/s"));
  setText("windSpeedFoot", Number.isFinite(windForce) ? `Beaufort ${formatNumber(windForce, 0)}` : "Average wind");
  setText("windGustValue", formatNumber(windGust, 1));
  setText("windGustUnit", unitFor("windGust", "m/s"));
  setText("windForceValue", formatNumber(windForce, 0));
  setText("rainValue", formatNumber(rain, 1));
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
  setStatus("linkState", linkStale === null ? "—" : linkStale ? "Stale" : "Receiving", linkStale === null ? "" : linkStale ? "bad" : "good");
  setText("rainRateValue", formatNumber(rainRate, 2));
  setText("rainRateUnit", unitFor("rainRate5m", "mm/h"));
  setText("rainRateFoot", Number.isFinite(rainRate1h) ? `1 h rate ${formatNumber(rainRate1h, 2)} mm/h` : "1 h rate needs five minutes of samples");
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
  setText("pressureTrendFoot", Number.isFinite(pressureTendency) ? `3 h tendency ${formatSigned(pressureTendency, 1)} hPa` : "3 h tendency needs fresh pressure history");
  setText("pressurePanelTendency", Number.isFinite(pressureTendency)
    ? `${formatSigned(pressureTendency, 1)} hPa over 3 h · ${formatSigned(pressureRate, 2)} hPa/h`
    : "Waiting for at least two hours of fresh MQTT pressure samples");
  const pressureBar = byId("pressureTrendBar");
  if (pressureBar) pressureBar.style.width = Number.isFinite(pressureTendency) ? `${Math.max(0, Math.min(100, (pressureTendency + 6) / 12 * 100))}%` : "0%";

  const signalPercent = Number.isFinite(rssi) ? Math.max(0, Math.min(100, (rssi + 100) / 60 * 100)) : 0;
  const signalBar = byId("signalBar");
  if (signalBar) signalBar.style.width = `${signalPercent}%`;

  renderCompass(windDirection, numberFor("windDirectionAverage"), numberFor("windGustFactor"));
  renderUv(uv);
  renderRain(rain, numberFor("rainRate5m"), numberFor("rainEventTotal"));
  renderDiagnostics();
  renderAlerts({ temperature, windGust, uv, online, batteryLow, linkStale, pressureStale,
    pressureFallingFast: boolFor("pressureFallingFast"), stormWatch: boolFor("stormWatch"),
    rainActive: boolFor("rainActive"), windLull: boolFor("windLull") });

  setText("climateNow", `${formatNumber(temperature, 1)} / ${formatNumber(dewPoint, 1)} °C`);
  setText("windNow", `${formatNumber(windSpeed, 1)} / ${formatNumber(windGust, 1)} m/s`);
  setText("humidityNow", `${formatNumber(humidity, 0)} %`);
  setText("pressureNow", `${formatNumber(pressure, 1)} hPa · ${formatSigned(pressureTendency, 1)} / 3 h`);
  setText("rainHistoryNow", `${formatNumber(rainRate, 2)} mm/h · event ${formatNumber(rainEvent, 1)} mm`);
  setText("deviceHistoryStatus", deviceHistoryError
    ? `XIAO history unavailable: ${deviceHistoryError}`
    : `${deviceHistory.length} five-minute aggregates stored on the XIAO`);
  setText("historyNote", history.length > 0
    ? `${history.length} samples in this browser · ${deviceHistory.length} XIAO aggregates · openHAB for long-term history`
    : `Charts begin with real samples · ${deviceHistory.length} XIAO aggregates · openHAB for long-term history`);
  drawChart(byId("climateChart"), [
    { key: "temperature", color: "#55d6e8" },
    { key: "dewPoint", color: "#c5a3ff" }
  ], { unit: "°C", empty: "Waiting for temperature samples" });
  drawChart(byId("windChart"), [
    { key: "windSpeed", color: "#75a7ff" },
    { key: "windGust", color: "#ffc66d" }
  ], { unit: "m/s", empty: "Waiting for wind samples" });
  drawChart(byId("humidityChart"), [
    { key: "humidity", color: "#72e0b1" }
  ], { unit: "%", empty: "Waiting for humidity samples" });
  drawChart(byId("pressureChart"), [
    { key: "pressure", color: "#c5a3ff" }
  ], { unit: "hPa", empty: "Waiting for XIAO pressure aggregates" }, deviceHistory);
  drawChart(byId("rainHistoryChart"), [
    { key: "rain", color: "#55d6e8" }
  ], { unit: "mm / 5 min", empty: "Waiting for XIAO rain aggregates" }, deviceHistory);
}

function renderCompass(direction, averageDirection, gustFactor) {
  const valid = Number.isFinite(direction);
  const normalized = valid ? ((direction % 360) + 360) % 360 : 0;
  setText("compassDirection", valid ? windCardinal(normalized) : "—");
  setText("compassDegrees", valid ? `${formatNumber(normalized, 0)}° · reported direction` : "Waiting for direction");
  setText("compassAverage", Number.isFinite(averageDirection)
    ? `10 min circular mean ${formatNumber(averageDirection, 0)}° · gust factor ${formatNumber(gustFactor, 2)}`
    : "10 min circular mean and gust factor need more samples");
  const arrow = byId("compassArrow");
  if (arrow) arrow.style.transform = `rotate(${normalized}deg)`;
}

function renderUv(uv) {
  const valid = Number.isFinite(uv);
  setText("uvPanelValue", formatNumber(uv, 1));
  const marker = byId("uvMarker");
  if (marker) marker.style.left = `${valid ? Math.max(0, Math.min(100, uv / 12 * 100)) : 0}%`;
  setText("uvCategory", valid ? `${uvCategory(uv)} exposure` : "Waiting for UV data");
}

function renderRain(rain, rate, eventTotal) {
  setText("rainPanelValue", formatNumber(rain, 1));
  setText("rainAnalytics", `${formatNumber(rate, 2)} mm/h over 5 min · event ${formatNumber(eventTotal, 1)} mm · ${boolFor("rainActive") ? "rain active" : "no active event"}`);
  setText("rainPanelUnit", unitFor("rain", "mm"));
  const delta = rainDelta();
  if (delta.reset) {
    setText("rainDelta", "Rain counter reset detected · openHAB handles long-term totals");
  } else if (Number.isFinite(delta.value)) {
    setText("rainDelta", `${formatNumber(delta.value, 1)} mm accumulated across browser history`);
  } else {
    setText("rainDelta", "Session delta appears after two rain samples");
  }
}

function renderDiagnostics() {
  const rate = frameRate();
  setText("diagnosticFrames", formatInteger(numberFor("frames")));
  setText("diagnosticRate", Number.isFinite(rate) ? `${formatNumber(rate, 1)} frames/min` : "—");
  setText("diagnosticRssi", Number.isFinite(numberFor("rssi")) ? `${formatNumber(numberFor("rssi"), 0)} dBm` : "—");
  setText("diagnosticUptime", formatUptime(receiverUptime));
  setText("diagnosticTransmitter", textFor("transmitter"));
  setText("diagnosticLastSeen", textFor("lastSeen"));
  setText("diagnosticUnknown", textFor("unknownDevices"));
  setText("diagnosticDecoded", formatInteger(numberFor("decodedFrames")));
  setText("diagnosticLoss", Number.isFinite(numberFor("frameLoss")) ? `${formatNumber(numberFor("frameLoss"), 1)} %` : "—");
  setText("diagnosticJitter", Number.isFinite(numberFor("frameJitter")) ? `${formatNumber(numberFor("frameJitter"), 2)} s` : "—");
  setText("diagnosticPressure", Number.isFinite(numberFor("pressureTendency")) ? `${formatSigned(numberFor("pressureTendency"), 1)} hPa / 3 h` : "—");
  setText("diagnosticHistory", `${formatInteger(numberFor("historyRaw"))} raw · ${formatInteger(numberFor("historyAggregate"))} aggregates`);
  setText("rawFrame", textFor("rawFrame"));
}

function renderAlerts(values) {
  const container = byId("alertsList");
  if (!container) return;
  const alerts = [];
  if (values.online === false) alerts.push(["danger", "Outdoor sensor is reported offline. Check RF reception and power."]);
  if (values.batteryLow === true) alerts.push(["warning", "Outdoor sensor battery is low."]);
  if (values.linkStale === true) alerts.push(["danger", "Decoded 7-in-1 frames are stale. Check RF reception and transmitter filtering."]);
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

function prepareCanvas(canvas) {
  if (!canvas) return null;
  const width = Math.max(280, canvas.getBoundingClientRect().width || 600);
  const height = 230;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  return { context, width, height };
}

function drawEmpty(canvas, message) {
  const prepared = prepareCanvas(canvas);
  if (!prepared) return;
  const { context, width, height } = prepared;
  context.fillStyle = "#5f7b91";
  context.font = "13px system-ui";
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
  const right = width - 16;
  const top = 18;
  const bottom = height - 32;
  let minTime = Math.min(...points.map(point => point.time));
  let maxTime = Math.max(...points.map(point => point.time));
  if (minTime === maxTime) {
    minTime -= 30000;
    maxTime += 30000;
  }
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (const point of points) {
    for (const item of series) {
      const value = point[item.key];
      if (Number.isFinite(value)) {
        minValue = Math.min(minValue, value);
        maxValue = Math.max(maxValue, value);
      }
    }
  }
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) {
    drawEmpty(canvas, options.empty);
    return;
  }
  const padding = (maxValue - minValue) * 0.18 || 1;
  minValue -= padding;
  maxValue += padding;
  const x = time => left + (time - minTime) / (maxTime - minTime) * (right - left);
  const y = value => bottom - (value - minValue) / (maxValue - minValue) * (bottom - top);

  context.font = "10px system-ui";
  context.textBaseline = "middle";
  for (let index = 0; index <= 4; index += 1) {
    const ratio = index / 4;
    const lineY = top + ratio * (bottom - top);
    const value = maxValue - ratio * (maxValue - minValue);
    context.beginPath();
    context.strokeStyle = "rgba(142, 169, 189, 0.13)";
    context.lineWidth = 1;
    context.moveTo(left, lineY);
    context.lineTo(right, lineY);
    context.stroke();
    context.fillStyle = "#5f7b91";
    context.textAlign = "right";
    context.fillText(value.toFixed(Math.abs(maxValue - minValue) < 10 ? 1 : 0), left - 8, lineY);
  }
  context.fillStyle = "#8ea9bd";
  context.textAlign = "left";
  context.fillText(options.unit, 4, 10);
  context.textAlign = "center";
  context.textBaseline = "top";
  for (let index = 0; index <= 2; index += 1) {
    const ratio = index / 2;
    const time = minTime + ratio * (maxTime - minTime);
    context.fillStyle = "#5f7b91";
    context.fillText(formatAxisTime(time), left + ratio * (right - left), bottom + 12);
  }

  for (const item of series) {
    context.beginPath();
    let drawing = false;
    for (const point of points) {
      const value = point[item.key];
      if (!Number.isFinite(value)) {
        drawing = false;
        continue;
      }
      const pointX = x(point.time);
      const pointY = y(value);
      if (!drawing) {
        context.moveTo(pointX, pointY);
        drawing = true;
      } else {
        context.lineTo(pointX, pointY);
      }
    }
    context.strokeStyle = item.color;
    context.lineWidth = 2.2;
    context.lineJoin = "round";
    context.lineCap = "round";
    context.stroke();
    const last = [...points].reverse().find(point => Number.isFinite(point[item.key]));
    if (last) {
      context.beginPath();
      context.fillStyle = item.color;
      context.arc(x(last.time), y(last[item.key]), 3.5, 0, Math.PI * 2);
      context.fill();
    }
  }
}

function bindControls() {
  document.querySelectorAll("[data-range]").forEach(button => {
    button.addEventListener("click", () => {
      selectedRange = Number(button.dataset.range);
      document.querySelectorAll("[data-range]").forEach(item => item.classList.toggle("active", item === button));
      queueRender();
    });
  });
  const clear = byId("clearHistory");
  if (clear) {
    clear.addEventListener("click", () => {
      if (!window.confirm("Clear the weather history stored in this browser?")) return;
      history.length = 0;
      frameEvents.length = 0;
      weatherDirty = false;
      lastSampleFrame = null;
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        return;
      }
      queueRender();
    });
  }
}

function bootstrap() {
  const stockApp = document.querySelector("esp-app");
  if (stockApp) stockApp.remove();
  const root = document.createElement("main");
  root.className = "app-shell";
  root.innerHTML = `
    <header class="topbar">
      <div>
        <div class="eyebrow">Local weather station · 868.3 MHz</div>
        <h1>Bresser <span>7-in-1</span></h1>
        <p class="subtitle">Live conditions, on-device analytics, RF health and local trends from your XIAO receiver. No cloud or external dashboard service.</p>
      </div>
      <div class="connection" aria-live="polite">
        <span id="connectionDot" class="connection-dot"></span>
        <span id="connectionText" class="connection-text">Connecting…</span>
        <small id="connectionLast">Waiting for the first frame</small>
      </div>
    </header>

    <section class="status-strip" aria-label="Station status">
      <div class="status-item"><span class="status-label">Outdoor sensor</span><strong id="onlineState">—</strong></div>
      <div class="status-item"><span class="status-label">Battery</span><strong id="batteryState">—</strong></div>
      <div class="status-item"><span class="status-label">Last seen</span><strong id="lastSeenState">—</strong></div>
      <div class="status-item"><span class="status-label">Transmitter</span><strong id="transmitterState">—</strong></div>
      <div class="status-item"><span class="status-label">Pressure input</span><strong id="pressureState">—</strong></div>
      <div class="status-item"><span class="status-label">Decoded link</span><strong id="linkState">—</strong></div>
    </section>

    <section class="metrics-grid" aria-label="Current weather measurements">
      <article class="metric metric-primary" style="--accent: var(--cyan)">
        <div class="metric-head"><span>Temperature</span><span class="metric-icon">🌡️</span></div>
        <div class="metric-value"><span id="temperatureValue">—</span><span id="temperatureUnit" class="metric-unit">°C</span></div>
        <div id="temperatureFoot" class="metric-foot">Heat index shown in warm conditions</div>
      </article>
      <article class="metric" style="--accent: var(--blue)">
        <div class="metric-head"><span>Humidity</span><span class="metric-icon">💧</span></div>
        <div class="metric-value"><span id="humidityValue">—</span><span id="humidityUnit" class="metric-unit">%</span></div>
        <div class="metric-foot">Relative humidity</div>
      </article>
      <article class="metric" style="--accent: var(--purple)">
        <div class="metric-head"><span>Dew point</span><span class="metric-icon">◌</span></div>
        <div class="metric-value"><span id="dewPointValue">—</span><span id="dewPointUnit" class="metric-unit">°C</span></div>
        <div class="metric-foot">Calculated on the receiver</div>
      </article>
      <article class="metric" style="--accent: var(--blue)">
        <div class="metric-head"><span>Wind average</span><span class="metric-icon">💨</span></div>
        <div class="metric-value"><span id="windSpeedValue">—</span><span id="windSpeedUnit" class="metric-unit">m/s</span></div>
        <div id="windSpeedFoot" class="metric-foot">Average wind</div>
      </article>
      <article class="metric" style="--accent: var(--amber)">
        <div class="metric-head"><span>Wind gust</span><span class="metric-icon">🌬️</span></div>
        <div class="metric-value"><span id="windGustValue">—</span><span id="windGustUnit" class="metric-unit">m/s</span></div>
        <div class="metric-foot">Latest reported gust</div>
      </article>
      <article class="metric" style="--accent: var(--blue)">
        <div class="metric-head"><span>Wind force</span><span class="metric-icon">≋</span></div>
        <div class="metric-value"><span id="windForceValue">—</span><span class="metric-unit">Bft</span></div>
        <div class="metric-foot">Beaufort estimate</div>
      </article>
      <article class="metric" style="--accent: var(--cyan)">
        <div class="metric-head"><span>Rain counter</span><span class="metric-icon">🌧️</span></div>
        <div class="metric-value"><span id="rainValue">—</span><span id="rainUnit" class="metric-unit">mm</span></div>
        <div class="metric-foot">Station total · not a rate</div>
      </article>
      <article class="metric" style="--accent: var(--amber)">
        <div class="metric-head"><span>UV index</span><span class="metric-icon">☀️</span></div>
        <div class="metric-value"><span id="uvValue">—</span><span class="metric-unit">UVI</span></div>
        <div class="metric-foot">Current exposure index</div>
      </article>
      <article class="metric" style="--accent: var(--amber)">
        <div class="metric-head"><span>Illuminance</span><span class="metric-icon">✦</span></div>
        <div class="metric-value"><span id="illuminanceValue">—</span><span id="illuminanceUnit" class="metric-unit">lx</span></div>
        <div id="illuminanceFoot" class="metric-foot">—</div>
      </article>
      <article class="metric" style="--accent: var(--green)">
        <div class="metric-head"><span>RF signal</span><span class="metric-icon">📶</span></div>
        <div class="metric-value"><span id="signalValue">—</span><span id="signalUnit" class="metric-unit">dBm</span></div>
        <div class="metric-foot"><span id="signalQuality">—</span> · receiver RSSI</div>
        <div class="signal-meter"><span id="signalBar"></span></div>
      </article>
      <article class="metric" style="--accent: var(--green)">
        <div class="metric-head"><span>Frames received</span><span class="metric-icon">◎</span></div>
        <div class="metric-value"><span id="framesValue">—</span><span class="metric-unit">frames</span></div>
        <div class="metric-foot">Raw 868 MHz packets since boot</div>
      </article>
      <article class="metric" style="--accent: var(--cyan)">
        <div class="metric-head"><span>Rain rate 5 min</span><span class="metric-icon">🌦️</span></div>
        <div class="metric-value"><span id="rainRateValue">—</span><span id="rainRateUnit" class="metric-unit">mm/h</span></div>
        <div id="rainRateFoot" class="metric-foot">Rolling counter deltas</div>
      </article>
      <article class="metric" style="--accent: var(--blue)">
        <div class="metric-head"><span>Wind mean 10 min</span><span class="metric-icon">💨</span></div>
        <div class="metric-value"><span id="windAverageValue">—</span><span id="windAverageUnit" class="metric-unit">m/s</span></div>
        <div id="windAverageFoot" class="metric-foot">Rolling window</div>
      </article>
      <article class="metric" style="--accent: var(--amber)">
        <div class="metric-head"><span>Gust factor</span><span class="metric-icon">≋</span></div>
        <div class="metric-value"><span id="gustFactorValue">—</span><span class="metric-unit">ratio</span></div>
        <div id="gustFactorFoot" class="metric-foot">Maximum gust ÷ mean wind</div>
      </article>
      <article class="metric" style="--accent: var(--green)">
        <div class="metric-head"><span>Estimated frame loss</span><span class="metric-icon">📉</span></div>
        <div class="metric-value"><span id="frameLossValue">—</span><span id="frameLossUnit" class="metric-unit">%</span></div>
        <div id="frameLossFoot" class="metric-foot">Decoded frames only</div>
      </article>
      <article class="metric" style="--accent: var(--purple)">
        <div class="metric-head"><span>Pressure</span><span class="metric-icon">◉</span></div>
        <div class="metric-value"><span id="pressureValue">—</span><span id="pressureUnit" class="metric-unit">hPa</span></div>
        <div id="pressureTrendFoot" class="metric-foot">Selected source via openHAB MQTT</div>
      </article>
    </section>

    <section class="panel-grid">
      <article class="panel">
        <div class="panel-heading"><h2>Wind direction</h2><span>live compass</span></div>
        <div class="compass-layout">
          <svg class="compass" viewBox="0 0 200 200" role="img" aria-label="Wind direction compass">
            <circle class="compass-ring" cx="100" cy="100" r="86"></circle>
            <path class="compass-tick" d="M100 14v12M100 174v12M14 100h12M174 100h12M39 39l8 8M153 153l8 8M39 161l8-8M153 47l8-8"></path>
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
      <article class="panel">
        <div class="panel-heading"><h2>UV exposure</h2><span>0–12+ index</span></div>
        <div class="uv-value"><strong id="uvPanelValue">—</strong><span>UVI</span></div>
        <div class="uv-track"><span id="uvMarker" class="uv-marker"></span></div>
        <div class="uv-scale"><span>0</span><span>3</span><span>6</span><span>8</span><span>11+</span></div>
        <p id="uvCategory" class="uv-category">Waiting for UV data</p>
      </article>
      <article class="panel">
        <div class="panel-heading"><h2>Rain monitor</h2><span>rate · event · counter</span></div>
        <div class="rain-value"><strong id="rainPanelValue">—</strong><span id="rainPanelUnit">mm</span></div>
        <p id="rainAnalytics" class="rain-delta">Waiting for rain counter samples</p>
        <p id="rainDelta" class="rain-delta">Session delta appears after two rain samples</p>
        <div class="mini-meter"><span style="width: 100%; background: linear-gradient(90deg, var(--blue), var(--cyan))"></span></div>
        <div class="meter-caption"><span>Counter</span><span>openHAB → totals &amp; history</span></div>
      </article>
      <article class="panel">
        <div class="panel-heading"><h2>Pressure &amp; tendency</h2><span>openHAB → MQTT</span></div>
        <div class="rain-value"><strong id="pressurePanelValue">—</strong><span>hPa</span></div>
        <p id="pressurePanelTendency" class="rain-delta">Waiting for fresh pressure history</p>
        <div class="mini-meter"><span id="pressureTrendBar"></span></div>
        <div class="meter-caption"><span>−6 hPa</span><span>3 h regression · +6 hPa</span></div>
      </article>
    </section>

    <section class="charts-section">
      <div class="section-heading">
        <div><div class="section-kicker">Trends</div><h2>Real receiver data</h2><p>Samples are collected from live entity updates, never generated demo data.</p></div>
        <div class="range-buttons" aria-label="Chart time range">
          <button type="button" data-range="900000">15 min</button>
          <button type="button" data-range="3600000" class="active">1 hour</button>
          <button type="button" data-range="0">All</button>
        </div>
      </div>
      <div class="charts-grid">
        <article class="chart-card">
          <div class="chart-heading"><h3>Temperature &amp; dew point</h3><span id="climateNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Temperature</span><span class="legend-item"><span class="legend-dot" style="--legend: var(--purple)"></span>Dew point</span></div>
          <canvas id="climateChart" role="img" aria-label="Temperature and dew point trend chart"></canvas>
        </article>
        <article class="chart-card">
          <div class="chart-heading"><h3>Wind average &amp; gust</h3><span id="windNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--blue)"></span>Average</span><span class="legend-item"><span class="legend-dot" style="--legend: var(--amber)"></span>Gust</span></div>
          <canvas id="windChart" role="img" aria-label="Wind speed and gust trend chart"></canvas>
        </article>
        <article class="chart-card">
          <div class="chart-heading"><h3>Relative humidity</h3><span id="humidityNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--green)"></span>Humidity</span></div>
          <canvas id="humidityChart" role="img" aria-label="Relative humidity trend chart"></canvas>
        </article>
        <article class="chart-card">
          <div class="chart-heading"><h3>Pressure · XIAO 5 min aggregates</h3><span id="pressureNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--purple)"></span>Pressure</span></div>
          <canvas id="pressureChart" role="img" aria-label="Pressure history from the XIAO"></canvas>
        </article>
        <article class="chart-card">
          <div class="chart-heading"><h3>Rain · XIAO 5 min aggregates</h3><span id="rainHistoryNow" class="chart-now">—</span></div>
          <div class="chart-legend"><span class="legend-item"><span class="legend-dot" style="--legend: var(--cyan)"></span>Rain per bucket</span></div>
          <canvas id="rainHistoryChart" role="img" aria-label="Rain history from the XIAO"></canvas>
        </article>
      </div>
      <p id="deviceHistoryStatus" class="chart-footnote">Loading XIAO history…</p>
      <p id="historyNote" class="chart-footnote">Browser charts hold up to 720 real samples; the XIAO keeps bounded raw and five-minute buffers. Use openHAB persistence for long-term charts and alerts.</p>
    </section>

    <section class="bottom-grid">
      <article class="panel">
        <div class="panel-heading"><h2>Weather indicators</h2><span>automatic</span></div>
        <div id="alertsList" class="alerts-list" aria-live="polite"></div>
      </article>
      <article class="panel">
        <div class="panel-heading"><h2>Receiver diagnostics</h2><span>RF &amp; decoder health</span></div>
        <dl class="diagnostics-list">
          <div><dt>Frames</dt><dd id="diagnosticFrames">—</dd></div>
          <div><dt>Recent rate</dt><dd id="diagnosticRate">—</dd></div>
          <div><dt>RSSI</dt><dd id="diagnosticRssi">—</dd></div>
          <div><dt>Receiver uptime</dt><dd id="diagnosticUptime">—</dd></div>
          <div><dt>Transmitter ID</dt><dd id="diagnosticTransmitter">—</dd></div>
          <div><dt>Last seen</dt><dd id="diagnosticLastSeen">—</dd></div>
          <div><dt>Unknown devices</dt><dd id="diagnosticUnknown">—</dd></div>
          <div><dt>Decoded frames</dt><dd id="diagnosticDecoded">—</dd></div>
          <div><dt>Estimated loss</dt><dd id="diagnosticLoss">—</dd></div>
          <div><dt>Interval jitter</dt><dd id="diagnosticJitter">—</dd></div>
          <div><dt>Pressure tendency</dt><dd id="diagnosticPressure">—</dd></div>
          <div><dt>XIAO history</dt><dd id="diagnosticHistory">—</dd></div>
        </dl>
        <details class="raw-frame"><summary>Last raw 868 MHz frame</summary><code id="rawFrame">—</code></details>
        <button id="clearHistory" class="clear-button" type="button">Clear browser history</button>
      </article>
    </section>

    <footer class="footer"><span>ESPHome · local CSS/JS · SSE + REST · /api/bresser/history</span><span>Long-term persistence and automations: openHAB Main UI</span></footer>
  `;
  document.body.appendChild(root);
  document.title = "Bresser dashboard · Live";
  bindControls();
  connectEvents();
  fetchDeviceHistory();
  setInterval(fetchDeviceHistory, 60000);
  setTimeout(() => {
    if (state.size === 0) pollAll();
  }, 1800);
  setInterval(() => {
    if (!eventSource || eventSource.readyState !== EventSource.OPEN) pollAll();
  }, 15000);
  window.addEventListener("resize", queueRender);
  queueRender();
}

bootstrap();
