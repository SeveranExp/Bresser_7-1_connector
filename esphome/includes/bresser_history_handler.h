#pragma once

#include <algorithm>
#include <cstdlib>

#include "bresser_analytics.h"
#include "esphome/components/web_server_base/web_server_base.h"

class BresserHistoryHandler : public AsyncWebHandler {
 public:
  void set_analytics(BresserAnalytics *analytics) { analytics_ = analytics; }

  bool register_handler() {
    if (registered_) return true;
    if (analytics_ == nullptr) return false;
    auto *base = esphome::web_server_base::global_web_server_base;
    if (base == nullptr) return false;
    base->add_handler(this);
    registered_ = true;
    return true;
  }

  bool canHandle(AsyncWebServerRequest *request) const override {
    if (request->method() != HTTP_GET) return false;
#ifdef USE_ESP32
    char url_buffer[AsyncWebServerRequest::URL_BUF_SIZE];
    return request->url_to(url_buffer) == "/api/bresser/history";
#else
    return request->url() == "/api/bresser/history";
#endif
  }

  void handleRequest(AsyncWebServerRequest *request) override {
    if (analytics_ == nullptr) {
      request->send(503, "application/json", "{\"error\":\"analytics unavailable\"}");
      return;
    }
    const bool raw = request->hasParam("resolution") && request->arg("resolution") == "raw";
    size_t limit = raw ? 180 : BresserAnalytics::AGGREGATE_CAPACITY;
    if (request->hasParam("limit")) {
      const long requested = std::strtol(request->arg("limit").c_str(), nullptr, 10);
      if (requested > 0) limit = static_cast<size_t>(requested);
    }
    limit = std::min(limit, raw ? static_cast<size_t>(360) : BresserAnalytics::AGGREGATE_CAPACITY);

    AsyncResponseStream *response = request->beginResponseStream("application/json");
    response->addHeader("Cache-Control", "no-store");
    analytics_->write_history_json(raw, limit, [response](const std::string &chunk) {
      response->print(chunk.c_str());
    });
    request->send(response);
  }

  bool isRequestHandlerTrivial() const override { return false; }

 private:
  BresserAnalytics *analytics_{nullptr};
  bool registered_{false};
};

inline BresserHistoryHandler bresser_history_handler;
