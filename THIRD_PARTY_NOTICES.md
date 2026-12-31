# Third-party notices and attribution

This repository includes third-party source code and protocol documentation. The notices below
record where that material came from and which license texts apply. They do not replace the
license texts, and they do not assert a new copyright ownership claim for any upstream author.

## 1. `esphome-bresser` — vendored ESPHome component

- **Upstream project:** [elemakil/esphome-bresser](https://github.com/elemakil/esphome-bresser).
- **Upstream owner/maintainer identified by the project:** `elemakil` (`CODEOWNERS` contains
  `@elemakil`). Upstream Git metadata names **Fabian Wilk** as author of the
  [initial component commit](https://github.com/elemakil/esphome-bresser/commit/594aeaa3bd2c343a459493d29ada7c3f600047c0);
  this notice records that attribution without making an additional ownership claim.
- **Vendored release:** tag **`v1.0.0`**, commit
  [`a415909a4973306ce429d46db9863c211161a778`](https://github.com/elemakil/esphome-bresser/tree/a415909a4973306ce429d46db9863c211161a778).
- **Local snapshot:** [`esphome/vendor/esphome-bresser/`](esphome/vendor/esphome-bresser/).
- **License:** **GNU General Public License v3.0 (GPL-3.0)**, as published by upstream. The complete
  upstream license is preserved at
  [`esphome/vendor/esphome-bresser/LICENSE`](esphome/vendor/esphome-bresser/LICENSE).
- **Upstream documentation and tests:** the complete snapshot is retained, including `README.md`,
  `CONTRIBUTING.md`, `docs/`, `examples/`, `tests/`, and the upstream AI-assistance disclosure.
- **Changes made for this integration:** none to the files in the upstream snapshot. The active
  firmware YAML fetches the component from GitHub at build time via `external_components` (pinned
  to tag `v1.0.0`) in
  [`esphome/bresser-xiao-esp32s3.yaml`](esphome/bresser-xiao-esp32s3.yaml); the read-only snapshot
  under `esphome/vendor/` is kept for attribution and reference. The `github://` URLs inside the
  vendored README and examples are preserved upstream documentation.

The upstream README attributes the component's radio-settings reference to
[matthias-bs/BresserWeatherSensorReceiver](https://github.com/matthias-bs/BresserWeatherSensorReceiver).
That reference is retained in the snapshot and in this project's credits; it is not relicensed here.

## 2. rtl_433 — original Bresser decoder and test vectors

The vendored file `components/bresser/bresser_decoder.cpp` states that it is a C++ port of
rtl_433's `src/devices/bresser_7in1.c` and preserves this upstream notice:

> Copyright (C) 2019 Christian W. Zuckschwerdt `<zany@triq.net>`
>
> GNU General Public License, version 2 or (at your option) any later version.

Accordingly:

- **Original decoder author:** **Christian W. Zuckschwerdt**, as stated in the upstream header.
- **Project and contributors:** [rtl_433](https://github.com/merbanan/rtl_433) and its contributors.
- **License:** **GPL-2.0-or-later** for the original decoder, as stated in that header. The complete
  GPL-2.0 license text is preserved at [`esphome/vendor/rtl_433-COPYING`](esphome/vendor/rtl_433-COPYING).
- **Reference source:** [`bresser_7in1.c`](https://github.com/merbanan/rtl_433/blob/15ac67bc9ee709a6fb0eb1e69cc660c7e43997ac/src/devices/bresser_7in1.c).
- **Test-vector provenance:** the vendored upstream `tests/README.md` and golden-file header identify
  rtl_433 commit **`15ac67bc9ee709a6fb0eb1e69cc660c7e43997ac`** for the 1556 recorded/synthetic
  test vectors. Those vectors and their attribution are retained unchanged in the snapshot.

The GPL-3.0 license supplied by `esphome-bresser` and the GPL-2.0-or-later notice in the ported
decoder are both preserved; neither notice has been removed or rewritten.

## 3. Other project material

- The Bresser dashboard files [`esphome/web/bresser-dashboard.css`](esphome/web/bresser-dashboard.css),
  [`esphome/web/bresser-dashboard.js`](esphome/web/bresser-dashboard.js), and
  [`docs/bresser-dashboard-mockup.html`](docs/bresser-dashboard-mockup.html) were created for this
  project and use no third-party charting library, web font, CDN, hosted frontend, or copied manual
  artwork. The mockup loads the same project-original assets as the firmware page.
- The analytics engine and history handler in [`esphome/includes/`](esphome/includes/) were created
  for this project. They use C++ standard-library facilities and ESPHome web-server interfaces; no
  third-party analytics or charting library is vendored.
- ESPHome itself, including its official `sx126x` radio component, remains an external build
  dependency; its source is not vendored or relicensed by this repository.
- Product names, Bresser documentation, and the station photograph remain attributed to their
  respective owners in [`README.md`](README.md) and the documentation.

## 4. Formula and manual references

- Wind chill uses the metric form of the formula documented by the
  [US National Weather Service](https://www.weather.gov/safety/cold-wind-chill-chart), only within
  its stated temperature/wind domain. Heat index uses the
  [NOAA/NWS Rothfusz regression](https://www.wpc.ncep.noaa.gov/html/heatindex_equation.shtml),
  including the documented high-humidity adjustment. These references describe mathematical formulas;
  no third-party source code or chart artwork is copied.
- Feature concepts and default plausibility ranges were reviewed from the user-supplied Bresser
  manual for models 7003200/7803200/7903200. Bresser documentation and product names remain the
  property of their respective owner. No manual pages or images are redistributed in this repository,
  and the manual's model numbers are not assumed to identify the user's station.

## Distribution and modifications

Keep the upstream `LICENSE`, `rtl_433-COPYING`, source headers, upstream README/attribution, and this
notice together when distributing the vendored material. If you modify the vendored files, preserve
the original notices and mark your changes as required by the applicable license. This file records
provenance and attribution; it is not a substitute for the license texts or legal advice.
