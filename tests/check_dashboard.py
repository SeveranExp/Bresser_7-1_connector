#!/usr/bin/env python3
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
js = (root / "esphome/web/bresser-dashboard.js").read_text(encoding="utf-8")
css = (root / "esphome/web/bresser-dashboard.css").read_text(encoding="utf-8")
yaml = (root / "esphome/bresser-xiao-esp32s3.yaml").read_text(encoding="utf-8")
mockup = (root / "docs/bresser-dashboard-mockup.html").read_text(encoding="utf-8")
widget = (root / "openhab/mainui-bresser-widget.yaml").read_text(encoding="utf-8")

entity_block = js.split("const ENTITY = Object.freeze({", 1)[1].split("});", 1)[0]
entities = set(re.findall(r'^\s+\w+: "([^"]+)"', entity_block, re.MULTILINE))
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

layout_block = js.split("const LAYOUT_SECTION_DEFAULTS = Object.freeze([", 1)[1].split("]);", 1)[0]
layout_sections = re.findall(r'\{ id: "([^"]+)"', layout_block)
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

print(f"Dashboard static checks passed: {len(entities)} entities, {len(defined)} unique IDs, {len(referenced)} referenced IDs")
print(f"Dynamic layout checks passed: {len(layout_sections)} sections, persistent storage, pointer/touch and keyboard reordering")
print("Mockup covers every entity and uses only the firmware's local CSS/JS assets")
print("Main UI widget includes the new read-only moisture and transmitter entities")
