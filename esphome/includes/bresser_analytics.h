#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <limits>
#include <mutex>
#include <optional>
#include <string>
#include <utility>

class BresserAnalytics {
 public:
  static constexpr size_t RAW_CAPACITY = 720;
  static constexpr size_t AGGREGATE_CAPACITY = 288;
  static constexpr size_t PRESSURE_CAPACITY = 256;
  static constexpr uint32_t NOMINAL_FRAME_MS = 12000;
  static constexpr uint32_t LINK_WINDOW_MS = 15 * 60 * 1000;
  static constexpr uint32_t LINK_STALE_MS = 45 * 1000;
  static constexpr uint32_t WIND_WINDOW_MS = 10 * 60 * 1000;
  static constexpr uint32_t RAIN_EVENT_CLEAR_MS = 10 * 60 * 1000;
  static constexpr uint32_t PRESSURE_WINDOW_MS = 3 * 60 * 60 * 1000;
  static constexpr uint32_t PRESSURE_STALE_MS = 15 * 60 * 1000;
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
  };

  struct AggregateSample {
    uint32_t epoch_s{0};
    float temperature_sum{0};
    float humidity_sum{0};
    float wind_sum{0};
    float pressure_sum{0};
    float rssi_sum{0};
    float rain_sum{0};
    float gust_max{NAN};
    float uv_max{NAN};
    uint16_t temperature_count{0};
    uint16_t humidity_count{0};
    uint16_t wind_count{0};
    uint16_t pressure_count{0};
    uint16_t rssi_count{0};
    uint16_t sample_count{0};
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

    const float rain_delta = process_rain_(sample.rain, now_ms);
    push_raw_(sample);
    if (sample.epoch_s != 0) add_weather_aggregate_(sample, rain_delta);
    decoded_frames_++;
    last_frame_ms_ = now_ms;
    has_frame_ = true;
    update_storm_watch_();
  }

  void process_pressure(float hpa, uint32_t now_ms, uint32_t epoch_s) {
    if (!std::isfinite(hpa) || hpa < 300.0f || hpa > 1100.0f) return;
    std::lock_guard<std::mutex> lock(mutex_);
    update_time_(now_ms, epoch_s);

    bool push = pressure_count_ == 0;
    if (!push) {
      const PressureSample &latest = pressure_at_(pressure_count_ - 1);
      push = hpa != latest.hpa || static_cast<uint32_t>(now_ms - latest.time_ms) >= 60000;
    }
    if (push) {
      PressureSample sample{now_ms, valid_epoch_(epoch_s) ? epoch_s : 0, hpa};
      pressure_samples_[pressure_next_] = sample;
      pressure_next_ = (pressure_next_ + 1) % PRESSURE_CAPACITY;
      if (pressure_count_ < PRESSURE_CAPACITY) pressure_count_++;
      if (sample.epoch_s != 0) add_pressure_aggregate_(sample);
    }
    have_pressure_ = true;
    last_pressure_hpa_ = hpa;
    last_pressure_ms_ = now_ms;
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

  float pressure() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return have_pressure_ ? last_pressure_hpa_ : NAN;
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

  float raw_sample_count() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return static_cast<float>(raw_count_);
  }

  float aggregate_sample_count() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return static_cast<float>(aggregate_count_);
  }

  template<typename Emit>
  void write_history_json(bool raw, size_t limit, Emit &&emit) const {
    std::lock_guard<std::mutex> lock(mutex_);
    limit = std::max<size_t>(1, limit);
    std::string out;
    out.reserve(512);
    out += "{\"resolution\":\"";
    out += raw ? "raw" : "5m";
    out += "\",\"time_base\":\"epoch_ms\",\"raw_samples\":";
    append_uint_(out, raw_count_);
    out += ",\"aggregate_samples\":";
    append_uint_(out, aggregate_count_);
    out += ",\"samples\":[";
    emit(out);
    out.clear();

    bool first = true;
    if (raw) {
      size_t valid = 0;
      for (size_t i = 0; i < raw_count_; i++) {
        if (raw_at_(i).epoch_s != 0) valid++;
      }
      size_t skip = valid > limit ? valid - limit : 0;
      for (size_t i = 0; i < raw_count_; i++) {
        const WeatherSample &sample = raw_at_(i);
        if (sample.epoch_s == 0) continue;
        if (skip > 0) {
          skip--;
          continue;
        }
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
        out += '}';
        if (out.size() >= 2048) {
          emit(out);
          out.clear();
        }
      }
    } else {
      const size_t start = aggregate_count_ > limit ? aggregate_count_ - limit : 0;
      for (size_t i = start; i < aggregate_count_; i++) {
        const AggregateSample &sample = aggregate_at_(i);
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
      aggregate_count_ = 0;
      aggregate_next_ = 0;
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
    add_sum_(aggregate.temperature_sum, aggregate.temperature_count, sample.temperature);
    add_sum_(aggregate.humidity_sum, aggregate.humidity_count, sample.humidity);
    add_sum_(aggregate.wind_sum, aggregate.wind_count, sample.wind_speed);
    add_sum_(aggregate.rssi_sum, aggregate.rssi_count, sample.rssi);
    add_max_(aggregate.gust_max, sample.wind_gust);
    add_max_(aggregate.uv_max, sample.uv);
    if (std::isfinite(rain_delta) && rain_delta > 0) aggregate.rain_sum += rain_delta;
    aggregate.sample_count++;
  }

  void add_pressure_aggregate_(const PressureSample &sample) {
    AggregateSample &aggregate = aggregate_for_(sample.epoch_s);
    add_sum_(aggregate.pressure_sum, aggregate.pressure_count, sample.hpa);
  }

  float process_rain_(float counter, uint32_t now_ms) {
    if (!std::isfinite(counter)) return 0.0f;
    float delta = 0.0f;
    if (have_rain_counter_ && std::isfinite(last_rain_counter_)) {
      if (counter >= last_rain_counter_) {
        delta = counter - last_rain_counter_;
        if (delta > 0) {
          if (!rain_active_) {
            rain_active_ = true;
            rain_event_total_ = 0.0f;
          }
          rain_event_total_ += delta;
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

  bool link_stale_() const {
    if (!has_started_) return false;
    if (!has_frame_) return static_cast<uint32_t>(now_ms_ - started_ms_) > LINK_STALE_MS;
    return static_cast<uint32_t>(now_ms_ - last_frame_ms_) > LINK_STALE_MS;
  }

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
  bool have_pressure_{false};
  float last_pressure_hpa_{NAN};
  uint32_t last_pressure_ms_{0};
  bool storm_watch_{false};
};

inline BresserAnalytics bresser_analytics;
