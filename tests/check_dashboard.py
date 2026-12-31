#!/usr/bin/env python3
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
js = (root / "esphome/web/bresser-dashboard.js").read_text(encoding="utf-8")
css = (root / "esphome/web/bresser-dashboard.css").read_text(encoding="utf-8")
yaml = (root / "esphome/bresser-xiao-esp32s3.yaml").read_text(encoding="utf-8")
handler = (root / "esphome/includes/bresser_history_handler.h").read_text(encoding="utf-8")
mockup = (root / "docs/bresser-dashboard-mockup.html").read_text(encoding="utf-8")
widget = (root / "openhab/mainui-bresser-widget.yaml").read_text(encoding="utf-8")

entity_match = re.search(r'const\s+ENTITY\s*=\s*Object\.freeze\(\{(.*?)\}\);', js, re.DOTALL)
assert entity_match, "Could not find ENTITY definition in dashboard JS"
entities = set(re.findall(r'\w+:\s*"([^"]+)"', entity_match.group(1)))
yaml_names = set(re.findall(r'^\s+name: "([^"]+)"', yaml, re.MULTILINE))
missing_entities = sorted(entity_id for entity_id in entities if entity_id.split("/", 1)[1] not in yaml_names)
assert not missing_entities, f"Dashboard entities missing from YAML: {missing_entities}"
required_entities = {
    "sensor/Absolute Humidity",
    "sensor/Dew Point Spread",
    "text_sensor/Transmitter Status",
}
assert required_entities <= entities, f"New dashboard entities missing: {sorted(required_entities - entities)}"
for item in ["bresser_absolute_humidity", "bresser_dew_point_spread", "bresser_transmitter_status"]:
    assert f"item: {item}" in widget, f"Main UI widget missing read-only entity: {item}"

defined_ids = re.findall(r'\bid="([^"]+)"', js) + re.findall(r'\.id\s*=\s*"([^"]+)"', js)
assert len(defined_ids) == len(set(defined_ids)), "Duplicate static dashboard IDs"
defined = set(defined_ids)
referenced = set(re.findall(r'(?:byId|setText|setStatus)\("([^"]+)"', js))
missing_ids = sorted(referenced - defined)
assert not missing_ids, f"Referenced dashboard IDs missing from DOM: {missing_ids}"

mockup_entities = set(re.findall(r'(?:add|missing)\("([^"]+)"', mockup))
assert entities == mockup_entities, (
    f"Mockup entity mismatch: missing={sorted(entities - mockup_entities)}, "
    f"extra={sorted(mockup_entities - entities)}"
)
assert "window.BRESSER_DASHBOARD_MOCKUP__ = true" in mockup
assert '../esphome/web/bresser-dashboard.css' in mockup
assert '../esphome/web/bresser-dashboard.js' in mockup
assert not re.search(r'https?://', mockup), "Mockup must not reference external assets"
assert css.count("{") == css.count("}"), "Unbalanced CSS braces"
assert css.count("(") == css.count(")"), "Unbalanced CSS parentheses"
assert 'axis: "right"' in js and "rightUnit" in js, "Dual-axis dashboard charts are missing"
assert "function pressureTendencyLabel" in js, "Pressure tendency labels are missing"

layout_match = re.search(r'const\s+LAYOUT_SECTION_DEFAULTS\s*=\s*Object\.freeze\(\[(.*?)\]\);', js, re.DOTALL)
assert layout_match, "Could not find LAYOUT_SECTION_DEFAULTS definition in dashboard JS"
layout_sections = re.findall(r'\{\s*id:\s*"([^"]+)"', layout_match.group(1))
assert layout_sections == ["status", "current", "analytics", "trends", "insights"]
assert "const LAYOUT_STORAGE_KEY = \"bresser-weather-dashboard-layout-v1\"" in js
assert "localStorage.getItem(LAYOUT_STORAGE_KEY)" in js
assert "localStorage.setItem(LAYOUT_STORAGE_KEY" in js
assert 'handle.addEventListener("pointerdown"' in js
assert 'document.addEventListener("pointermove"' in js
assert 'touch-action: none' in css
assert 'classList.toggle("collapsed"' in js
assert 'event.key !== "ArrowUp"' in js and 'event.key !== "ArrowDown"' in js
for control in ["layoutEdit", "layoutExpand", "layoutCollapse", "layoutReset", "layoutStatus"]:
    assert control in defined and control in referenced, f"Missing layout control: {control}"
assert "themeToggle" in defined and "themeToggle" in referenced, "Missing topbar theme toggle"
assert '"/api/bresser/prefs"' in js and "fetchServerSettings" in js and "syncSettingsToEsp" in js, "ESP-side settings sync is missing"
assert "load_prefs()" in yaml and "flush_prefs()" in yaml and "interval: 60s" in yaml, "NVS prefs load/flush wiring missing from yaml"
assert "dashboard_prefs" not in yaml, "254-byte global must be gone (NVS replaces it)"
assert '"/api/bresser/prefs"' in handler and "nvs_set_str" in handler and "prefs_mutex_" in handler, "NVS-backed prefs endpoint missing from the web handler"
assert "priority: -100" in yaml, "on_boot must run after web_server setup"
assert "update_interval: 15s" in yaml and "delta: 0.001" in yaml and "heartbeat: 60s" in yaml, "publish-churn filters missing"
assert "binary_sensor.template.publish" not in yaml, "unconditional binary publishes should be gone"
assert "syncThemeToggle" in js and "applyTheme" in js, "Theme apply/sync functions are missing"
assert "metric-group-title" in css and "diagnostics-details" in css, "v3 grouping/collapsible styles are missing"
assert js.count('class="metric-group"') == 5, "Expected five current-conditions groups"

required_telemetry_ids = {
    "heroTemperature", "heroFeelsLike", "heroDewPoint", "heroWindCompass",
    "heroWindSpeed", "heroWindGust", "heroWindDirection", "heroWindForce",
    "heroPressure", "heroPressureTendency", "heroStormWatch", "heroRainRate",
    "heroRainTotal", "heroRainEvent", "heroRainState", "heartbeatDot",
    "heartbeatAge", "heartbeatState", "heartbeatFrame", "uvGaugeChart",
    "rssiGaugeChart", "compassFineTicks",
}
assert required_telemetry_ids <= defined, f"Missing telemetry IDs: {sorted(required_telemetry_ids - defined)}"
assert required_telemetry_ids <= referenced, f"Unbound telemetry IDs: {sorted(required_telemetry_ids - referenced)}"
assert js.index('class="hero-flight-deck"') < js.index('class="status-strip"'), "Hero must precede the five movable sections"
assert "const MAX_POINTS = 720" in js
assert "Math.min(window.devicePixelRatio || 1, 2)" in js
assert "sampleMinValue" in js and "sampleMaxValue" in js
record_frame_match = re.search(r'function\s+recordFrame\s*\([^)]*\)\s*\{(.*?)\n\}', js, re.DOTALL)
assert record_frame_match, "Could not find recordFrame function in dashboard JS"
record_frame_block = record_frame_match.group(1)
assert "if (lastFrameCounter === value) return;" in record_frame_block
assert "lastFrameCounter = value;" in record_frame_block
assert "lastFrameAt = now;" in record_frame_block
assert "updateHeartbeat();" in record_frame_block
assert "requestAnimationFrame" in js and "function prefersReducedMotion()" in js
assert "setInterval(animateInstruments" not in js
assert "prefers-reduced-motion: reduce" in css
assert "font-variant-numeric: tabular-nums lining-nums" in css
assert "grid-template-areas:" in css
assert "min-height: 44px" in css and "width: 44px" in css
for state_class in ["link-stale", "link-offline", "station-offline", "plausibility-warning", "pressure-stale", "pressure-alert", "storm-watch"]:
    assert f'root.classList.toggle("{state_class}"' in js, f"Missing semantic instrument state: {state_class}"
for forbidden in ["backdrop-filter", "linear-gradient(90deg", "#c5a3ff", "#75a7ff", "@import"]:
    assert forbidden not in js + css, f"Forbidden dashboard dependency or visual effect: {forbidden}"
assert not re.search(r"(?:src|href)=[\"']https?://", js + css), "Dashboard assets must remain local"

def luminance(color):
    channels = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
    linear = [value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]

def contrast(first, second):
    high, low = sorted((luminance(first), luminance(second)), reverse=True)
    return (high + 0.05) / (low + 0.05)

def theme_tokens(selector):
    block = re.search(re.escape(selector) + r"\s*\{(.*?)\}", css, re.DOTALL)
    assert block, f"Theme block {selector} not found in CSS"
    return dict(re.findall(r"--([\w-]+):\s*(#[0-9A-Fa-f]{6});", block.group(1)))

foregrounds = ["text", "muted", "faint", "cyan", "ice", "amber", "orange", "emerald", "crimson", "neutral"]
backgrounds = ["bg", "surface", "raised", "well"]
for selector in [":root", 'html[data-theme="light"]']:
    tokens = theme_tokens(selector)
    for foreground in foregrounds:
        for background in backgrounds:
            ratio = contrast(tokens[foreground], tokens[background])
            assert ratio >= 4.5, f"Insufficient contrast in {selector}: --{foreground} on --{background} is {ratio:.2f}:1"

print(f"Dashboard static checks passed: {len(entities)} entities, {len(defined)} unique IDs, {len(referenced)} referenced IDs")
print(f"Dynamic layout checks passed: {len(layout_sections)} sections, persistent storage, pointer/touch and keyboard reordering")
print("Telemetry hero, frame heartbeat, damped motion, semantic states and local-only asset checks passed")
print("WCAG AA token contrast passed for both dark and light themes on all surfaces")
print("Mockup covers every entity and uses only the firmware's local CSS/JS assets")
print("Main UI widget includes the new read-only moisture and transmitter entities")
