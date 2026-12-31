# 13 — Manual-inspired features and exact dashboard mockup

## Source boundary

The feature review used the user-supplied Bresser manual for **7003200 / 7803200 / 7903200**
(PDF pp. 56–62, 69 and 74). The earlier station link was product **7002582**. The manual is therefore
a feature reference, not proof that every specification matches your station. Check the outdoor
station's label before relying on the default plausibility ranges.

No forecast, UV-sunburn timer, optional-sensor compatibility claim, or exact lux-to-W/m² conversion
was imported. Those features were rejected or deferred for the reasons recorded in the review.

## Receiver features

| Feature | Implemented behavior |
|---|---|
| Moisture metrics | `Dew Point`, `Absolute Humidity` (g/m³), and `Dew Point Spread` (°C) are native entities calculated from the latest temperature/RH sample. Absolute humidity describes the actual moisture content rather than temperature-dependent relative humidity; spread is temperature minus dew point. Invalid inputs produce no derived value, and spread is not a standalone fog forecast. |
| Transmitter-change status | `Transmitter Status` reports the current numeric ID, changes since boot, and the most recent previous ID. It supports inspection after battery swaps or when another station appears; it does not automatically rebind, persist history, or predict battery life. A fixed `transmitter_id` filter can hide changes before they reach the analytics engine. |
| Absolute and relative pressure | `Pressure` remains the selected absolute source. `Pressure Relative` adds the restored `Pressure Offset` number entity, adjustable from −100 to +100 hPa in 0.1 hPa steps. The offset is saved only when changed; rolling history remains RAM-only. Pressure rate, tendency, and storm watch continue to use one consistent absolute input series. |
| Full-window rain calculations | `Rain Rate 10m` and `Rain Total 1h` require samples covering the complete requested window and a rain counter no older than 24 seconds. Boundary frames are not double-counted. The existing responsive 5 min rate and extrapolating 1 h average rate remain separate entities. |
| Rain since manual reset | `Rain Total Since Reset` accumulates positive counter deltas. Counter resets never create negative rain. Resetting weather records also clears this total without resetting the station's physical rain counter. |
| Timestamped weather records | The engine tracks minimum/maximum temperature, minimum/maximum humidity, maximum gust, minimum/maximum pressure, and maximum UV since boot or the last manual reset. Valid SNTP timestamps are included; unavailable timestamps are JSON `null`. `Reset Weather Records` clears these extrema and the since-reset rain total, not the raw/aggregate history buffers. |
| Five-minute wind rose | The history response includes sixteen 22.5° direction bins, sample count, and coverage for the past five minutes. The dashboard draws the distribution and highlights the latest direction's sector. |
| Two link-loss timescales | `Decoded Link Stale` remains a sensitive 45-second diagnostic. `Decoded Link Offline` starts after 15 minutes without an accepted frame. openHAB notifications use the 15-minute state to avoid brief-dropout alarms. |
| Wind chill, heat index, and Feels Like | Native entities use the formula domains below. `Feels Like` selects valid wind chill, then valid heat index, otherwise actual temperature. That fallback is a project-defined presentation rule, not an official weather-service product. |
| Configurable plausibility flags | Out-of-range fields raise `Measurement Plausibility Warning` and are named by `Plausibility Issues`. Measurements are flagged, never silently discarded. |

### Formula references and limits

- **Dew point and dew-point spread:** the receiver uses the Magnus approximation with constants
  `a = 17.27` and `b = 237.7 °C`: `α = aT/(b+T) + ln(RH/100)` and `Td = bα/(a−α)`.
  `Dew Point Spread` is `T − Td`. It is a moisture/condensation clue, not a deterministic fog forecast.
- **Absolute humidity:** using the same Magnus saturation approximation, vapor pressure is
  `e = 6.112 × exp(aT/(b+T)) × RH/100` hPa and absolute humidity is `216.7 × e/(273.15+T)` g/m³.
  This makes moisture content comparable across different temperatures. Inputs must be finite, RH must
  be in `(0, 100]`, and temperature must be above −237.7 °C for this implementation's formula domain;
  other inputs produce no derived value. Plausibility flags remain separate and non-destructive.
- **Wind chill:** the metric form of the NWS formula is
  `13.12 + 0.6215T − 11.37V^0.16 + 0.3965T·V^0.16`, with temperature in °C and wind in km/h.
  It is evaluated only at **T ≤ 10 °C** and **V > 4.8 km/h**. The
  [NWS wind-chill reference](https://www.weather.gov/safety/cold-wind-chill-chart) defines the index
  at or below 50 °F and above 3 mph and describes its 10 m anemometer/face-height model. A roof
  station at a different height is an approximation, not a safety instruction.
- **Heat index:** the receiver uses the
  [NOAA/NWS Rothfusz regression](https://www.wpc.ncep.noaa.gov/html/heatindex_equation.shtml),
  including its high-humidity adjustment. The entity is displayed only at **T ≥ 27 °C** and
  **RH ≥ 40%**; the low-humidity adjustment is outside that display gate. NOAA's index is for shade;
  direct sun and local exposure can change apparent temperature.
- These are weather indicators, not medical, frostbite, sun-exposure, or other safety guidance.

### Default plausibility ranges

Edit the corresponding `plausibility_*` substitutions in
[`esphome/bresser-xiao-esp32s3.yaml`](../esphome/bresser-xiao-esp32s3.yaml) for your exact model.

| Field | Default minimum | Default maximum |
|---|---:|---:|
| Temperature | −40 °C | 60 °C |
| Humidity | 1% | 99% |
| Wind speed and gust | 0 m/s | 50 m/s |
| Rain counter | 0 mm | 19999 mm |
| UV index | 0 | 16 |
| Illuminance | 0 lx | 200000 lx |

These defaults come from the supplied manual's model range. They are configuration values, not a
claim that your station has been identified.

## openHAB calendar totals and daily extrema

Copy [`openhab/bresser-calendar.items`](../openhab/bresser-calendar.items) and
[`openhab/bresser-calendar.rules`](../openhab/bresser-calendar.rules), then adjust the generated
ESPHome item names if yours differ.

- Daily, weekly, and monthly rain totals accumulate changes from `Rain Total Since Reset`. A receiver
  reset is handled without subtracting the old total. Weeks start on Monday; calendar boundaries use
  the **openHAB server's timezone**.
- Daily temperature/humidity/pressure minima and maxima and daily maximum gust are tracked from the
  native entities. Daily values reset at midnight and initialize on the next valid sample.
- Configure your persistence service to restore the proxy items on startup. Merge the following into
  your existing persistence configuration rather than replacing your strategies:

```text
Items {
  BresserRainDaily, BresserRainWeekly, BresserRainMonthly, BresserRainPrevious,
  BresserTemperatureDailyMin, BresserTemperatureDailyMax,
  BresserHumidityDailyMin, BresserHumidityDailyMax, BresserWindGustDailyMax,
  BresserPressureDailyMin, BresserPressureDailyMax :
    strategy = everyChange, restoreOnStartup
}
```

Your configuration must define the referenced `everyChange` and `restoreOnStartup` strategies. Without
restore-on-startup, rain proxies initialize at zero after an openHAB restart and previous totals are
not recovered. The rules are templates and have **not** been executed on your openHAB instance.

[`openhab/bresser-alerts.rules`](../openhab/bresser-alerts.rules) now sends link notifications from
`Decoded Link Offline`, not the 45-second diagnostic, and maintains a separate plausibility alert.

## History API additions

`GET /api/bresser/history` keeps its existing `resolution` and `limit` behavior. Every response now
also includes:

- `pressure_offset` and `rain_total_since_reset`.
- `records`, with `value` and Unix-epoch-millisecond `time` for each extreme.
- `wind_direction_5m`, with `samples`, `coverage_s`, and sixteen `bins`.
- `pressure_relative` in raw samples and five-minute aggregates, captured using the offset in effect
  when each sample was stored.

Missing values remain JSON `null`. Changing the offset does not rewrite older absolute or relative
samples and does not alter pressure tendency.

## Exact HTML dashboard mockup

Open [`docs/bresser-dashboard-mockup.html`](bresser-dashboard-mockup.html) in a JavaScript-capable
browser while preserving the repository's directory layout. It loads:

- `../esphome/web/bresser-dashboard.css`
- `../esphome/web/bresser-dashboard.js`

Those are the **same assets and generated DOM** used by the firmware page; the mockup is not a second
approximation. Its inline script supplies representative entity/history data and sets
`window.BRESSER_DASHBOARD_MOCKUP__ = true`. The connection badge explicitly says **Mockup**.

Mockup mode makes no EventSource, REST, or history requests and does not read or write browser
**weather history**. Offset and reset controls only demonstrate local behavior and report that no device
changed. Layout preferences are stored separately under the dynamic-layout key. The firmware never sets
the mockup flag and continues to display real entity data only.

The mockup specifies the complete layout: current metrics, Feels Like, absolute humidity and dew-point
spread, status strip, compass and wind rose, UV/rain/pressure panels, tendency labels, offset editor,
timestamped records and reset control, seven trend charts—including dual-axis moisture and RF history—
transmitter-change status, alerts, diagnostics, raw frames, responsive breakpoints, browser-history
control, and the five dynamic sections described below.

Rendered default-layout captures (all 1680 px wide) are included for visual review:
[overview](images/bresser-dashboard-mockup-overview.png) (1680 × 1050),
[trends](images/bresser-dashboard-mockup-trends.png) (1676 × 1471),
[diagnostics](images/bresser-dashboard-mockup-diagnostics.png) (1676 × 856), and
[full page](images/bresser-dashboard-mockup-full.png) (1680 × 2600).

![Rendered Bresser dashboard overview](images/bresser-dashboard-mockup-overview.png)

### Dynamic layout and persistence

The live page and mockup share five collapsible sections: **Station status**, **Current conditions**,
**Weather analytics**, **Trends**, and **Alerts & diagnostics**. **Edit layout** enables pointer/touch
drag handles and prevents accidental activation of the dimmed section content. A focused handle also
supports **Arrow Up**/**Arrow Down** reordering. The toolbar provides **Expand all**, **Collapse all**,
and confirmed **Reset layout** actions.

Order and collapsed state are versioned and saved in browser `localStorage` under
`bresser-weather-dashboard-layout-v1`. This is independent of the weather-history storage key. The layout
survives firmware/OTA updates on the same origin (scheme, hostname/IP, and port), without writing ESP32
flash; changing origin or browser, using private browsing, or clearing site data can reset it. Invalid or
duplicate saved section IDs are removed and newly introduced defaults are appended. If browser storage is
unavailable, changes last only for the session. Mockup layout preferences are intentionally saved too,
but mockup weather data remains isolated and makes no network requests.

### Live controls

The live page uses ESPHome's same-origin web-server routes:

- `POST /number/Pressure%20Offset/set?value=<hPa>`
- `POST /button/Reset%20Weather%20Records/press`

Normal ESPHome authentication/origin middleware applies when enabled. These controls do not bypass
authentication. LAN hardening remains a separate task; do not expose the receiver directly to the
internet.

## Verification

- `tests/run_analytics_tests.sh` covers full-window rain boundaries, counter resets, pressure offsets,
  formula values and domains, records/timestamps, histogram wrapping/expiry, plausibility
  non-destruction, link-offline timing, JSON fields, and bounded buffers.
- `tests/run_dashboard_tests.sh` checks JavaScript syntax, all 57 entity mappings, 121 unique/referenced
  DOM IDs, five-section dynamic-layout invariants, complete mockup entity coverage, local-only mockup
  assets, and CSS balance.
- Browser-domain jsdom checks cover SSE, REST fallback, raw-only suppression, previous analytics, new
  records/wind rose/pressure/rain rendering, exact control POST routes, and mockup zero-network behavior.
  Headless Chromium desktop and mobile-touch checks additionally cover collapse/expand, drag and keyboard
  reordering, reset, reload persistence, and recovery from malformed saved ordering; focused checks cover
  moisture values, dual-axis moisture/RF charts, transmitter status and pressure-tendency labels.
- Base and OLED-inclusive ESPHome configurations validate. Final firmware size and hardware-validation
  results are recorded in [`README.md`](../README.md) and [`12`](12-analytics-and-pressure.md).
