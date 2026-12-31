#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <mutex>
#include <vector>
#include <optional>
#include <string>
#include <utility>

class BresserAnalytics {
 public:
  static constexpr size_t RAW_CAPACITY = 360;
  static constexpr size_t AGGREGATE_CAPACITY = 288;
  static constexpr size_t PRESSURE_CAPACITY = 256;
  static constexpr uint32_t NOMINAL_FRAME_MS = 12000;
  static constexpr uint32_t LINK_WINDOW_MS = 15 * 60 * 1000;
  static constexpr uint32_t LINK_STALE_MS = 45 * 1000;
  static constexpr uint32_t LINK_OFFLINE_MS = 15 * 60 * 1000;
  static constexpr uint32_t WIND_WINDOW_MS = 10 * 60 * 1000;
  static constexpr uint32_t WIND_DIRECTION_WINDOW_MS = 5 * 60 * 1000;
  static constexpr uint32_t RAIN_EVENT_CLEAR_MS = 10 * 60 * 1000;
  static constexpr uint32_t PRESSURE_WINDOW_MS = 3 * 60 * 60 * 1000;
  static constexpr uint32_t PRESSURE_STALE_MS = 15 * 60 * 1000;
  static constexpr uint32_t CLOUD_COVER_STALE_MS = 90 * 60 * 1000;
  static constexpr uint32_t FORECAST_MIN_HISTORY_MS = 150 * 60 * 1000;
  static constexpr uint32_t FORECAST_REEVAL_MS = 10 * 60 * 1000;
  static constexpr float FORECAST_DEADBAND_HPA = 0.3f;
  static constexpr uint32_t AGGREGATE_INTERVAL_S = 300;

  struct WeatherSample {
    uint32_t time_ms{0};
    uint32_t epoch_s{0};
    float temperature{NAN};
    float humidity{NAN};
    float wind_speed{NAN};
    float wind_gust{NAN};
    float wind_direction{NAN};
    float rain{NAN};
    float uv{NAN};
    float illuminance{NAN};
    float rssi{NAN};
    float pressure{NAN};
    float pressure_relative{NAN};
  };

  struct Extreme {
    float value{NAN};
    uint32_t epoch_s{0};
    uint32_t time_ms{0};
  };

  struct Records {
    Extreme temperature_min;
    Extreme temperature_max;
    Extreme humidity_min;
    Extreme humidity_max;
    Extreme wind_gust_max;
    Extreme pressure_min;
    Extreme pressure_max;
    Extreme uv_max;
  };

  struct PlausibilityLimits {
    float temperature_min{-40.0f};
    float temperature_max{60.0f};
    float humidity_min{1.0f};
    float humidity_max{99.0f};
    float wind_min{0.0f};
    float wind_max{50.0f};
    float rain_min{0.0f};
    float rain_max{19999.0f};
    float uv_min{0.0f};
    float uv_max{16.0f};
    float illuminance_min{0.0f};
    float illuminance_max{200000.0f};
  };

  struct WindDirectionHistogram {
    std::array<uint16_t, 16> bins{};
    uint16_t samples{0};
    uint32_t coverage_s{0};
  };

  struct AggregateSample {
    uint32_t epoch_s{0};
    float temperature_sum{0};
    float humidity_sum{0};
    float wind_sum{0};
    float pressure_sum{0};
    float pressure_relative_sum{0};
    float rssi_sum{0};
    float rain_sum{0};
    float gust_max{NAN};
    float uv_max{NAN};
    uint16_t temperature_count{0};
    uint16_t humidity_count{0};
    uint16_t wind_count{0};
    uint16_t pressure_count{0};
    uint16_t pressure_relative_count{0};
    uint16_t rssi_count{0};
    uint16_t sample_count{0};
    float wind_dir_sin_sum{0};
    float wind_dir_cos_sum{0};
    uint16_t wind_dir_count{0};
  };

  struct PressureSample {
    uint32_t time_ms{0};
    uint32_t epoch_s{0};
    float hpa{NAN};
  };

  template<typename ReadingT>
  void process_reading(const ReadingT &reading, uint32_t now_ms, uint32_t epoch_s) {
    if (reading.type != 1) return;
    std::lock_guard<std::mutex> lock(mutex_);
    update_time_(now_ms, epoch_s);
    update_wind_lull_(value_(reading.wind_speed), now_ms);
    if (!have_transmitter_id_) {
      transmitter_id_ = reading.id;
      have_transmitter_id_ = true;
    } else if (reading.id != transmitter_id_) {
      previous_transmitter_id_ = transmitter_id_;
      transmitter_id_ = reading.id;
      if (transmitter_changes_ < std::numeric_limits<uint32_t>::max()) transmitter_changes_++;
    }

    WeatherSample sample;
    sample.time_ms = now_ms;
    sample.epoch_s = valid_epoch_(epoch_s) ? epoch_s : 0;
    sample.temperature = value_(reading.temperature);
    sample.humidity = value_(reading.humidity);
    sample.wind_speed = value_(reading.wind_speed);
    sample.wind_gust = value_(reading.wind_gust);
    sample.wind_direction = value_(reading.wind_direction);
    sample.rain = value_(reading.rain);
    sample.uv = value_(reading.uv_index);
    sample.illuminance = value_(reading.illuminance_lux);
    sample.rssi = reading.rssi;
    sample.pressure = pressure_current_();
    sample.pressure_relative = std::isfinite(sample.pressure) ? sample.pressure + pressure_offset_ : NAN;

    const float rain_delta = process_rain_(sample.rain, now_ms);
    update_weather_records_(sample);
    push_raw_(sample);
    if (sample.epoch_s != 0) add_weather_aggregate_(sample, rain_delta);
    decoded_frames_++;
    last_frame_ms_ = now_ms;
    has_frame_ = true;
    update_storm_watch_();
  }

  void set_pressure_offset(float offset) {
    if (!std::isfinite(offset) || offset < -100.0f || offset > 100.0f) return;
    std::lock_guard<std::mutex> lock(mutex_);
    pressure_offset_ = offset;
  }

  void set_plausibility_limits(const PlausibilityLimits &limits) {
    std::lock_guard<std::mutex> lock(mutex_);
    plausibility_limits_ = limits;
  }

  void reset_records() {
    std::lock_guard<std::mutex> lock(mutex_);
    records_ = Records{};
    rain_total_since_reset_ = 0.0f;
    rain_event_total_ = 0.0f;
    last_rain_event_total_ = 0.0f;
    rain_active_ = false;
  }

  void process_pressure(float hpa, uint32_t now_ms, uint32_t epoch_s) {
    if (!std::isfinite(hpa) || hpa < 300.0f || hpa > 1100.0f) return;
    std::lock_guard<std::mutex> lock(mutex_);
    update_time_(now_ms, epoch_s);

    bool push = pressure_count_ == 0;
    if (!push) {
      const PressureSample &latest = pressure_at_(pressure_count_ - 1);
      push = static_cast<uint32_t>(now_ms - latest.time_ms) >= 60000;
    }
    if (push) {
      PressureSample sample{now_ms, valid_epoch_(epoch_s) ? epoch_s : 0, hpa};
      pressure_samples_[pressure_next_] = sample;
      pressure_next_ = (pressure_next_ + 1) % PRESSURE_CAPACITY;
      if (pressure_count_ < PRESSURE_CAPACITY) pressure_count_++;
      if (sample.epoch_s != 0) add_pressure_aggregate_(sample, hpa + pressure_offset_);
    }
    have_pressure_ = true;
    last_pressure_hpa_ = hpa;
    last_pressure_ms_ = now_ms;
    update_extreme_min_(records_.pressure_min, hpa, now_ms, epoch_s);
    update_extreme_max_(records_.pressure_max, hpa, now_ms, epoch_s);
    update_storm_watch_();
  }

  void tick(uint32_t now_ms, uint32_t epoch_s) {
    std::lock_guard<std::mutex> lock(mutex_);
    update_time_(now_ms, epoch_s);
    if (rain_active_ && static_cast<uint32_t>(now_ms - last_rain_ms_) > RAIN_EVENT_CLEAR_MS) {
      last_rain_event_total_ = rain_event_total_;
      rain_active_ = false;
    }
    update_storm_watch_();
  }

  float rain_rate_5m() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_rate_(5 * 60 * 1000, 60 * 1000);
  }

  float rain_rate_1h() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_rate_(60 * 60 * 1000, 5 * 60 * 1000);
  }

  float rain_rate_10m() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_rate_(10 * 60 * 1000, 2 * 60 * 1000);
  }

  float rain_total_1h() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_total_(60 * 60 * 1000);
  }

  float rain_total_since_reset() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_total_since_reset_;
  }

  float rain_event_total() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_active_ ? rain_event_total_ : last_rain_event_total_;
  }

  bool rain_active() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return rain_active_;
  }

  float wind_speed_average() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return wind_speed_average_(WIND_WINDOW_MS, 60 * 1000);
  }

  float wind_gust_maximum() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return wind_gust_maximum_(WIND_WINDOW_MS, 60 * 1000);
  }

  float wind_direction_average() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return wind_direction_average_(WIND_WINDOW_MS, 60 * 1000);
  }

  WindDirectionHistogram wind_direction_histogram() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return wind_direction_histogram_();
  }

  float wind_gust_factor() const {
    std::lock_guard<std::mutex> lock(mutex_);
    const float average = wind_speed_average_(WIND_WINDOW_MS, 60 * 1000);
    const float gust = wind_gust_maximum_(WIND_WINDOW_MS, 60 * 1000);
    if (!std::isfinite(average) || !std::isfinite(gust) || average <= 0.3f) return NAN;
    return gust / average;
  }

  bool wind_lull() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return wind_lull_;
  }

  float decoded_frames() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return static_cast<float>(decoded_frames_);
  }

  float frame_loss_percent() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return frame_loss_percent_();
  }

  float frame_interval_average() const {
    std::lock_guard<std::mutex> lock(mutex_);
    float average = NAN;
    float jitter = NAN;
    frame_interval_stats_(average, jitter);
    return average;
  }

  float frame_jitter() const {
    std::lock_guard<std::mutex> lock(mutex_);
    float average = NAN;
    float jitter = NAN;
    frame_interval_stats_(average, jitter);
    return jitter;
  }

  float rssi_average() const {
    std::lock_guard<std::mutex> lock(mutex_);
    float average = NAN;
    float minimum = NAN;
    rssi_stats_(average, minimum);
    return average;
  }

  float rssi_minimum() const {
    std::lock_guard<std::mutex> lock(mutex_);
    float average = NAN;
    float minimum = NAN;
    rssi_stats_(average, minimum);
    return minimum;
  }

  bool link_stale() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return link_stale_();
  }

  bool link_offline() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return link_silent_(LINK_OFFLINE_MS);
  }

  float pressure() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return have_pressure_ ? last_pressure_hpa_ : NAN;
  }

  float pressure_offset() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return pressure_offset_;
  }

  float pressure_relative() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return have_pressure_ ? last_pressure_hpa_ + pressure_offset_ : NAN;
  }

  float wind_chill() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    return wind_chill_value_(sample.temperature, sample.wind_speed);
  }

  float heat_index() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    return heat_index_value_(sample.temperature, sample.humidity);
  }

  float feels_like() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    const float chill = wind_chill_value_(sample.temperature, sample.wind_speed);
    if (std::isfinite(chill)) return chill;
    const float heat = heat_index_value_(sample.temperature, sample.humidity);
    return std::isfinite(heat) ? heat : sample.temperature;
  }

  float dew_point() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    return dew_point_value_(sample.temperature, sample.humidity);
  }

  float absolute_humidity() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    return absolute_humidity_value_(sample.temperature, sample.humidity);
  }

  float dew_point_spread() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    const float dew_point = dew_point_value_(sample.temperature, sample.humidity);
    return std::isfinite(dew_point) && std::isfinite(sample.temperature) ? sample.temperature - dew_point : NAN;
  }

  float transmitter_changes() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return static_cast<float>(transmitter_changes_);
  }

  std::string transmitter_status() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!have_transmitter_id_) return "Waiting for transmitter";
    std::string status = "ID " + std::to_string(transmitter_id_);
    if (transmitter_changes_ == 0) return status + " · no change observed";
    status += " · " + std::to_string(transmitter_changes_) +
              (transmitter_changes_ == 1 ? " change" : " changes");
    return status + " · previous " + std::to_string(previous_transmitter_id_);
  }

  bool plausibility_warning() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return !plausibility_issues_().empty();
  }

  std::string plausibility_issues() const {
    std::lock_guard<std::mutex> lock(mutex_);
    const std::string issues = plausibility_issues_();
    return issues.empty() ? "None" : issues;
  }

  float pressure_rate() const {
    std::lock_guard<std::mutex> lock(mutex_);
    float slope = NAN;
    pressure_slope_(30 * 60 * 1000, 3, slope);
    return slope;
  }

  float pressure_tendency() const {
    std::lock_guard<std::mutex> lock(mutex_);
    float slope = NAN;
    if (!pressure_slope_(2 * 60 * 60 * 1000, 4, slope)) return NAN;
    return slope * 3.0f;
  }

  bool pressure_stale() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return pressure_stale_();
  }

  bool pressure_falling_fast() const {
    std::lock_guard<std::mutex> lock(mutex_);
    const float tendency = pressure_tendency_();
    return std::isfinite(tendency) && tendency <= -3.0f;
  }

  bool storm_watch() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return storm_watch_;
  }

  // --- Cloud cover (MQTT/openHAB feed, 90 min staleness) ---
  void process_cloud_cover(float percent, uint32_t now_ms, uint32_t epoch_s) {
    if (!std::isfinite(percent) || percent < 0.0f || percent > 100.0f) return;
    std::lock_guard<std::mutex> lock(mutex_);
    update_time_(now_ms, epoch_s);
    have_cloud_cover_ = true;
    last_cloud_cover_ = percent;
    last_cloud_cover_ms_ = now_ms;
  }

  bool cloud_cover_stale() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!have_cloud_cover_) return true;
    return static_cast<uint32_t>(now_ms_ - last_cloud_cover_ms_) > CLOUD_COVER_STALE_MS;
  }

  float cloud_cover() const {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!have_cloud_cover_ || cloud_cover_stale_()) return NAN;
    return last_cloud_cover_;
  }

  // --- Wind shift over 6 h: STEADY / VEERING / BACKING ---
  std::string wind_shift_6h() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return wind_shift_6h_();
  }

  // --- Temperature rate over the last hour (degC/h) ---
  float temperature_rate_1h() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return temperature_rate_1h_();
  }

  // --- Local forecasting: Sager primary, Zambretti fallback ---
  float forecast_code() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return forecast_code_();
  }

  std::string weather_forecast() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return weather_forecast_();
  }

  std::string forecast_source() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return forecast_source_();
  }

  // --- Microclimate nowcasts ---
  bool fog_risk() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return fog_risk_();
  }

  bool frost_risk() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return frost_risk_();
  }

  float raw_sample_count() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return static_cast<float>(raw_count_);
  }

  float aggregate_sample_count() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return static_cast<float>(aggregate_count_);
  }

  Records records() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return records_;
  }

  template<typename Emit>
  void write_history_json(bool raw, size_t limit, Emit &&emit) const {
    limit = std::max<size_t>(1, limit);
    // Snapshot everything the serializer needs while holding the lock, then
    // release it before formatting/emitting so HTTP never blocks RF ingestion.
    std::string header;
    std::vector<WeatherSample> raw_slice;
    std::vector<AggregateSample> aggregate_slice;
    {
      std::lock_guard<std::mutex> lock(mutex_);
      header.reserve(512);
      header += "{\"resolution\":\"";
      header += raw ? "raw" : "5m";
      header += "\",\"time_base\":\"epoch_ms\",\"raw_samples\":";
      append_uint_(header, raw_count_);
      header += ",\"aggregate_samples\":";
      append_uint_(header, aggregate_count_);
      header += ",\"pressure_offset\":";
      append_float_(header, pressure_offset_);
      header += ",\"rain_total_since_reset\":";
      append_float_(header, rain_total_since_reset_);
      header += ",\"records\":{";
      append_record_(header, "temperature_min", records_.temperature_min);
      header += ',';
      append_record_(header, "temperature_max", records_.temperature_max);
      header += ',';
      append_record_(header, "humidity_min", records_.humidity_min);
      header += ',';
      append_record_(header, "humidity_max", records_.humidity_max);
      header += ',';
      append_record_(header, "wind_gust_max", records_.wind_gust_max);
      header += ',';
      append_record_offset_(header, "pressure_min", records_.pressure_min, pressure_offset_);
      header += ',';
      append_record_offset_(header, "pressure_max", records_.pressure_max, pressure_offset_);
      header += ',';
      append_record_(header, "uv_max", records_.uv_max);
      header += "},\"wind_direction_5m\":{";
      const WindDirectionHistogram histogram = wind_direction_histogram_();
      header += "\"samples\":";
      append_uint_(header, histogram.samples);
      header += ",\"coverage_s\":";
      append_uint_(header, histogram.coverage_s);
      header += ",\"bins\":[";
      for (size_t i = 0; i < histogram.bins.size(); i++) {
        if (i != 0) header += ',';
        append_uint_(header, histogram.bins[i]);
      }
      header += "]},\"samples\":[";
      if (raw) {
        size_t valid = 0;
        for (size_t i = 0; i < raw_count_; i++) {
          if (raw_at_(i).epoch_s != 0) valid++;
        }
        raw_slice.reserve(std::min(valid, limit));
        size_t skip = valid > limit ? valid - limit : 0;
        for (size_t i = 0; i < raw_count_; i++) {
          const WeatherSample &sample = raw_at_(i);
          if (sample.epoch_s == 0) continue;
          if (skip > 0) {
            skip--;
            continue;
          }
          raw_slice.push_back(sample);
        }
      } else {
        const size_t begin = aggregate_count_ > limit ? aggregate_count_ - limit : 0;
        aggregate_slice.reserve(aggregate_count_ - begin);
        for (size_t i = begin; i < aggregate_count_; i++) aggregate_slice.push_back(aggregate_at_(i));
      }
    }

    std::string out = std::move(header);
    out.reserve(2560);
    bool first = true;
    if (raw) {
      for (const WeatherSample &sample : raw_slice) {
        if (!first) out += ',';
        first = false;
        out += "{\"time\":";
        append_uint_(out, static_cast<uint64_t>(sample.epoch_s) * 1000ULL);
        out += ",\"temperature\":";
        append_float_(out, sample.temperature);
        out += ",\"humidity\":";
        append_float_(out, sample.humidity);
        out += ",\"wind_speed\":";
        append_float_(out, sample.wind_speed);
        out += ",\"wind_gust\":";
        append_float_(out, sample.wind_gust);
        out += ",\"wind_direction\":";
        append_float_(out, sample.wind_direction);
        out += ",\"rain\":";
        append_float_(out, sample.rain);
        out += ",\"uv\":";
        append_float_(out, sample.uv);
        out += ",\"illuminance\":";
        append_float_(out, sample.illuminance);
        out += ",\"rssi\":";
        append_float_(out, sample.rssi);
        out += ",\"pressure\":";
        append_float_(out, sample.pressure);
        out += ",\"pressure_relative\":";
        append_float_(out, sample.pressure_relative);
        out += '}';
        if (out.size() >= 2048) {
          emit(out);
          out.clear();
        }
      }
    } else {
      for (const AggregateSample &sample : aggregate_slice) {
        if (!first) out += ',';
        first = false;
        out += "{\"time\":";
        append_uint_(out, static_cast<uint64_t>(sample.epoch_s) * 1000ULL);
        out += ",\"temperature\":";
        append_float_(out, average_(sample.temperature_sum, sample.temperature_count));
        out += ",\"humidity\":";
        append_float_(out, average_(sample.humidity_sum, sample.humidity_count));
        out += ",\"wind_speed\":";
        append_float_(out, average_(sample.wind_sum, sample.wind_count));
        out += ",\"wind_gust\":";
        append_float_(out, sample.gust_max);
        out += ",\"rain\":";
        append_float_(out, sample.rain_sum);
        out += ",\"pressure\":";
        append_float_(out, average_(sample.pressure_sum, sample.pressure_count));
        out += ",\"pressure_relative\":";
        append_float_(out, average_(sample.pressure_relative_sum, sample.pressure_relative_count));
        out += ",\"rssi\":";
        append_float_(out, average_(sample.rssi_sum, sample.rssi_count));
        out += ",\"uv\":";
        append_float_(out, sample.uv_max);
        out += ",\"samples\":";
        append_uint_(out, sample.sample_count);
        out += '}';
        if (out.size() >= 2048) {
          emit(out);
          out.clear();
        }
      }
    }
    out += "]}";
    emit(out);
  }
  std::string history_json(bool raw = false, size_t limit = AGGREGATE_CAPACITY) const {
    std::string result;
    write_history_json(raw, limit, [&result](const std::string &chunk) { result += chunk; });
    return result;
  }

 private:
  template<typename T>
  static float value_(const std::optional<T> &value) {
    return value.has_value() ? static_cast<float>(*value) : NAN;
  }

  static constexpr double PI = 3.14159265358979323846;

  static bool valid_epoch_(uint32_t epoch_s) { return epoch_s >= 1609459200UL; }

  static bool within_(uint32_t time_ms, uint32_t now_ms, uint32_t window_ms) {
    return static_cast<uint32_t>(now_ms - time_ms) <= window_ms;
  }

  static float average_(float sum, uint16_t count) { return count == 0 ? NAN : sum / count; }

  static void append_uint_(std::string &out, uint64_t value) {
    char buffer[24];
    std::snprintf(buffer, sizeof(buffer), "%llu", static_cast<unsigned long long>(value));
    out += buffer;
  }

  static void append_float_(std::string &out, float value) {
    if (!std::isfinite(value)) {
      out += "null";
      return;
    }
    char buffer[32];
    std::snprintf(buffer, sizeof(buffer), "%.3f", static_cast<double>(value));
    out += buffer;
  }

  static void append_record_offset_(std::string &out, const char *name, const Extreme &record, float offset) {
    Extreme shifted = record;
    if (std::isfinite(shifted.value) && std::isfinite(offset)) shifted.value += offset;
    append_record_(out, name, shifted);
  }

  static void append_record_(std::string &out, const char *name, const Extreme &record) {
    out += '"';
    out += name;
    out += "\":{\"value\":";
    append_float_(out, record.value);
    out += ",\"time\":";
    if (valid_epoch_(record.epoch_s)) {
      append_uint_(out, static_cast<uint64_t>(record.epoch_s) * 1000ULL);
    } else {
      out += "null";
    }
    out += '}';
  }

  static void update_extreme_min_(Extreme &record, float value, uint32_t now_ms, uint32_t epoch_s) {
    if (!std::isfinite(value) || (std::isfinite(record.value) && value >= record.value)) return;
    record.value = value;
    record.time_ms = now_ms;
    record.epoch_s = valid_epoch_(epoch_s) ? epoch_s : 0;
  }

  static void update_extreme_max_(Extreme &record, float value, uint32_t now_ms, uint32_t epoch_s) {
    if (!std::isfinite(value) || (std::isfinite(record.value) && value <= record.value)) return;
    record.value = value;
    record.time_ms = now_ms;
    record.epoch_s = valid_epoch_(epoch_s) ? epoch_s : 0;
  }

  void update_weather_records_(const WeatherSample &sample) {
    update_extreme_min_(records_.temperature_min, sample.temperature, sample.time_ms, sample.epoch_s);
    update_extreme_max_(records_.temperature_max, sample.temperature, sample.time_ms, sample.epoch_s);
    update_extreme_min_(records_.humidity_min, sample.humidity, sample.time_ms, sample.epoch_s);
    update_extreme_max_(records_.humidity_max, sample.humidity, sample.time_ms, sample.epoch_s);
    update_extreme_max_(records_.wind_gust_max, sample.wind_gust, sample.time_ms, sample.epoch_s);
    update_extreme_max_(records_.uv_max, sample.uv, sample.time_ms, sample.epoch_s);
  }

  void update_time_(uint32_t now_ms, uint32_t epoch_s) {
    if (!has_started_) {
      started_ms_ = now_ms;
      has_started_ = true;
    }
    now_ms_ = now_ms;
    if (valid_epoch_(epoch_s)) epoch_s_ = epoch_s;
  }

  const WeatherSample &raw_at_(size_t logical_index) const {
    const size_t oldest = raw_count_ == RAW_CAPACITY ? raw_next_ : 0;
    return raw_samples_[(oldest + logical_index) % RAW_CAPACITY];
  }

  const AggregateSample &aggregate_at_(size_t logical_index) const {
    const size_t oldest = aggregate_count_ == AGGREGATE_CAPACITY ? aggregate_next_ : 0;
    return aggregates_[(oldest + logical_index) % AGGREGATE_CAPACITY];
  }

  const PressureSample &pressure_at_(size_t logical_index) const {
    const size_t oldest = pressure_count_ == PRESSURE_CAPACITY ? pressure_next_ : 0;
    return pressure_samples_[(oldest + logical_index) % PRESSURE_CAPACITY];
  }

  void push_raw_(const WeatherSample &sample) {
    raw_samples_[raw_next_] = sample;
    raw_next_ = (raw_next_ + 1) % RAW_CAPACITY;
    if (raw_count_ < RAW_CAPACITY) raw_count_++;
  }

  AggregateSample &aggregate_for_(uint32_t epoch_s) {
    const uint32_t bucket = epoch_s / AGGREGATE_INTERVAL_S;
    if (aggregate_count_ > 0 && bucket == latest_aggregate_bucket_) {
      return aggregates_[(aggregate_next_ + AGGREGATE_CAPACITY - 1) % AGGREGATE_CAPACITY];
    }
    if (aggregate_count_ > 0 && bucket < latest_aggregate_bucket_) {
      const uint32_t behind = latest_aggregate_bucket_ - bucket;
      if (behind > 12) {
        // >1 h backward clock jump: history is no longer aligned, reset.
        aggregate_count_ = 0;
        aggregate_next_ = 0;
      } else {
        // Small backward NTP step (<=1 h): keep history, reuse the latest bucket.
        return aggregates_[(aggregate_next_ + AGGREGATE_CAPACITY - 1) % AGGREGATE_CAPACITY];
      }
    }
    AggregateSample sample{};
    sample.epoch_s = bucket * AGGREGATE_INTERVAL_S;
    aggregates_[aggregate_next_] = sample;
    const size_t index = aggregate_next_;
    aggregate_next_ = (aggregate_next_ + 1) % AGGREGATE_CAPACITY;
    if (aggregate_count_ < AGGREGATE_CAPACITY) aggregate_count_++;
    latest_aggregate_bucket_ = bucket;
    return aggregates_[index];
  }

  static void add_sum_(float &sum, uint16_t &count, float value) {
    if (!std::isfinite(value)) return;
    sum += value;
    count++;
  }

  static void add_max_(float &target, float value) {
    if (!std::isfinite(value)) return;
    if (!std::isfinite(target) || value > target) target = value;
  }

  void add_weather_aggregate_(const WeatherSample &sample, float rain_delta) {
    AggregateSample &aggregate = aggregate_for_(sample.epoch_s);
    if (std::isfinite(sample.wind_direction) && std::isfinite(sample.wind_speed) && sample.wind_speed >= 1.0f) {
      const double rad = sample.wind_direction * PI / 180.0;
      aggregate.wind_dir_sin_sum += static_cast<float>(std::sin(rad));
      aggregate.wind_dir_cos_sum += static_cast<float>(std::cos(rad));
      aggregate.wind_dir_count++;
    }
    add_sum_(aggregate.temperature_sum, aggregate.temperature_count, sample.temperature);
    add_sum_(aggregate.humidity_sum, aggregate.humidity_count, sample.humidity);
    add_sum_(aggregate.wind_sum, aggregate.wind_count, sample.wind_speed);
    add_sum_(aggregate.rssi_sum, aggregate.rssi_count, sample.rssi);
    add_max_(aggregate.gust_max, sample.wind_gust);
    add_max_(aggregate.uv_max, sample.uv);
    if (std::isfinite(rain_delta) && rain_delta > 0) aggregate.rain_sum += rain_delta;
    aggregate.sample_count++;
  }

  void add_pressure_aggregate_(const PressureSample &sample, float relative_hpa) {
    AggregateSample &aggregate = aggregate_for_(sample.epoch_s);
    add_sum_(aggregate.pressure_sum, aggregate.pressure_count, sample.hpa);
    add_sum_(aggregate.pressure_relative_sum, aggregate.pressure_relative_count, relative_hpa);
  }

  float process_rain_(float counter, uint32_t now_ms) {
    if (!std::isfinite(counter)) return 0.0f;
    float delta = 0.0f;
    if (have_rain_counter_ && std::isfinite(last_rain_counter_)) {
      if (counter >= last_rain_counter_) {
        delta = counter - last_rain_counter_;
        if (delta < 0.05f) delta = 0.0f;
        if (delta >= 0.05f) {
          if (!rain_active_) {
            rain_active_ = true;
            rain_event_total_ = 0.0f;
          }
          rain_event_total_ += delta;
          rain_total_since_reset_ += delta;
          last_rain_event_total_ = rain_event_total_;
          last_rain_ms_ = now_ms;
        }
      } else {
        last_rain_event_total_ = rain_event_total_;
        rain_event_total_ = 0.0f;
        rain_active_ = false;
      }
    }
    have_rain_counter_ = true;
    last_rain_counter_ = counter;
    return delta;
  }

  float rain_rate_(uint32_t window_ms, uint32_t minimum_coverage_ms) const {
    if (raw_count_ == 0) return NAN;
    bool have_previous = false;
    float previous = NAN;
    bool have_window_sample = false;
    uint32_t oldest_time = now_ms_;
    float rain_sum = 0.0f;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      const float counter = sample.rain;
      const bool in_window = within_(sample.time_ms, now_ms_, window_ms);
      if (in_window && std::isfinite(counter)) {
        if (!have_window_sample) oldest_time = sample.time_ms;
        have_window_sample = true;
        if (have_previous && std::isfinite(previous) && counter >= previous) rain_sum += counter - previous;
      }
      if (std::isfinite(counter)) {
        previous = counter;
        have_previous = true;
      }
    }
    if (!have_window_sample) return NAN;
    const uint32_t coverage = static_cast<uint32_t>(now_ms_ - oldest_time);
    if (coverage < minimum_coverage_ms) return NAN;
    return rain_sum * 3600000.0f / coverage;
  }

  float rain_total_(uint32_t window_ms) const {
    if (raw_count_ == 0) return NAN;
    bool have_previous = false;
    float previous = NAN;
    bool have_window_sample = false;
    uint32_t oldest_age = 0;
    uint32_t newest_age = std::numeric_limits<uint32_t>::max();
    float rain_sum = 0.0f;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      const float counter = sample.rain;
      if (std::isfinite(counter)) {
        const uint32_t age = static_cast<uint32_t>(now_ms_ - sample.time_ms);
        oldest_age = std::max(oldest_age, age);
        newest_age = std::min(newest_age, age);
        if (age < window_ms) {
          have_window_sample = true;
          if (have_previous && std::isfinite(previous) && counter >= previous) rain_sum += counter - previous;
        }
        previous = counter;
        have_previous = true;
      }
    }
    if (!have_window_sample || oldest_age < window_ms || newest_age > LINK_STALE_MS) return NAN;
    return rain_sum;
  }

  float wind_speed_average_(uint32_t window_ms, uint32_t minimum_coverage_ms) const {
    double sum = 0;
    size_t count = 0;
    uint32_t oldest_time = now_ms_;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, window_ms) || !std::isfinite(sample.wind_speed)) continue;
      if (count == 0) oldest_time = sample.time_ms;
      sum += sample.wind_speed;
      count++;
    }
    if (count < 2 || static_cast<uint32_t>(now_ms_ - oldest_time) < minimum_coverage_ms) return NAN;
    return static_cast<float>(sum / count);
  }

  float wind_gust_maximum_(uint32_t window_ms, uint32_t minimum_coverage_ms) const {
    float maximum = NAN;
    size_t count = 0;
    uint32_t oldest_time = now_ms_;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, window_ms) || !std::isfinite(sample.wind_gust)) continue;
      if (count == 0) oldest_time = sample.time_ms;
      add_max_(maximum, sample.wind_gust);
      count++;
    }
    if (count < 2 || static_cast<uint32_t>(now_ms_ - oldest_time) < minimum_coverage_ms) return NAN;
    return maximum;
  }

  float wind_direction_average_(uint32_t window_ms, uint32_t minimum_coverage_ms) const {
    double sin_sum = 0;
    double cos_sum = 0;
    size_t count = 0;
    uint32_t oldest_time = now_ms_;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, window_ms) || !std::isfinite(sample.wind_direction)) continue;
      if (count == 0) oldest_time = sample.time_ms;
      const double radians = sample.wind_direction * PI / 180.0;
      sin_sum += std::sin(radians);
      cos_sum += std::cos(radians);
      count++;
    }
    if (count < 2 || static_cast<uint32_t>(now_ms_ - oldest_time) < minimum_coverage_ms) return NAN;
    if (std::hypot(sin_sum, cos_sum) < 0.01) return NAN;
    float direction = std::atan2(sin_sum, cos_sum) * 180.0f / PI;
    if (direction < 0) direction += 360.0f;
    return direction;
  }

  WindDirectionHistogram wind_direction_histogram_() const {
    WindDirectionHistogram histogram;
    uint32_t oldest_time = now_ms_;
    uint32_t newest_time = now_ms_;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, WIND_DIRECTION_WINDOW_MS) ||
          !std::isfinite(sample.wind_direction)) {
        continue;
      }
      if (histogram.samples == 0) oldest_time = sample.time_ms;
      newest_time = sample.time_ms;
      float direction = std::fmod(sample.wind_direction, 360.0f);
      if (direction < 0) direction += 360.0f;
      const size_t bin = static_cast<size_t>(std::floor((direction + 11.25f) / 22.5f)) % 16;
      if (histogram.bins[bin] < std::numeric_limits<uint16_t>::max()) histogram.bins[bin]++;
      if (histogram.samples < std::numeric_limits<uint16_t>::max()) histogram.samples++;
    }
    if (histogram.samples > 1) {
      histogram.coverage_s = static_cast<uint32_t>(newest_time - oldest_time) / 1000;
    }
    return histogram;
  }

  void update_wind_lull_(float speed, uint32_t now_ms) {
    if (!std::isfinite(speed)) {
      wind_lull_ = false;
      lull_count_ = 0;
      return;
    }
    const float baseline = wind_speed_average_at_(5 * 60 * 1000, 60 * 1000, now_ms);
    if (!std::isfinite(baseline) || baseline < 1.0f) {
      wind_lull_ = false;
      lull_count_ = 0;
      return;
    }
    if (wind_lull_) {
      if (speed >= baseline * 0.75f) {
        wind_lull_ = false;
        lull_count_ = 0;
      }
      return;
    }
    if (speed <= baseline * 0.5f) {
      lull_count_++;
      if (lull_count_ >= 2) wind_lull_ = true;
    } else {
      lull_count_ = 0;
    }
  }

  float wind_speed_average_at_(uint32_t window_ms, uint32_t minimum_coverage_ms, uint32_t now_ms) const {
    double sum = 0;
    size_t count = 0;
    uint32_t oldest_time = now_ms;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms, window_ms) || !std::isfinite(sample.wind_speed)) continue;
      if (count == 0) oldest_time = sample.time_ms;
      sum += sample.wind_speed;
      count++;
    }
    if (count < 2 || static_cast<uint32_t>(now_ms - oldest_time) < minimum_coverage_ms) return NAN;
    return static_cast<float>(sum / count);
  }

  float frame_loss_percent_() const {
    size_t count = 0;
    uint32_t oldest_time = now_ms_;
    uint32_t newest_time = now_ms_;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, LINK_WINDOW_MS)) continue;
      if (count == 0) oldest_time = sample.time_ms;
      newest_time = sample.time_ms;
      count++;
    }
    if (count < 2) return NAN;
    const uint32_t span = static_cast<uint32_t>(newest_time - oldest_time);
    if (span < 2 * NOMINAL_FRAME_MS) return NAN;
    const uint32_t expected = span / NOMINAL_FRAME_MS + 1;
    if (expected <= count) return 0.0f;
    return std::min(100.0f, 100.0f * static_cast<float>(expected - count) / expected);
  }

  void frame_interval_stats_(float &average, float &jitter) const {
    average = NAN;
    jitter = NAN;
    bool have_previous = false;
    uint32_t previous_time = 0;
    double sum = 0;
    double square_sum = 0;
    size_t count = 0;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (have_previous && within_(sample.time_ms, now_ms_, LINK_WINDOW_MS)) {
        const uint32_t interval = static_cast<uint32_t>(sample.time_ms - previous_time);
        if (interval >= 2000 && interval <= 300000) {
          sum += interval;
          square_sum += static_cast<double>(interval) * interval;
          count++;
        }
      }
      previous_time = sample.time_ms;
      have_previous = true;
    }
    if (count < 2) return;
    const double mean = sum / count;
    const double variance = std::max(0.0, square_sum / count - mean * mean);
    average = static_cast<float>(mean / 1000.0);
    jitter = static_cast<float>(std::sqrt(variance) / 1000.0);
  }

  void rssi_stats_(float &average, float &minimum) const {
    average = NAN;
    minimum = NAN;
    double sum = 0;
    size_t count = 0;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, LINK_WINDOW_MS) || !std::isfinite(sample.rssi)) continue;
      sum += sample.rssi;
      if (!std::isfinite(minimum) || sample.rssi < minimum) minimum = sample.rssi;
      count++;
    }
    if (count > 0) average = static_cast<float>(sum / count);
  }

  bool link_silent_(uint32_t threshold_ms) const {
    if (!has_started_) return false;
    if (!has_frame_) return static_cast<uint32_t>(now_ms_ - started_ms_) > threshold_ms;
    return static_cast<uint32_t>(now_ms_ - last_frame_ms_) > threshold_ms;
  }

  bool link_stale_() const { return link_silent_(LINK_STALE_MS); }

  float pressure_current_() const {
    if (!have_pressure_ || pressure_stale_()) return NAN;
    return last_pressure_hpa_;
  }

  bool pressure_stale_() const {
    if (!have_pressure_) return true;
    return static_cast<uint32_t>(now_ms_ - last_pressure_ms_) > PRESSURE_STALE_MS;
  }

  bool pressure_slope_(uint32_t minimum_coverage_ms, size_t minimum_samples, float &slope) const {
    slope = NAN;
    if (pressure_stale_() || pressure_count_ < minimum_samples) return false;
    size_t count = 0;
    uint32_t first_time = now_ms_;
    uint32_t last_time = now_ms_;
    for (size_t i = 0; i < pressure_count_; i++) {
      const PressureSample &sample = pressure_at_(i);
      if (!within_(sample.time_ms, now_ms_, PRESSURE_WINDOW_MS)) continue;
      if (count == 0) first_time = sample.time_ms;
      last_time = sample.time_ms;
      count++;
    }
    if (count < minimum_samples) return false;
    const uint32_t coverage = static_cast<uint32_t>(last_time - first_time);
    if (coverage < minimum_coverage_ms) return false;

    double mean_x = 0;
    double mean_y = 0;
    for (size_t i = 0; i < pressure_count_; i++) {
      const PressureSample &sample = pressure_at_(i);
      if (!within_(sample.time_ms, now_ms_, PRESSURE_WINDOW_MS)) continue;
      mean_x += static_cast<uint32_t>(sample.time_ms - first_time) / 3600000.0;
      mean_y += sample.hpa;
    }
    mean_x /= count;
    mean_y /= count;
    double numerator = 0;
    double denominator = 0;
    for (size_t i = 0; i < pressure_count_; i++) {
      const PressureSample &sample = pressure_at_(i);
      if (!within_(sample.time_ms, now_ms_, PRESSURE_WINDOW_MS)) continue;
      const double x = static_cast<uint32_t>(sample.time_ms - first_time) / 3600000.0 - mean_x;
      numerator += x * (sample.hpa - mean_y);
      denominator += x * x;
    }
    if (denominator <= 0) return false;
    slope = static_cast<float>(numerator / denominator);
    return std::isfinite(slope);
  }

  float pressure_tendency_() const {
    float slope = NAN;
    if (!pressure_slope_(2 * 60 * 60 * 1000, 4, slope)) return NAN;
    return slope * 3.0f;
  }

  static float dew_point_value_(float temperature, float humidity) {
    if (!std::isfinite(temperature) || !std::isfinite(humidity) ||
        temperature <= -237.7f || humidity <= 0.0f || humidity > 100.0f) {
      return NAN;
    }
    const double alpha = (17.27 * static_cast<double>(temperature)) / (237.7 + temperature) +
                         std::log(static_cast<double>(humidity) / 100.0);
    const double denominator = 17.27 - alpha;
    if (std::fabs(denominator) < 0.000001) return NAN;
    const double dew_point = (237.7 * alpha) / denominator;
    return std::isfinite(dew_point) ? static_cast<float>(dew_point) : NAN;
  }

  static float absolute_humidity_value_(float temperature, float humidity) {
    if (!std::isfinite(temperature) || !std::isfinite(humidity) ||
        temperature <= -237.7f || humidity <= 0.0f || humidity > 100.0f) {
      return NAN;
    }
    const double saturation_hpa = 6.112 * std::exp((17.27 * static_cast<double>(temperature)) /
                                                   (237.7 + temperature));
    const double vapor_hpa = saturation_hpa * static_cast<double>(humidity) / 100.0;
    const double humidity_gm3 = 216.7 * vapor_hpa / (273.15 + temperature);
    return std::isfinite(humidity_gm3) ? static_cast<float>(humidity_gm3) : NAN;
  }

  static float wind_chill_value_(float temperature, float wind_speed) {
    if (!std::isfinite(temperature) || !std::isfinite(wind_speed) || temperature > 10.0f) return NAN;
    const float kmh = wind_speed * 3.6f;
    if (kmh <= 4.8f) return NAN;
    const double power = std::pow(static_cast<double>(kmh), 0.16);
    const double chill = 13.12 + 0.6215 * temperature - 11.37 * power +
                         0.3965 * temperature * power;
    return std::isfinite(chill) ? static_cast<float>(chill) : NAN;
  }

  static float heat_index_value_(float temperature, float humidity) {
    if (!std::isfinite(temperature) || !std::isfinite(humidity) ||
        temperature < 27.0f || humidity < 40.0f) {
      return NAN;
    }
    const double fahrenheit = static_cast<double>(temperature) * 9.0 / 5.0 + 32.0;
    const double r = humidity;
    double index = 0.5 * (fahrenheit + 61.0 + (fahrenheit - 68.0) * 1.2 + r * 0.094);
    index = (index + fahrenheit) * 0.5;
    if (index >= 80.0) {
      index = -42.379 + 2.04901523 * fahrenheit + 10.14333127 * r -
              0.22475541 * fahrenheit * r - 0.00683783 * fahrenheit * fahrenheit -
              0.05481717 * r * r + 0.00122874 * fahrenheit * fahrenheit * r +
              0.00085282 * fahrenheit * r * r -
              0.00000199 * fahrenheit * fahrenheit * r * r;
      if (r > 85.0 && fahrenheit >= 80.0 && fahrenheit <= 87.0) {
        index += ((r - 85.0) / 10.0) * ((87.0 - fahrenheit) / 5.0);
      }
    }
    const double celsius = (index - 32.0) * 5.0 / 9.0;
    return std::isfinite(celsius) ? static_cast<float>(celsius) : NAN;
  }

  static void append_issue_(std::string &issues, const char *name) {
    if (!issues.empty()) issues += ", ";
    issues += name;
  }

  static bool outside_(float value, float minimum, float maximum) {
    return std::isfinite(value) && (value < minimum || value > maximum);
  }

  std::string plausibility_issues_() const {
    std::string issues;
    if (raw_count_ == 0) return issues;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    const PlausibilityLimits &limits = plausibility_limits_;
    if (outside_(sample.temperature, limits.temperature_min, limits.temperature_max)) {
      append_issue_(issues, "temperature");
    }
    if (outside_(sample.humidity, limits.humidity_min, limits.humidity_max)) {
      append_issue_(issues, "humidity");
    }
    if (outside_(sample.wind_speed, limits.wind_min, limits.wind_max)) {
      append_issue_(issues, "wind speed");
    }
    if (outside_(sample.wind_gust, limits.wind_min, limits.wind_max)) {
      append_issue_(issues, "wind gust");
    }
    if (outside_(sample.rain, limits.rain_min, limits.rain_max)) {
      append_issue_(issues, "rain counter");
    }
    if (outside_(sample.uv, limits.uv_min, limits.uv_max)) {
      append_issue_(issues, "UV index");
    }
    if (outside_(sample.illuminance, limits.illuminance_min, limits.illuminance_max)) {
      append_issue_(issues, "illuminance");
    }
    return issues;
  }

  void update_storm_watch_() {
    const float tendency = pressure_tendency_();
    if (!std::isfinite(tendency)) {
      storm_watch_ = false;
      return;
    }
    const float gust = wind_gust_maximum_(WIND_WINDOW_MS, 60 * 1000);
    const float rain = rain_rate_(5 * 60 * 1000, 60 * 1000);
    const bool confirmed = (std::isfinite(gust) && gust >= 10.8f) || (std::isfinite(rain) && rain >= 2.5f);
    if (!storm_watch_) {
      storm_watch_ = tendency <= -3.0f && confirmed;
      return;
    }
    const bool still_confirmed = (std::isfinite(gust) && gust >= 9.0f) || (std::isfinite(rain) && rain >= 1.5f);
    if (tendency > -2.0f || !still_confirmed) storm_watch_ = false;
  }


  // --- cloud cover ---
  bool cloud_cover_stale_() const {
    if (!have_cloud_cover_) return true;
    return static_cast<uint32_t>(now_ms_ - last_cloud_cover_ms_) > CLOUD_COVER_STALE_MS;
  }

  float cloud_cover_now_() const {
    if (!have_cloud_cover_ || cloud_cover_stale_()) return NAN;
    return last_cloud_cover_;
  }

  // --- circular helpers ---
  static float circular_mean_deg_(float sin_sum, float cos_sum, uint16_t count) {
    if (count == 0) return NAN;
    const double mean = std::atan2(sin_sum / count, cos_sum / count) * 180.0 / PI;
    return static_cast<float>((mean + 360.0) - std::floor((mean + 360.0) / 360.0) * 360.0);
  }

  float aggregate_wind_mean_(uint32_t min_age_s, uint32_t max_age_s) const {
    float sin_sum = 0, cos_sum = 0;
    uint32_t count = 0;
    for (size_t i = 0; i < aggregate_count_; i++) {
      const AggregateSample &agg = aggregate_at_(i);
      if (agg.wind_dir_count == 0) continue;
      const uint32_t age = epoch_s_ > agg.epoch_s ? epoch_s_ - agg.epoch_s : 0;
      if (age < min_age_s || age > max_age_s) continue;
      sin_sum += agg.wind_dir_sin_sum;
      cos_sum += agg.wind_dir_cos_sum;
      count += agg.wind_dir_count;
    }
    if (count == 0) return NAN;
    return circular_mean_deg_(sin_sum, cos_sum, static_cast<uint16_t>(std::min<uint32_t>(count, 65535)));
  }

  std::string wind_shift_6h_() const {
    if (wind_speed_average_(60 * 60 * 1000, 60 * 1000) < 1.0f || !std::isfinite(wind_speed_average_(60 * 60 * 1000, 60 * 1000))) {
      // calm or unknown wind: vane is parked, report steady
      const float avg = wind_speed_average_(60 * 60 * 1000, 60 * 1000);
      if (!std::isfinite(avg) || avg < 1.0f) return "STEADY";
    }
    const float recent = aggregate_wind_mean_(0, 60 * 60);
    const float past = aggregate_wind_mean_(180 * 60, 360 * 60);
    if (!std::isfinite(recent) || !std::isfinite(past)) return "STEADY";
    float shift = recent - past;
    while (shift > 180.0f) shift -= 360.0f;
    while (shift < -180.0f) shift += 360.0f;
    if (shift >= 30.0f) return "VEERING";
    if (shift <= -30.0f) return "BACKING";
    return "STEADY";
  }

  float temperature_rate_1h_() const {
    // linear slope over raw samples within the last 75 min, needing >= 45 min span
    size_t count = 0;
    uint32_t first_time = now_ms_, last_time = 0;
    double mean_x = 0, mean_y = 0;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, 75 * 60 * 1000)) continue;
      if (!std::isfinite(sample.temperature)) continue;
      if (count == 0) first_time = sample.time_ms;
      last_time = sample.time_ms;
      mean_x += static_cast<double>(sample.time_ms - first_time) / 3600000.0;
      mean_y += sample.temperature;
      count++;
    }
    if (count < 2) return NAN;
    const uint32_t span = static_cast<uint32_t>(last_time - first_time);
    if (span < 45 * 60 * 1000) return NAN;
    mean_x /= count;
    mean_y /= count;
    double num = 0, den = 0;
    for (size_t i = 0; i < raw_count_; i++) {
      const WeatherSample &sample = raw_at_(i);
      if (!within_(sample.time_ms, now_ms_, 75 * 60 * 1000) || !std::isfinite(sample.temperature)) continue;
      const double x = static_cast<double>(sample.time_ms - first_time) / 3600000.0 - mean_x;
      num += x * (sample.temperature - mean_y);
      den += x * x;
    }
    if (den <= 0) return NAN;
    const float slope = static_cast<float>(num / den);
    return std::isfinite(slope) ? slope : NAN;
  }

  float latest_temperature_() const {
    for (size_t i = raw_count_; i > 0; i--) {
      const WeatherSample &sample = raw_at_(i - 1);
      if (std::isfinite(sample.temperature)) return sample.temperature;
    }
    return NAN;
  }

  // --- forecasting ---
  bool forecast_ready_() const {
    if (pressure_stale_()) return false;
    float slope = NAN;
    if (!pressure_slope_(FORECAST_MIN_HISTORY_MS, 4, slope)) return false;
    return std::isfinite(slope);
  }

  static int wind_dir_index_(float degrees) {
    if (!std::isfinite(degrees)) return -1;
    float d = degrees;
    while (d < 0) d += 360.0f;
    while (d >= 360.0f) d -= 360.0f;
    return static_cast<int>(std::lround(d / 22.5f)) % 16;
  }

  bool warm_half_year_() const {
    if (!valid_epoch_(epoch_s_)) return true;
    // calendar month from epoch (UTC): Apr-Sep = warm half-year
    const uint32_t days = epoch_s_ / 86400;
    const uint32_t year = 1970 + days / 365;  // approximation is fine for month extraction below
    (void) year;
    // compute month via civil-from-days
    const uint32_t z = days + 719468;
    const uint32_t era = z / 146097;
    const uint32_t doe = z - era * 146097;
    const uint32_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    const uint32_t y = yoe + era * 400;
    const uint32_t doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    const uint32_t mp = (5 * doy + 2) / 153;
    const uint32_t month = mp < 10 ? mp + 3 : mp - 9;
    (void) y;
    return month >= 4 && month <= 9;
  }

  // Zambretti wind-direction pressure offset (hPa), northern hemisphere.
  // Southerly/westerly winds accompany unsettled weather (negative offset).
  static float zambretti_wind_offset_(int dir_index, bool warm) {
    if (dir_index < 0) return 0.0f;
    static const float cool[16] = {2.0f, 1.5f, 0.5f, -0.5f, -1.5f, -2.5f, -3.0f, -2.5f,
                                    -1.5f, -0.5f, 0.5f, 1.5f, 2.0f, 2.5f, 3.0f, 2.5f};
    static const float warm_t[16] = {1.0f, 0.5f, 0.0f, -0.5f, -1.0f, -1.5f, -2.0f, -1.5f,
                                      -1.0f, -0.5f, 0.0f, 0.5f, 1.0f, 1.5f, 1.5f, 1.0f};
    return warm ? warm_t[dir_index] : cool[dir_index];
  }

  static const char *zambretti_text_(int code) {
    static const char *texts[26] = {
      "Settled fine", "Fine, becoming unsettled", "Unsettled, rain later", "Showery, becoming unsettled",
      "Unsettled, rain at times", "Rain at times, worsening", "Stormy, rain", "Very unsettled, violent storms",
      "Fine, possibly showers", "Fairly fine, improving", "Fine, showers later", "Showery, improving",
      "Fairly fine, showers", "Unsettled, rain", "Rain, stormy", "Very stormy with much rain",
      "Fine, dry", "Fairly fine, fine later", "Fine, becoming fine", "Settled fine, dry",
      "Fine, possible showers", "Showers, fine later", "Unsettled, rain at times", "Stormy, rain",
      "Very unsettled, rain", "Settled fine"
    };
    if (code < 0 || code > 25) return "Unknown";
    return texts[code];
  }

  // Zambretti code 0..25 (A..Z); NAN when not ready. Applies deadband + calm gating.
  float pressure_relative_now_() const {
    return have_pressure_ ? last_pressure_hpa_ + pressure_offset_ : NAN;
  }

  float dew_point_now_() const {
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    return dew_point_value_(sample.temperature, sample.humidity);
  }

  float dew_point_spread_now_() const {
    if (raw_count_ == 0) return NAN;
    const WeatherSample &sample = raw_at_(raw_count_ - 1);
    const float dp = dew_point_value_(sample.temperature, sample.humidity);
    return std::isfinite(dp) && std::isfinite(sample.temperature) ? sample.temperature - dp : NAN;
  }

  float zambretti_code_() const {
    if (!forecast_ready_()) return NAN;
    const float pressure = pressure_relative_now_();
    if (!std::isfinite(pressure)) return NAN;
    const float tendency = pressure_tendency_();
    if (!std::isfinite(tendency)) return NAN;
    const float wind = wind_speed_average_(60 * 60 * 1000, 60 * 1000);
    float wind_offset = 0.0f;
    if (std::isfinite(wind) && wind >= 1.0f) {
      const float dir = wind_direction_average_(60 * 60 * 1000, 60 * 1000);
      wind_offset = zambretti_wind_offset_(wind_dir_index_(dir), warm_half_year_());
    }
    const float z = (pressure - 1000.0f) * 2.0f + tendency + wind_offset;
    int code = static_cast<int>(std::lround((z + 20.0f) / 40.0f * 25.0f));
    if (code < 0) code = 0;
    if (code > 25) code = 25;
    return static_cast<float>(code);
  }

  // Sager Weathercaster (simplified northern-hemisphere rule set).
  std::string sager_outlook_() const {
    const float cover = cloud_cover_now_();
    const float tendency = pressure_tendency_();
    const float wind = wind_speed_average_(60 * 60 * 1000, 60 * 1000);
    const std::string shift = wind_shift_6h_();
    const bool calm = !std::isfinite(wind) || wind < 1.0f;
    const float dir = wind_direction_average_(60 * 60 * 1000, 60 * 1000);
    const int dir_index = calm ? -1 : wind_dir_index_(dir);

    enum Sky { CLEAR, PARTLY, MOSTLY, OVERCAST, RAIN };
    Sky sky = RAIN;
    if (!rain_active_) {
      if (!std::isfinite(cover) || cover < 25.0f) sky = CLEAR;
      else if (cover < 55.0f) sky = PARTLY;
      else if (cover < 85.0f) sky = MOSTLY;
      else sky = OVERCAST;
    }
    enum Tend { FALL_FAST, FALL, STEADY, RISE, RISE_FAST };
    Tend tend = STEADY;
    if (std::isfinite(tendency)) {
      if (tendency <= -3.0f) tend = FALL_FAST;
      else if (tendency <= -1.5f) tend = FALL;
      else if (tendency >= 3.0f) tend = RISE_FAST;
      else if (tendency >= 1.5f) tend = RISE;
    }
    const bool southerly = dir_index >= 0 && (dir_index >= 5 && dir_index <= 11);  // E..W through S

    if (sky == RAIN) return (tend <= FALL) ? "Unsettled, rain later" : "Showery, becoming unsettled";
    if (tend == FALL_FAST) return (sky >= MOSTLY) ? "Stormy, rain" : "Unsettled, rain later";
    if (tend == FALL) {
      if (sky == OVERCAST) return "Rain, stormy";
      if (sky == MOSTLY) return "Unsettled, rain at times";
      if (southerly || shift == "BACKING") return "Showery, becoming unsettled";
      return "Unsettled, rain later";
    }
    if (tend == RISE_FAST || tend == RISE) {
      if (sky == CLEAR) return "Settled fine";
      if (sky == PARTLY) return (shift == "VEERING") ? "Fairly fine, improving" : "Fairly fine, showers later";
      return "Fine, becoming fine";
    }
    // steady
    if (sky == CLEAR) return "Settled fine";
    if (sky == PARTLY) return "Fairly fine";
    if (sky == MOSTLY) return "Fine, possibly showers";
    return "Fine, dry";
  }

  struct ForecastState {
    std::string text{"Calibrating"};
    std::string source{"Calibrating"};
    float code{NAN};
    uint32_t evaluated_ms{0};
    float evaluated_hpa{NAN};
  };

  // Computes and publishes (with hysteresis) the forecast. Caller holds mutex_.
  void update_forecast_() const {
    ForecastState next;
    if (!forecast_ready_()) {
      next = ForecastState{};
    } else if (!cloud_cover_stale_()) {
      next.source = "Sager";
      next.text = sager_outlook_();
      next.code = zambretti_code_();
    } else {
      next.source = "Zambretti";
      next.code = zambretti_code_();
      next.text = zambretti_text_(static_cast<int>(next.code));
    }
    const bool leaving_calibrating = forecast_.text == "Calibrating" && next.text != "Calibrating";
    const bool due = static_cast<uint32_t>(now_ms_ - forecast_.evaluated_ms) >= FORECAST_REEVAL_MS;
    const float pressure = pressure_relative_now_();
    const bool pressure_moved = std::isfinite(pressure) && std::isfinite(forecast_.evaluated_hpa) &&
                              std::fabs(pressure - forecast_.evaluated_hpa) > FORECAST_DEADBAND_HPA;
    if (next.text != forecast_.text && (leaving_calibrating || due || pressure_moved)) {
      forecast_ = next;
      forecast_.evaluated_ms = now_ms_;
      forecast_.evaluated_hpa = pressure;
    } else if (forecast_.text == "Calibrating" && next.text == "Calibrating") {
      forecast_.evaluated_ms = now_ms_;
    }
  }

  float forecast_code_() const {
    update_forecast_();
    return forecast_.code;
  }

  std::string weather_forecast_() const {
    update_forecast_();
    return forecast_.text;
  }

  std::string forecast_source_() const {
    update_forecast_();
    return forecast_.source;
  }

  bool fog_risk_() const {
    if (rain_active_) return false;
    const float spread = dew_point_spread_now_();
    if (!std::isfinite(spread) || spread > 2.0f) return false;
    const float wind = wind_speed_average_(60 * 60 * 1000, 60 * 1000);
    if (!std::isfinite(wind) || wind >= 2.5f) return false;
    const float rate = temperature_rate_1h_();
    if (std::isfinite(rate)) return rate <= 0.2f;
    return spread <= 1.2f;
  }

  bool frost_risk_() const {
    const float temperature = latest_temperature_();
    if (!std::isfinite(temperature) || temperature > 5.0f) return false;
    const float dp = dew_point_now_();
    if (!std::isfinite(dp) || dp > 1.0f) return false;
    const float wind = wind_speed_average_(60 * 60 * 1000, 60 * 1000);
    if (!std::isfinite(wind) || wind >= 2.0f) return false;
    const float rate = temperature_rate_1h_();
    if (!std::isfinite(rate) || rate >= -0.5f) return false;
    if (cloud_cover_stale_()) return true;
    const float cover = cloud_cover_now_();
    return !std::isfinite(cover) || cover < 50.0f;
  }

  mutable std::mutex mutex_;
  std::array<WeatherSample, RAW_CAPACITY> raw_samples_{};
  std::array<AggregateSample, AGGREGATE_CAPACITY> aggregates_{};
  std::array<PressureSample, PRESSURE_CAPACITY> pressure_samples_{};
  size_t raw_next_{0};
  size_t raw_count_{0};
  size_t aggregate_next_{0};
  size_t aggregate_count_{0};
  size_t pressure_next_{0};
  size_t pressure_count_{0};
  uint32_t latest_aggregate_bucket_{0};
  uint32_t now_ms_{0};
  uint32_t started_ms_{0};
  uint32_t epoch_s_{0};
  bool has_started_{false};
  uint32_t decoded_frames_{0};
  uint32_t last_frame_ms_{0};
  bool has_frame_{false};
  bool have_rain_counter_{false};
  float last_rain_counter_{NAN};
  bool rain_active_{false};
  float rain_event_total_{0};
  float last_rain_event_total_{0};
  uint32_t last_rain_ms_{0};
  bool wind_lull_{false};
  uint8_t lull_count_{0};
  bool have_transmitter_id_{false};
  uint16_t transmitter_id_{0};
  uint16_t previous_transmitter_id_{0};
  uint32_t transmitter_changes_{0};
  bool have_pressure_{false};
  bool have_cloud_cover_{false};
  float last_cloud_cover_{NAN};
  uint32_t last_cloud_cover_ms_{0};
  mutable ForecastState forecast_;
  float last_pressure_hpa_{NAN};
  uint32_t last_pressure_ms_{0};
  float pressure_offset_{0.0f};
  Records records_{};
  PlausibilityLimits plausibility_limits_{};
  float rain_total_since_reset_{0.0f};
  bool storm_watch_{false};
};

inline BresserAnalytics bresser_analytics;
