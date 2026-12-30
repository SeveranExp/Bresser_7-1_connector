# 09 — Visualization: techy & integrated dashboards

## Why sniffing 868 MHz is valuable (the point of the whole build)

- **Outdoor microclimate data every ~12 s** — temperature, humidity, wind speed/gust/direction,
  rain, UV index, illuminance, battery status — **independent of the base station and of any cloud**.
  Your indoor BME680 nodes can't provide any of this.
- **Raw RF diagnostics**: RSSI per frame, a frame counter (rate ≈ 5 frames/min per station), and the
  **last raw frame as hex** — enough to judge antenna placement, spot interference, and see exactly
  what the sensor transmits (protocol analysis playground).
- **Neighbor detection**: the `unknown_devices` entity lists other Bresser transmitters in range.
- **A foundation for alerting and automation** (see `10-feature-brainstorm.md`): wind/rain/frost/UV
  alerts, irrigation and shading logic, all local-first.

## Visualization options

| Option | Best for | Effort | Included here |
|---|---|---|---|
| **A. Grafana + InfluxDB via openHAB persistence** | History, graphs, gauges, "techy" ops look; integrated with openHAB data | Medium | **Dashboard JSON** `dashboards/bresser-7in1-grafana.json` + `openhab/influxdb.persist` |
| **B. ESPHome `web_server` (port 80)** | Live values + raw frame hex on the LAN, zero extra infrastructure | None (already in firmware) | In `esphome/bresser-xiao-esp32s3.yaml` |
| **C. openHAB Main UI widgets / HABPanel** | Control + alerting in the same UI as the rest of the home | Low | Item mapping below |

**Recommendation:** B for live/raw diagnostics, A for history and the techy dashboard, C for
everyday control. All three read the same ESPHome entities, so they stay consistent.

## Option A setup (Grafana + InfluxDB)

1. **InfluxDB + Grafana**: install via openHABian menu (or your own Docker/host setup).
2. **openHAB persistence**: configure `services/influxdb.cfg` (url, org/bucket or database, credentials)
   and drop [`openhab/influxdb.persist`](../openhab/influxdb.persist) into
   `$OPENHAB_CONF/persistence/` — **adapt the item names** to your items.
3. **Create items** for the ESPHome binding channels (Main UI auto-generates channels; items are
   yours to name). Suggested mapping (also the measurement names used in the dashboard JSON):

| ESPHome entity | Example openHAB item | InfluxDB measurement | Dashboard panel |
|---|---|---|---|
| Temperature | `bresser_temperature` | `bresser_temperature` | Stat + temp/dew graph |
| Humidity | `bresser_humidity` | `bresser_humidity` | Stat + graph |
| Dew Point (template) | `bresser_dew_point` | `bresser_dew_point` | Stat + graph |
| Wind Speed / Gust | `bresser_wind_speed` / `bresser_wind_gust` | same | Gauges + graph |
| Wind Force (template) | `bresser_wind_bft` | `bresser_wind_bft` | Stat |
| Wind Direction | `bresser_wind_direction` | `bresser_wind_direction` | (add a gauge/state timeline) |
| Rain | `bresser_rain` | `bresser_rain` | Stat (counter) |
| UV Index / Illuminance | `bresser_uv_index` / `bresser_illuminance` | same | Graphs |
| Signal (RSSI) | `bresser_rssi` | `bresser_rssi` | RF sniffing graph |
| Frames Received (template) | `bresser_frames_received` | `bresser_frames_received` | frames/min derivative |
| Battery Low / Online | `bresser_battery_low` / `bresser_online` | same | Status |
| Last Raw Frame (text) | `bresser_last_raw_frame` | live only (string) | Main UI / web page |
| Pressure (existing BME680) | `bme680_pressure` | `bme680_pressure` | Pressure graph |

4. **Import the dashboard**: Grafana → Dashboards → Import → upload
   [`dashboards/bresser-7in1-grafana.json`](../dashboards/bresser-7in1-grafana.json) → when prompted,
   select your InfluxDB datasource for `DS_INFLUXDB`. Rename measurements in the panel queries if
   your item names differ.

## Query notes

- openHAB's InfluxDB persistence stores numeric item state in the **`value`** field of a measurement
  named after the item; queries in the dashboard use `mean("value")` / `last("value")`.
- **Rain** is a `total_increasing` counter that resets when the sensor's batteries change — use
  `difference()`/`derivative()` for rain-per-period, not the raw value.
- **Frames Received** is a counter since boot; the dashboard panels its **derivative** = frames/min
  (~5/min expected from one 7-in-1; drops indicate reception problems or interference).
- **Switch items** (battery_low, online) are persisted as 0/1 — verify against your own InfluxDB
  before building alerts on them.
- **Last Raw Frame** is a string: keep it live (Main UI / ESPHome web page); string persistence in
  InfluxDB is awkward and unnecessary.
- **Spectrum/waterfall views are not possible** with the SX1262 packet engine — for a real spectrum
  analysis use an RTL-SDR with `rtl_433` side by side (see `02-protocol-and-decoders.md`).
