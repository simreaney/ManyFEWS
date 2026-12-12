/**
 * CSV export of the forecast.
 *
 * Values are written for machines - full stops for decimals whatever the page
 * language, English column names - while times follow the page's DD/MM/YYYY
 * HH:mm WIB convention, with an ISO 8601 UTC column alongside so nothing is
 * ambiguous when a spreadsheet guesses the date order. The header lines start
 * with '#' (pandas: read_csv(..., comment='#')).
 */

import { CELL_AREA_M2, formatClock, formatDate, formatDateTime } from './format.js';

function cell(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const row = (values) => values.map(cell).join(',');
const fixed = (value, digits) => (value === null || value === undefined ? '' : value.toFixed(digits));

/** Lines describing where the numbers came from and how current they are. */
function headerLines(info) {
  const lines = [
    '# ManyFEWS - Majalaya flood forecast',
    '# Times are WIB (UTC+7); time_utc is the same instant in ISO 8601 UTC.',
    `# Forecast issued (weather model run): ${info.runInfo ? `${formatDateTime(info.runInfo.initialisedAt)} - ${info.runInfo.model} ensemble via Open-Meteo` : 'unknown'}`,
    `# Flood forecast computed: ${formatDateTime(info.computedAt)}`,
    `# Valid until: ${formatDateTime(info.validUntil)}`,
    `# Exported: ${formatDateTime(info.exportedAt)}`,
    `# Scenario: ${info.storm ? `SYNTHETIC ${info.stormMm} mm storm on day ${info.stormDay} - NOT A REAL FORECAST` : 'live forecast'}`,
    `# Flooded area and depth columns are at the ${info.pct}th percentile; area = cells deeper than 1 cm x ${CELL_AREA_M2} m2 (2 x 2 m cells), river channel excluded.`,
    `# Flood threshold: ${info.threshold} m3/s`,
  ];
  if (info.freshness.level !== 'ok') {
    lines.push(`# DATA WARNING (${info.freshness.level === 'stale' ? 'out of date' : 'check before use'}):`);
    for (const reason of info.freshness.englishReasons) lines.push(`#   ${reason}`);
  } else {
    lines.push('# Data status: current at export time.');
  }
  return lines;
}

/**
 * Six-hourly rows: flow percentiles, and flooded area if the timeline is ready.
 *
 * @param {object} info export context (see app.js exportContext)
 * @param {{time: Date, p10: number, p33: number, p50: number, p66: number, p90: number}[]} steps
 * @param {object|null} timeline from computeTimeline
 */
export function sixHourlyCsv(info, steps, timeline) {
  const pct = info.pct;
  const lines = headerLines(info);
  lines.push(row([
    'time_utc', 'date_wib', 'time_wib',
    'flow_p10_m3s', 'flow_p33_m3s', 'flow_p50_m3s', 'flow_p66_m3s', 'flow_p90_m3s',
    `flooded_area_m2_p${pct}`, `max_depth_m_p${pct}`, 'p90_above_flood_threshold',
  ]));
  steps.forEach((s, i) => {
    lines.push(row([
      s.time.toISOString().replace('.000Z', 'Z'), formatDate(s.time), formatClock(s.time),
      fixed(s.p10, 2), fixed(s.p33, 2), fixed(s.p50, 2), fixed(s.p66, 2), fixed(s.p90, 2),
      timeline ? timeline.stepWet[i] * CELL_AREA_M2 : '',
      timeline ? fixed(timeline.stepMax[i], 2) : '',
      s.p90 >= info.threshold ? 'yes' : 'no',
    ]));
  });
  return lines.join('\r\n') + '\r\n';
}

/**
 * Daily rows, one per WIB calendar day.
 *
 * @param {{date: Date, steps: number, p50: number, p90: number, flooding: boolean, maxWet: number|null}[]} days
 */
export function dailyCsv(info, days) {
  const pct = info.pct;
  const lines = headerLines(info);
  lines.push(row([
    'date_wib', 'six_hour_steps', 'peak_flow_p50_m3s', 'peak_flow_p90_m3s',
    `max_flooded_area_m2_p${pct}`, 'status',
  ]));
  for (const d of days) {
    lines.push(row([
      formatDate(d.date), d.steps, fixed(d.p50, 2), fixed(d.p90, 2),
      d.maxWet === null ? '' : d.maxWet * CELL_AREA_M2,
      d.flooding ? 'flooding possible' : 'no flooding',
    ]));
  }
  return lines.join('\r\n') + '\r\n';
}

/** Hand the browser a file to save. A BOM makes Excel read the UTF-8 correctly. */
export function downloadText(filename, text, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['﻿', text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
