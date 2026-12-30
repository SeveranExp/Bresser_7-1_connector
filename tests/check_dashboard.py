#!/usr/bin/env python3
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
js = (root / "esphome/web/bresser-dashboard.js").read_text(encoding="utf-8")
css = (root / "esphome/web/bresser-dashboard.css").read_text(encoding="utf-8")
yaml = (root / "esphome/bresser-xiao-esp32s3.yaml").read_text(encoding="utf-8")
mockup = (root / "docs/bresser-dashboard-mockup.html").read_text(encoding="utf-8")

entity_block = js.split("const ENTITY = Object.freeze({", 1)[1].split("});", 1)[0]
entities = set(re.findall(r'^\s+\w+: "([^"]+)"', entity_block, re.MULTILINE))
yaml_names = set(re.findall(r'^\s+name: "([^"]+)"', yaml, re.MULTILINE))
missing_entities = sorted(entity_id for entity_id in entities if entity_id.split("/", 1)[1] not in yaml_names)
assert not missing_entities, f"Dashboard entities missing from YAML: {missing_entities}"

defined_ids = re.findall(r'\bid="([^"]+)"', js)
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

print(f"Dashboard static checks passed: {len(entities)} entities, {len(defined)} unique IDs, {len(referenced)} referenced IDs")
print("Mockup covers every entity and uses only the firmware's local CSS/JS assets")
