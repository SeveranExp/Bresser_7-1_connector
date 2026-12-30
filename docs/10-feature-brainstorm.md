# 10 — Feature brainstorm (session 4)

Catalog of ideas, grouped by where they live. Effort: S/M/L. Status markers: ✅ in firmware/config
already, 📦 prepared but disabled, 💡 idea.

## A. On the receiver (ESPHome / YAML)

| Feature | Effort | Status | Note |
|---|---|---|---|
| Dew point + Beaufort from received values | S | ✅ | Template sensors in the YAML |
| Raw frame hex + frame counter + RSSI (sniffing) | S | ✅ | `Last Raw Frame`, `Frames Received`, `Signal` |
| Online/timeout, last_seen, battery_low, startup | S | ✅ | From the decoder component |
| `unknown_devices` (neighbor Bresser transmitters) | S | ✅ | Finds other 868 MHz stations in range |
| Bresser dashboard with live cards, compass, gauges and Canvas charts | M | ✅ | Embedded `bresser-dashboard.css` / `bresser-dashboard.js`; SSE + REST fallback; browser-local history |
| SSD1306 OLED status page | S | 📦 | `esphome/optional/oled-ssd1306.yaml`, planned purchase |
| More derived values: absolute humidity, heat index, wind chill, frost/mold risk, cardinal wind direction (N/NE/…), rain-per-hour | S | 💡 | Template sensors; mold risk can combine outdoor dew point with indoor BME680 data in openHAB |
| Frame-rate interference alarm (frames/min drops below threshold) | S | 💡 | openHAB rule on the counter derivative |
| Duty-cycled RX for battery operation (wake ~every 12 s, listen in windows) | M/L | 💡 | Only if the receiver ever goes battery; tradeoff = missed frames; continuous RX on USB is the current design |
| OTA encryption instead of password, watchdog/auto-restart, web_server auth | S | 💡 | Hardening for a device reachable on the LAN |

## B. In openHAB (5.3)

| Feature | Effort | Status | Note |
|---|---|---|---|
| History charts via openHAB built-in persistence + Main UI widgets | S | 📦 | `09-visualization.md` + `openhab/mainui-bresser-widget.yaml` |
| Storm alert from **existing BME680 pressure tendency** (3 h drop) + gust threshold | S | 💡 | No new hardware; combines two data sources |
| Frost/ice warning, heavy-rain alert, UV exposure warning, sensor-battery-low notification | S | 💡 | Rules on the received entities |
| Receiver offline / stale-data alert (`online`, `last_seen`, frame rate) | S | 💡 | Distinguishes "no wind" from "no reception" |
| Automations: irrigation skip after rain, awning/blinds on gusts, ventilation advice on mold risk, heating boost on frost | M | 💡 | Uses outdoor + indoor (BME680) data together |
| Nowcasting: compare own pressure tendency with DWD/OpenWeatherMap forecast | M | 💡 | openHAB has `dwdunwetter`/`openweathermap` bindings |
| Optional publishing to WeatherUnderground/AWEKAS | S | 💡 | Opt-in only; local-first remains the default |
| **Voice weather briefing** via openHAB 5.3 voice features + ESPHome Voice satellite | M | 💡 | "Good morning" report from our own sensor data |
| **LLM/MCP queries**: "How is the weather at home?" answered from live items (ChatGPT binding/Ollama, MCP add-on) | M | 💡 | 5.2/5.3 features; keep it read-only |
| Wind rose / direction history visualization | M | 💡 | Custom Main UI widget |

## C. Future hardware

| Feature | Effort | Status | Note |
|---|---|---|---|
| SSD1306 OLED | S | 📦 | Package ready |
| Additional Bresser sensors: soil moisture (7009972), pool/spa thermometer, extra thermo-hygro channels | M | 💡 | Station supports up to 3 extras; **verify decoder support** (6-in-1 protocol) before buying |
| DIY dedicated sensor node (own sensor + ESP32, ESPHome native API) | M | 💡 | **Chosen direction (session 7)** — no Bresser station modification; design on request |
| Second receiver (redundancy / RSSI comparison / different room) | S | 💡 | Same YAML, different name; useful to validate reception through the roof |
| Battery-powered receiver with own solar | L | 💡 | Only if USB is impossible; XIAO ESP32-S3 has **no battery-sense GPIO** → external divider on an ADC pin; see power arguments in `05` |
| Larger / adjustable solar panel for the outdoor sensor | M | 💡 | Official 7803210 / 15657 / 9-in-1 vs third-party panel — evaluation in `11` |

## D. Visualization / integration (details in `09`) — route decided in session 5

- Bresser dashboard — live values, weather tools, raw frame hex and browser-local charts,
  with no external assets or extra infrastructure. **Chosen and implemented (session 8).**
- openHAB Main UI widgets — labels, gauges, analysis windows and charts via **built-in persistence**.
  **Chosen.** Template: `openhab/mainui-bresser-widget.yaml`.
- Grafana/InfluxDB — **removed** per user decision (openHAB dashboards + built-in persistence suffice).
- Optional: RTL-SDR + rtl_433 as an independent second receiver for spectrum/protocol analysis
  (the SX1262 cannot do waterfall/spectrum views).
- Station upgrades (extra sensors, bigger solar panel): evaluation in `11-sensor-and-solar-upgrades.md`.
