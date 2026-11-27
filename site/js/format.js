/**
 * Display formatting shared by the chart, map, table and exports.
 *
 * Every time on the page is Western Indonesia Time (WIB, UTC+7), written
 * DD/MM/YYYY HH:mm. WIB has no daylight saving, so a fixed offset is exact and
 * needs no time-zone database. The model itself still runs on UTC six-hour
 * steps; only what people read is converted.
 */

import { getLocale, t } from './i18n.js';

export const WIB_OFFSET_MS = 7 * 3600 * 1000;
export const HOUR_MS = 3600 * 1000;
export const DAY_MS = 24 * HOUR_MS;

/** Each emulator cell is 2 m × 2 m. */
export const CELL_AREA_M2 = 4;

/** Areas at or above this are written in km² rather than m². */
const KM2_FROM_M2 = 100000;

const pad2 = (n) => String(n).padStart(2, '0');

/** A Date whose UTC fields read as WIB wall-clock fields. */
const wall = (date) => new Date(date.getTime() + WIB_OFFSET_MS);

/** DD/MM/YYYY in WIB. */
export function formatDate(date) {
  const w = wall(date);
  return `${pad2(w.getUTCDate())}/${pad2(w.getUTCMonth() + 1)}/${w.getUTCFullYear()}`;
}

/** HH:mm in WIB. */
export function formatClock(date) {
  const w = wall(date);
  return `${pad2(w.getUTCHours())}:${pad2(w.getUTCMinutes())}`;
}

/** DD/MM/YYYY HH:mm WIB. */
export function formatDateTime(date) {
  return `${formatDate(date)} ${formatClock(date)} WIB`;
}

/** YYYYMMDD-HHmm in WIB, for file names. */
export function fileStamp(date) {
  const w = wall(date);
  return `${w.getUTCFullYear()}${pad2(w.getUTCMonth() + 1)}${pad2(w.getUTCDate())}` +
    `-${pad2(w.getUTCHours())}${pad2(w.getUTCMinutes())}`;
}

/** Days since the epoch, counted in WIB - equal for two instants on the same WIB date. */
export function wibDayNumber(date) {
  return Math.floor((date.getTime() + WIB_OFFSET_MS) / DAY_MS);
}

/** The instant of 00:00 WIB on a WIB day number. */
export function wibMidnight(dayNumber) {
  return new Date(dayNumber * DAY_MS - WIB_OFFSET_MS);
}

const numberFormats = new Map();

/** A number in the page language's conventions (1,234.5 in English, 1.234,5 in Indonesian). */
export function formatNumber(value, digits = 0) {
  const tag = getLocale() === 'id' ? 'id-ID' : 'en-GB';
  const key = `${tag}|${digits}`;
  if (!numberFormats.has(key)) {
    numberFormats.set(key, new Intl.NumberFormat(tag, {
      minimumFractionDigits: digits, maximumFractionDigits: digits,
    }));
  }
  return numberFormats.get(key).format(value);
}

export const formatFlow = (flow) => `${formatNumber(flow, 1)} ${t('flowUnit')}`;
export const formatDepth = (metres) => `${formatNumber(metres, 2)} m`;

/** An area in m², switching to km² once m² would need six digits. */
export function formatArea(m2) {
  if (m2 >= KM2_FROM_M2) return `${formatNumber(m2 / 1e6, m2 >= 1e6 ? 2 : 3)} km²`;
  return `${formatNumber(Math.round(m2))} m²`;
}

/** Flooded area of a number of wet cells. */
export const formatCells = (cells) => formatArea(cells * CELL_AREA_M2);

/** A duration in hours: "18 h" up to two days, then "2.5 days". */
export function formatHours(hours) {
  if (hours < 48) return t('hoursShort', formatNumber(hours));
  return t('daysShort', formatNumber(hours / 24, hours % 24 ? 1 : 0));
}

/** How long ago, for a freshness readout. */
export function formatAgo(ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return t('agoJustNow');
  if (minutes < 90) return t('agoMinutes', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t('agoHours', hours);
  return t('agoDays', Math.floor(hours / 24));
}
