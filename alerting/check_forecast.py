#!/usr/bin/env python3
"""
Serverless flood alert checker.

Fetches the Open-Meteo ensemble forecast, runs the ManyFEWS hydrology model,
and sends SMS alerts via Twilio when river flow or rainfall thresholds are
exceeded.  Designed to run as a GitHub Actions scheduled workflow.

Configuration:
    alerting/config.json   — thresholds, message template, percentile
    Environment variables  — Twilio credentials and recipient phone numbers

Set ALERT_DRY_RUN=1 to log what would be sent without calling Twilio.
"""

import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from manyfews_core import (
    fetch_forecast,
    fetch_history,
    load_parameters,
    run_ensemble,
    spin_up,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("flood_alert")

SCRIPT_DIR = Path(__file__).resolve().parent
CONFIG_PATH = SCRIPT_DIR / "config.json"
REPO_ROOT = SCRIPT_DIR.parent


def load_config():
    with open(CONFIG_PATH) as f:
        return json.load(f)


def ensure_data_dir():
    """Point the core library at Data/ if it can't find it by walking up."""
    if os.environ.get("MANYFEWS_DATA_DIR"):
        return
    data_candidate = REPO_ROOT / "Data"
    if data_candidate.is_dir():
        os.environ["MANYFEWS_DATA_DIR"] = str(data_candidate)


def get_phone_numbers():
    raw = os.environ.get("ALERT_PHONE_NUMBERS", "")
    numbers = [n.strip() for n in raw.split(",") if n.strip()]
    if not numbers:
        logger.warning("ALERT_PHONE_NUMBERS is empty — no recipients configured")
    return numbers


def run_forecast(percentile):
    logger.info("Loading hydrology parameters")
    params = load_parameters()

    logger.info("Fetching historical weather for spin-up (~29 days)")
    history = fetch_history()

    logger.info("Spinning up model")
    state = spin_up(history, params)

    logger.info("Fetching ensemble forecast")
    forecast = fetch_forecast()

    logger.info("Running ensemble through hydrology model")
    ens = run_ensemble(forecast, state, params)

    pct_values = ens.percentiles(pcts=(float(percentile),))
    flow_by_step = pct_values[:, 0]

    rainfall_by_step = ens.median_rainfall()

    return ens.times, flow_by_step, rainfall_by_step


def format_time(dt64):
    ts = (dt64 - np.datetime64("1970-01-01T00:00:00")) / np.timedelta64(1, "s")
    return datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime("%b %d %H:%M UTC")


def check_thresholds(config, times, flows, rainfall):
    alerts = []
    thresholds = config["thresholds"]

    flow_threshold = thresholds.get("river_flow_m3s")
    if flow_threshold is not None:
        peak_idx = int(np.argmax(flows))
        peak_flow = float(flows[peak_idx])
        logger.info(
            "Peak river flow (p%d): %.1f m3/s (threshold: %.1f)",
            config.get("percentile", 90),
            peak_flow,
            flow_threshold,
        )
        if peak_flow >= flow_threshold:
            exceeded = flows >= flow_threshold
            start = times[np.argmax(exceeded)]
            end = times[len(exceeded) - 1 - np.argmax(exceeded[::-1])]
            alerts.append({
                "metric": f"River flow (p{config.get('percentile', 90)})",
                "value": f"{peak_flow:.1f} m3/s",
                "threshold": f"{flow_threshold:.1f} m3/s",
                "start": format_time(start),
                "end": format_time(end),
            })

    rain_threshold = thresholds.get("rainfall_mm_day")
    if rain_threshold is not None:
        peak_idx = int(np.argmax(rainfall))
        peak_rain = float(rainfall[peak_idx])
        logger.info(
            "Peak rainfall (median): %.1f mm/day (threshold: %.1f)",
            peak_rain,
            rain_threshold,
        )
        if peak_rain >= rain_threshold:
            exceeded = rainfall >= rain_threshold
            start = times[np.argmax(exceeded)]
            end = times[len(exceeded) - 1 - np.argmax(exceeded[::-1])]
            alerts.append({
                "metric": "Rainfall (median ensemble)",
                "value": f"{peak_rain:.1f} mm/day",
                "threshold": f"{rain_threshold:.1f} mm/day",
                "start": format_time(start),
                "end": format_time(end),
            })

    return alerts


def _redact(number):
    return f"***{number[-4:]}" if len(number) >= 4 else "***"


def send_sms(phone_numbers, message, dry_run=False):
    if dry_run:
        logger.info("DRY RUN — would send to %d number(s): %s", len(phone_numbers), message)
        return True

    from twilio.rest import Client

    account_sid = os.environ["TWILIO_ACCOUNT_SID"]
    auth_token = os.environ["TWILIO_AUTH_TOKEN"]
    from_number = os.environ["TWILIO_PHONE_NUMBER"]

    client = Client(account_sid, auth_token)
    successes = 0
    for number in phone_numbers:
        try:
            client.messages.create(body=message, from_=from_number, to=number)
            logger.info("Sent SMS to %s", _redact(number))
            successes += 1
        except Exception as e:
            logger.error("Failed to send SMS to %s: %s", _redact(number), e)
    return successes > 0


def main():
    ensure_data_dir()
    config = load_config()
    phone_numbers = get_phone_numbers()
    dry_run = os.environ.get("ALERT_DRY_RUN", "").strip() in ("1", "true", "yes")

    if dry_run:
        logger.info("Dry-run mode enabled — no SMS will be sent")

    times, flows, rainfall = run_forecast(config.get("percentile", 90))

    alerts = check_thresholds(config, times, flows, rainfall)

    if not alerts:
        logger.info("No thresholds exceeded — no alerts to send")
        return

    logger.info("%d threshold(s) exceeded", len(alerts))
    template = config.get(
        "alert_message",
        "ManyFEWS Alert: {metric} forecast to reach {value} "
        "(threshold: {threshold}) between {start} and {end}.",
    )
    site_url = config.get("site_url", "")

    any_sent = False
    for alert in alerts:
        message = template.format(site_url=site_url, **alert)
        logger.info("Alert: %s", message)
        if phone_numbers:
            if send_sms(phone_numbers, message, dry_run=dry_run):
                any_sent = True
        else:
            logger.warning("No phone numbers configured — alert not sent")

    if phone_numbers and not any_sent and not dry_run:
        logger.error("All SMS sends failed")
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        logger.exception("Flood alert check failed")
        sys.exit(1)
