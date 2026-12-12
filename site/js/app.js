/**
 * Orchestration for the static ManyFEWS site.
 *
 * Fetches live weather, runs the catchment model and the flood emulator, and
 * renders a flow chart, a flood map and a daily table. No server is involved
 * at any point. The page keeps checking Open-Meteo for new model runs, and says
 * plainly when what it shows is late, incomplete or out of date.
 */

import { FloodEmulator } from './emulator.js';
import { generateRiverFlows } from './hydrology.js';
import {
  fetchForecast, fetchHistory, fetchRunInfo, injectStorm, isContinuous, reconcileMembers, STEP_MS,
} from './weather.js';
import { getLocale, initLocale, setLocale, t, tIn } from './i18n.js';
import {
  CELL_AREA_M2, DAY_MS, HOUR_MS, fileStamp, formatAgo, formatArea, formatCells, formatClock,
  formatDate, formatDateTime, formatDepth, formatFlow, formatHours, formatNumber, wibDayNumber, wibMidnight,
} from './format.js';
import { computeTimeline, WET_DEPTH_M } from './timeline.js';
import { dailyCsv, downloadText, sixHourlyCsv } from './export.js';

const DEPTH_RAMP = [
  [0xcd, 0xe2, 0xfb], [0x9e, 0xc5, 0xf4], [0x55, 0x98, 0xe7],
  [0x2a, 0x78, 0xd6], [0x1c, 0x5c, 0xab], [0x10, 0x42, 0x81],
];
// Arrival: sooner is darker and redder. Duration: longer is darker.
const ARRIVAL_HEX = ['#5c0011', '#a50f15', '#d7301f', '#f0602b', '#f98e2b', '#fdbf3a', '#fee391'];
const DURATION_HEX = ['#c6c3e3', '#a39fd0', '#8478bd', '#6a51a3', '#54278f', '#3f007d'];
const MAX_DEPTH_M = 3.0;
const STORM_MM = 200.0;
const STORM_DAYS_AHEAD = 2;
const MODEL_SIZE_MB = 3.6;

const EXPECTED_MEMBERS = 10;
const FORECAST_DAYS = 16;
const HISTORY_DAYS = 29;
const STEP_HOURS = STEP_MS / HOUR_MS;
const FLOW_MIN = 40;
const FLOW_MAX = 300;
const CHECK_EVERY_MS = 15 * 60 * 1000;
const TICK_MS = 60 * 1000;
const DEFAULT_RUN_INTERVAL_MS = 6 * HOUR_MS;
const PLAY_FRAME_MS = 700;

const state = {
  emulator: null,
  meta: null,
  params: null,
  forecast: null,
  history: null,
  spunUpState: null,
  ensemble: null,      // { times, pooledPerStep: Float64Array[] (sorted), rainfall, nMembers }
  ensembleVersion: 0,
  runInfo: null,       // { model, initialisedAt, availableAt, updateIntervalMs } or null if unknown
  computedAt: null,    // when the forecast data on screen were fetched and run
  validUntil: null,    // end of the last forecast step
  dataIssues: [],      // [key, args] pairs describing incomplete input data
  connection: 'ok',    // 'ok' | 'offline' | 'failed'
  lastCheckAt: null,
  checking: false,
  freshness: { level: 'ok', reasons: [] },
  mode: 'forecast',
  percentile: 90,
  flow: 160,
  storm: false,
  mapView: 'peak',     // 'peak' | 'time' | 'arrival' | 'duration'
  timeStep: 0,
  playTimer: null,
  timeline: null,
  timelineToken: 0,
  timelinePromise: null,
  timelineProgress: 0,
  peak: null,          // cached peak-of-forecast depth, keyed on ensemble and percentile
  exploreDepth: null,
  renderedDay: null,
  map: null,
  overlay: null,
  canvas: null,
  limitBox: null,
  extent: null,        // model domain outline (GeoJSON), see loadExtent
  cellLookup: null,
  userMarker: null,
  userAccuracyCircle: null,
  ready: false,
  status: null,        // { key, args, kind, busy } — last status, re-translated on language switch
};

const $ = (id) => document.getElementById(id);

// -------------------------------------------------------------------- i18n

/** Apply the active locale to every element carrying a data-i18n(-html) tag. */
function applyStaticTranslations() {
  document.title = t('docTitle');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('metaDescription'));
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-list]').forEach((el) => {
    el.innerHTML = t(el.dataset.i18nList).map((item) => `<li>${item}</li>`).join('');
  });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.setAttribute('title', t(el.dataset.i18nTitle));
  });
  $('lang-en').setAttribute('aria-pressed', String(getLocale() === 'en'));
  $('lang-id').setAttribute('aria-pressed', String(getLocale() === 'id'));
  $('locate-btn').textContent = state.userMarker ? t('locateButtonHide') : t('locateButton');
  $('flow-slider').setAttribute('aria-valuetext', `${state.flow} ${t('flowUnit')}`);
  updatePlayButton();
}

/** Re-run everything whose text depends on live model output, not just the DOM. */
function applyDynamicTranslations() {
  if (state.userMarker) state.userMarker.bindPopup(t('youAreHere'));
  if (state.limitBox) state.limitBox.setTooltipContent(t('limitTooltip'));
  if (state.status) showStatus();
  if (!state.ready) return;
  state.map.closePopup();
  $('chart-sub').textContent = t('chartSub', state.ensemble.nMembers);
  updateInfo();
  updateFreshness();
  render();
}

function wireLanguageSwitch() {
  const choose = (locale) => {
    if (locale === getLocale()) return;
    setLocale(locale);
    applyStaticTranslations();
    applyDynamicTranslations();
  };
  $('lang-en').addEventListener('click', () => choose('en'));
  $('lang-id').addEventListener('click', () => choose('id'));
}

function setStatus(text, kind = 'info', busy = true) {
  const panel = $('status-panel');
  const notice = $('status');
  panel.hidden = false;
  notice.className = `notice ${kind === 'error' ? '' : 'info'}`.trim();
  notice.querySelector('.icon').innerHTML = busy
    ? '<span class="spinner"></span>'
    : (kind === 'error' ? '!' : 'i');
  $('status-text').textContent = text;
}

/**
 * Like setStatus, but remembers the translation key so a language switch can
 * redraw it. Arguments may be functions, evaluated at display time, so that
 * numbers are formatted for whichever language is showing.
 */
function setStatusKey(key, args = [], kind = 'info', busy = true) {
  state.status = { key, args, kind, busy };
  showStatus();
}

function showStatus() {
  const { key, args, kind, busy } = state.status;
  setStatus(t(key, ...args.map((a) => (typeof a === 'function' ? a() : a))), kind, busy);
}

// ---------------------------------------------------------------- model run

/** Run every member from the same spun-up state and pool flows per step. */
function runEnsemble(members, spunUpState) {
  const { catchment } = state.meta;
  const perMember = members.map((weather) =>
    generateRiverFlows(weather, state.params.sets, spunUpState, catchment)
  );

  const nSteps = perMember[0].flows[0].length;
  const nSets = state.params.sets.length;
  const pooledPerStep = [];

  for (let step = 0; step < nSteps; step++) {
    const pooled = new Float64Array(perMember.length * nSets);
    let k = 0;
    for (const result of perMember) {
      for (let s = 0; s < nSets; s++) pooled[k++] = result.flows[s][step];
    }
    pooled.sort();
    pooledPerStep.push(pooled);
  }

  return {
    times: members[0].times,
    pooledPerStep,
    rainfall: perMember[0].rainfall,
    nMembers: members.length,
  };
}

/** Round an axis maximum up so its quarter-points are readable numbers. */
function niceCeiling(value) {
  const magnitude = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) {
    if (value <= step * magnitude) return step * magnitude;
  }
  return 10 * magnitude;
}

function percentileOf(sorted, pct) {
  const pos = ((sorted.length - 1) * pct) / 100;
  const k = Math.floor(pos);
  const frac = pos - k;
  return sorted[k] + frac * (sorted[Math.min(k + 1, sorted.length - 1)] - sorted[k]);
}

function peakStep(ensemble, pct = 90) {
  let best = 0;
  let bestValue = -Infinity;
  ensemble.pooledPerStep.forEach((pooled, i) => {
    const value = percentileOf(pooled, pct);
    if (value > bestValue) { bestValue = value; best = i; }
  });
  return best;
}

/** The step whose six hours contain an instant, clamped to the forecast. */
function stepAt(ms) {
  const { times } = state.ensemble;
  const i = Math.floor((ms - times[0].getTime()) / STEP_MS);
  return Math.max(0, Math.min(times.length - 1, i));
}

/**
 * Everything that comes from the network, plus the spin-up that depends on it.
 * Also records what, if anything, was missing from the data.
 */
async function loadForecastData(onStage = () => {}) {
  const { catchment } = state.meta;

  // Best effort: without run metadata the forecast still works, but the page
  // has to say that its issue time is unknown.
  const runInfoPromise = fetchRunInfo().catch((error) => { console.warn(error); return null; });

  onStage('statusFetchingHistory');
  const history = await fetchHistory(catchment, HISTORY_DAYS);

  onStage('statusSpinningUp');
  const seed = state.params.sets.map(() => [...state.params.initial_state]);
  const spunUpState = generateRiverFlows(history, state.params.sets, seed, catchment).state;

  onStage('statusFetchingForecast');
  const raw = await fetchForecast(catchment, { days: FORECAST_DAYS, maxMembers: EXPECTED_MEMBERS });
  const { members, trimmedSteps } = reconcileMembers(raw);
  const runInfo = await runInfoPromise;

  const issues = [];
  if (members.length < EXPECTED_MEMBERS) issues.push(['reasonMembers', [members.length, EXPECTED_MEMBERS]]);
  if (trimmedSteps > 0) issues.push(['reasonTrimmed', [trimmedSteps * STEP_HOURS]]);
  const days = members[0].times.length / 4;
  if (days < FORECAST_DAYS - 1) issues.push(['reasonHorizon', [days, FORECAST_DAYS]]);
  const expectedHistory = HISTORY_DAYS * 4;
  if (history.times.length < expectedHistory || !isContinuous(history)) {
    issues.push(['reasonHistory', [history.times.length, expectedHistory]]);
  }

  return { runInfo, history, spunUpState, members, issues };
}

function adoptForecastData(data) {
  state.history = data.history;
  state.spunUpState = data.spunUpState;
  state.forecast = data.members;
  state.runInfo = data.runInfo;
  state.dataIssues = data.issues;
  state.computedAt = new Date();
  state.lastCheckAt = state.computedAt;
  state.connection = navigator.onLine === false ? 'offline' : 'ok';
}

async function recomputeForecast() {
  setStatusKey('statusRunning');
  await nextFrame();

  const shownTime = state.ensemble?.times[state.timeStep]?.getTime();

  let members = state.forecast;
  if (state.storm) {
    members = members.map((m) => injectStorm(m, STORM_MM, STORM_DAYS_AHEAD));
  }
  state.ensemble = runEnsemble(members, state.spunUpState);
  state.ensembleVersion++;
  state.peak = null;

  const { times } = state.ensemble;
  state.validUntil = new Date(times[times.length - 1].getTime() + STEP_MS);
  // Keep the time slider on the same moment across a refresh, else go to now.
  const same = times.findIndex((time) => time.getTime() === shownTime);
  state.timeStep = same >= 0 ? same : stepAt(Date.now());

  $('chart-sub').textContent = t('chartSub', state.ensemble.nMembers);
  startTimeline();
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Depth at the step with the highest flow, at the chosen percentile. */
function peakResult() {
  const key = `${state.ensembleVersion}|${state.percentile}`;
  if (state.peak?.key === key) return state.peak;
  const em = state.emulator;
  const step = peakStep(state.ensemble, state.percentile);
  const pooled = state.ensemble.pooledPerStep[step];
  const depth = em.depthPercentile(pooled, state.percentile);
  state.peak = {
    key, step, depth,
    flow: percentileOf(pooled, state.percentile),
    wet: em.wetCells(depth),
    max: em.maxDepth(depth),
    mean: em.meanWetDepth(depth),
  };
  return state.peak;
}

// ----------------------------------------------------------------- timeline

/** Work out arrival and duration in the background; the peak map never waits for it. */
function startTimeline() {
  stopPlaying();
  const token = ++state.timelineToken;
  state.timeline = null;
  state.timelineProgress = 0;
  updateTimelineStatus();

  state.timelinePromise = computeTimeline(
    state.emulator, state.ensemble.pooledPerStep, state.percentile, {
      isCancelled: () => token !== state.timelineToken,
      onProgress: (fraction) => {
        if (token !== state.timelineToken) return;
        state.timelineProgress = fraction;
        updateTimelineStatus();
      },
    }
  ).then((timeline) => {
    if (!timeline || token !== state.timelineToken) return;
    state.timeline = timeline;
    updateTimelineStatus();
    if (!state.ready) return;
    renderSummaryTable();
    if (state.mode === 'forecast') renderMap();
  }).catch((error) => console.error(error));
}

function updateTimelineStatus() {
  const el = $('timeline-status');
  const relevant = state.mode === 'forecast' && state.mapView !== 'peak';
  let text = '';
  if (relevant && !state.timeline) {
    text = t('timelineComputing', Math.round(state.timelineProgress * 100));
  } else if (relevant && state.timeline.everWet === 0) {
    text = t('timelineNone', state.percentile);
  }
  if (el.textContent !== text) el.textContent = text;
}

// ------------------------------------------------------------------- chart

/** Midnight (WIB) ticks between two instants, labelled as often as the width allows. */
function dayTicks(t0, t1, widthPx, minLabelPx) {
  let day = wibDayNumber(new Date(t0));
  if (wibMidnight(day).getTime() < t0) day++;
  const pxPerDay = (widthPx * DAY_MS) / (t1 - t0);
  const stride = Math.max(1, Math.ceil(minLabelPx / pxPerDay));
  const ticks = [];
  for (let k = 0; ; k++, day++) {
    const ms = wibMidnight(day).getTime();
    if (ms > t1) break;
    ticks.push({ ms, label: k % stride === 0 ? formatDate(new Date(ms)) : null });
  }
  return ticks;
}

/** The step the map is showing, if it is showing a single moment. */
function mapMarkerStep() {
  if (state.mode !== 'forecast') return null;
  if (state.mapView === 'time') return state.timeStep;
  if (state.mapView === 'peak') return peakResult().step;
  return null;
}

/** Draw the flow chart; `size` fixes the drawing size (used for printing). */
function drawChart(size = null) {
  const svg = $('chart');
  if (!state.ensemble || $('chart-panel').hidden) return;
  if (!size && document.body.classList.contains('printing')) return;
  const { times, pooledPerStep } = state.ensemble;
  const w = size?.width || svg.clientWidth || 900;
  const h = size?.height || svg.clientHeight || 320;
  const pad = { top: 24, right: 14, bottom: 44, left: 50 };
  const iw = w - pad.left - pad.right;
  const ih = h - pad.top - pad.bottom;

  const threshold = state.meta.flood_threshold_m3s;
  const bands = pooledPerStep.map((p) => ({
    p10: percentileOf(p, 10), p33: percentileOf(p, 33),
    p50: percentileOf(p, 50), p66: percentileOf(p, 66), p90: percentileOf(p, 90),
  }));

  const yMax = niceCeiling(Math.max(threshold * 1.25, ...bands.map((b) => b.p90)) * 1.08);
  const t0 = times[0].getTime();
  const t1 = times[times.length - 1].getTime();
  const xt = (ms) => pad.left + ((ms - t0) / (t1 - t0)) * iw;
  const x = (i) => xt(times[i].getTime());
  const y = (v) => pad.top + ih - (v / yMax) * ih;

  const area = (lo, hi) =>
    bands.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(b[hi]).toFixed(1)}`).join('') +
    bands.map((b, i) => `L${x(bands.length - 1 - i).toFixed(1)},${y(bands[bands.length - 1 - i][lo]).toFixed(1)}`).join('') +
    'Z';
  const line = (key) =>
    bands.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(b[key]).toFixed(1)}`).join('');

  const ticks = dayTicks(t0, t1, iw, 78);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMax * f);

  const now = Date.now();
  const nowX = now >= t0 && now <= t1 + STEP_MS ? Math.min(xt(now), pad.left + iw) : null;
  let nowLabel = '';
  if (nowX !== null) {
    const anchor = nowX - pad.left < 50 ? 'start' : (pad.left + iw - nowX < 50 ? 'end' : 'middle');
    const lx = anchor === 'start' ? nowX - 3 : anchor === 'end' ? nowX + 3 : nowX;
    nowLabel = `
      <rect x="${pad.left}" y="${pad.top}" width="${(nowX - pad.left).toFixed(1)}" height="${ih}"
            fill="var(--ink)" opacity="0.06"/>
      <line x1="${nowX}" x2="${nowX}" y1="${pad.top - 4}" y2="${pad.top + ih}"
            stroke="var(--ink)" stroke-width="1.5"/>
      <text x="${lx}" y="${pad.top - 8}" text-anchor="${anchor}" font-size="11.5" font-weight="650"
            fill="var(--ink)">${t('chartNow', `${formatClock(new Date(now))} WIB`)}</text>`;
  }

  const markerStep = mapMarkerStep();
  const marker = markerStep === null ? '' : `
      <line x1="${x(markerStep)}" x2="${x(markerStep)}" y1="${pad.top}" y2="${pad.top + ih}"
            stroke="var(--critical)" stroke-width="2" stroke-dasharray="2 3"/>
      <path d="M${x(markerStep) - 5},${pad.top} h10 l-5,7 z" fill="var(--critical)"/>`;

  // The legend is HTML under the chart, so it can wrap on a phone instead of
  // covering the data.
  const legendItems = [
    ['<span class="swatch" style="background:var(--band-outer)"></span>', t('chartLegendP10P90')],
    ['<span class="swatch" style="background:var(--band-inner)"></span>', t('chartLegendP33P66')],
    ['<span class="hline" style="border-color:var(--line)"></span>', t('chartLegendMedian')],
  ];
  if (markerStep !== null) legendItems.push(['<span class="vline"></span>', t('chartLegendMapTime')]);
  $('chart-legend').innerHTML = legendItems
    .map(([swatch, label]) => `<span class="bin">${swatch}${label}</span>`).join('');

  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('aria-label', t('chartTitleSvg'));
  svg.innerHTML = `
    <title>${t('chartTitleSvg')}</title>
    <g>
      ${nowLabel}
      ${yTicks.map((v) => `
        <line x1="${pad.left}" x2="${w - pad.right}" y1="${y(v)}" y2="${y(v)}"
              stroke="var(--grid)" stroke-width="1"/>
        <text x="${pad.left - 8}" y="${y(v) + 4}" text-anchor="end"
              font-size="11" fill="var(--ink-muted)">${formatNumber(v, v % 1 ? 1 : 0)}</text>`).join('')}
      ${ticks.map((tk) => {
        const tx = xt(tk.ms);
        const showLabel = tk.label && tx - 32 >= 0 && tx + 32 <= w;
        return `
        <line x1="${tx}" x2="${tx}" y1="${pad.top + ih}" y2="${pad.top + ih + (tk.label ? 5 : 3)}"
              stroke="var(--ink-muted)" stroke-width="1"/>
        ${tk.label ? `<line x1="${tx}" x2="${tx}" y1="${pad.top}" y2="${pad.top + ih}" stroke="var(--grid)" stroke-width="1"/>` : ''}
        ${showLabel ? `<text x="${tx}" y="${pad.top + ih + 17}" text-anchor="middle"
              font-size="11" fill="var(--ink-muted)">${tk.label}</text>` : ''}`;
      }).join('')}
      <text x="12" y="${pad.top + ih / 2}" transform="rotate(-90 12 ${pad.top + ih / 2})"
            text-anchor="middle" font-size="11.5" fill="var(--ink-2)">${t('chartAxisLabel')}</text>
      <text x="${pad.left + iw / 2}" y="${h - 6}" text-anchor="middle"
            font-size="11.5" fill="var(--ink-2)">${t('chartAxisTime')}</text>

      <path d="${area('p10', 'p90')}" fill="var(--band-outer)"/>
      <path d="${area('p33', 'p66')}" fill="var(--band-inner)"/>
      <path d="${line('p50')}" fill="none" stroke="var(--line)" stroke-width="2"/>

      <line x1="${pad.left}" x2="${w - pad.right}" y1="${y(threshold)}" y2="${y(threshold)}"
            stroke="var(--critical)" stroke-width="1.5" stroke-dasharray="5 3"/>
      <text x="${w - pad.right}" y="${y(threshold) - 6}" text-anchor="end"
            font-size="11.5" font-weight="600" fill="var(--critical)">
        ${t('chartFloodStart', threshold)}
      </text>
      ${marker}
    </g>`;
}

// --------------------------------------------------------------------- map

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const hexToRgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const ARRIVAL_RGB = ARRIVAL_HEX.map(hexToRgb);
const DURATION_RGB = DURATION_HEX.map(hexToRgb);

/** 256 depth colours from 0 to MAX_DEPTH_M; a gamma below 1 lifts shallow water. */
const DEPTH_LUT = Array.from({ length: 256 }, (_, k) => {
  const last = DEPTH_RAMP.length - 1;
  const ramp = Math.pow(k / 255, 0.7) * last;
  const lo = Math.min(Math.floor(ramp), last);
  const hi = Math.min(lo + 1, last);
  const f = ramp - lo;
  return [0, 1, 2].map((c) => Math.round(DEPTH_RAMP[lo][c] + f * (DEPTH_RAMP[hi][c] - DEPTH_RAMP[lo][c])));
});
const depthColour = (d) => DEPTH_LUT[Math.min(255, Math.floor((d / MAX_DEPTH_M) * 255))];

/**
 * The hydraulic model's domain, as a WGS84 GeoJSON polygon, or null if it is
 * unavailable — the map then outlines the grid's bounding box instead.
 *
 * Made from extent.gpkg (a polygonised 1 m raster). That file is labelled
 * EPSG:21148 (Batavia / UTM 48S), but its coordinates line up with the emulator
 * cells only when read as WGS84 / UTM 48S (EPSG:32748) — with the Batavia datum
 * shift the polygon lands ~200 m off. Simplified by 1 m to remove the raster
 * staircase, with the 1 m² single-pixel holes dropped:
 *
 *   ogr2ogr -f GeoJSON site/data/extent.geojson extent.gpkg \
 *     -s_srs EPSG:32748 -t_srs EPSG:4326 -simplify 1 \
 *     -lco COORDINATE_PRECISION=6 -lco RFC7946=YES -nln extent \
 *     -dialect SQLite -sql "SELECT MakePolygon(ExteriorRing(geom)) AS geom FROM output"
 */
async function loadExtent() {
  try {
    const response = await fetch('data/extent.geojson');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const extent = await response.json();
    if (extent?.features?.[0]?.geometry?.type !== 'Polygon') throw new Error('expected one Polygon');
    return extent;
  } catch (error) {
    console.warn('Model domain outline unavailable; outlining the grid instead.', error);
    return null;
  }
}

/**
 * Build the map. The container must already be visible: Leaflet reads its size
 * on construction, and a hidden element is zero by zero, which makes fitBounds
 * settle on zoom 0 and show the whole world.
 */
function initMap() {
  const g = state.meta.grid;
  const bounds = [[g.lat_min, g.lng_min], [g.lat_max, g.lng_max]];

  state.map = L.map('map', { zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors', maxZoom: 19,
  }).addTo(state.map);

  state.canvas = document.createElement('canvas');
  state.canvas.width = g.n_col;
  state.canvas.height = g.n_row;
  state.overlay = L.imageOverlay('', bounds, { opacity: 0.78, interactive: false }).addTo(state.map);

  // Outline the hydraulic model's domain — the basemap keeps panning past it,
  // but depth is only ever computed inside. Falls back to the grid's bounding
  // box if the outline did not load.
  const limit = state.extent
    ? L.GeoJSON.coordsToLatLngs(state.extent.features[0].geometry.coordinates, 1)
    : L.latLngBounds(bounds);
  const limitStyle = {
    color: cssVar('--ink-2') || '#52514e',
    weight: 1.5,
    dashArray: '6 4',
    fill: false,
    interactive: true,
  };
  state.limitBox = (state.extent ? L.polygon(limit, limitStyle) : L.rectangle(limit, limitStyle))
    .addTo(state.map).bindTooltip(t('limitTooltip'), { sticky: true });

  state.map.invalidateSize();
  // Fit the flood grid, not the domain: the domain is ~1 km taller, and fitting
  // it costs a zoom level for little benefit.
  state.map.fitBounds(bounds);
  state.map.on('click', (event) => {
    const html = describeCell(event.latlng);
    if (html) L.popup({ maxWidth: 320 }).setLatLng(event.latlng).setContent(html).openOn(state.map);
  });
}

/** Paint the overlay; colourOf(i) returns [r, g, b] or null for transparent. */
function paintCells(colourOf) {
  const g = state.meta.grid;
  const { position, channel, n } = state.emulator;
  const ctx = state.canvas.getContext('2d');
  const image = ctx.createImageData(g.n_col, g.n_row);
  const px = image.data;

  for (let i = 0; i < n; i++) {
    if (channel[i]) continue;
    const c = colourOf(i);
    if (!c) continue;
    const o = position[i] * 4;
    px[o] = c[0];
    px[o + 1] = c[1];
    px[o + 2] = c[2];
    px[o + 3] = 255;   // dry ground stays fully transparent, not palest blue
  }

  ctx.putImageData(image, 0, 0);
  state.overlay.setUrl(state.canvas.toDataURL('image/png'));
}

const paintDepth = (depth) => paintCells((i) => (depth[i] > WET_DEPTH_M ? depthColour(depth[i]) : null));
const paintDepthCm = (cm) => (cm ? paintCells((i) => (cm[i] ? depthColour(cm[i] / 100) : null)) : paintCells(() => null));

/** Arrival bin of a step, relative to now: 0 = now or earlier, then <6 h, 6–12 h, ... */
function arrivalBin(stepMs, nowMs) {
  if (stepMs <= nowMs) return 0;
  const hours = (stepMs - nowMs) / HOUR_MS;
  if (hours < 6) return 1;
  if (hours < 12) return 2;
  if (hours < 24) return 3;
  if (hours < 48) return 4;
  if (hours < 72) return 5;
  return 6;
}

function durationBin(hours) {
  if (hours <= 6) return 0;
  if (hours <= 12) return 1;
  if (hours <= 24) return 2;
  if (hours <= 48) return 3;
  if (hours <= 96) return 4;
  return 5;
}

function paintArrival(tl) {
  // The step containing now counts as "now", so compare against its start.
  const nowStepStart = state.ensemble.times[stepAt(Date.now())].getTime();
  const colourOfStep = state.ensemble.times.map((time) => ARRIVAL_RGB[arrivalBin(time.getTime(), nowStepStart)]);
  paintCells((i) => (tl.arrival[i] >= 0 ? colourOfStep[tl.arrival[i]] : null));
}

function paintDuration(tl) {
  paintCells((i) => (tl.wetSteps[i] ? DURATION_RGB[durationBin(tl.wetSteps[i] * STEP_HOURS)] : null));
}

/** Index of the emulator cell under a point, -1 if none, null if outside the grid box. */
function cellIndexAt(latlng) {
  const g = state.meta.grid;
  if (latlng.lat < g.lat_min || latlng.lat > g.lat_max || latlng.lng < g.lng_min || latlng.lng > g.lng_max) {
    return null;
  }
  if (!state.cellLookup) {
    state.cellLookup = new Int32Array(g.n_row * g.n_col).fill(-1);
    const { position, n } = state.emulator;
    for (let i = 0; i < n; i++) state.cellLookup[position[i]] = i;
  }
  const row = Math.min(g.n_row - 1, Math.floor(((g.lat_max - latlng.lat) / (g.lat_max - g.lat_min)) * g.n_row));
  const col = Math.min(g.n_col - 1, Math.floor(((latlng.lng - g.lng_min) / (g.lng_max - g.lng_min)) * g.n_col));
  return state.cellLookup[row * g.n_col + col];
}

/** Popup text for one place on the map. */
function describeCell(latlng) {
  const i = cellIndexAt(latlng);
  if (i === null) return null;
  if (i < 0) return `<p style="margin:0">${t('popupOutside')}</p>`;
  if (state.emulator.channel[i]) return `<p style="margin:0">${t('popupChannel')}</p>`;

  const depthText = (d) => (d > WET_DEPTH_M ? formatDepth(d) : t('popupDry'));
  const rows = [];
  const notes = [];
  if (state.mode === 'explore') {
    rows.push([t('popupDepthFlow', `${formatNumber(state.flow)} ${t('flowUnit')}`), depthText(state.exploreDepth[i])]);
  } else {
    const { times } = state.ensemble;
    const tl = state.timeline;
    if (state.mapView === 'time' && tl) {
      const cm = tl.stepDepthCm.get(state.timeStep);
      rows.push([t('popupDepthAt', formatDateTime(times[state.timeStep])), depthText(cm ? cm[i] / 100 : 0)]);
    }
    rows.push([t('popupPeak', state.percentile), depthText(peakResult().depth[i])]);
    if (!tl) {
      notes.push(t('popupPending'));
    } else if (tl.arrival[i] >= 0) {
      rows.push([t('popupArrives'), formatDateTime(times[tl.arrival[i]])]);
      rows.push([t('popupDuration'), formatHours(tl.wetSteps[i] * STEP_HOURS)]);
    } else {
      notes.push(t('popupNotFlooded'));
    }
  }
  return `<dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` +
    notes.map((note) => `<p style="margin:6px 0 0">${note}</p>`).join('');
}

function renderLegend(kind) {
  let html;
  if (kind === 'arrival' || kind === 'duration') {
    const labels = t(kind === 'arrival' ? 'arrivalBins' : 'durationBins');
    const colours = kind === 'arrival' ? ARRIVAL_HEX : DURATION_HEX;
    html = `<span>${t(kind === 'arrival' ? 'legendArrival' : 'legendDuration')}</span>
      <div class="bins">${labels.map((label, k) => `
        <span class="bin"><span class="swatch" style="background:${colours[k]}"></span>${label}</span>`).join('')}
      </div>`;
  } else {
    html = `<span>${t('legendDepth')}</span>
      <div>
        <div class="ramp"></div>
        <div class="ticks"><span>0</span><span>1</span><span>2</span><span>3 m+</span></div>
      </div>`;
  }
  html += `<span class="bin"><span class="limit-swatch" aria-hidden="true"></span>${t('legendLimit')}</span>
    <span class="sep"></span><span class="cells-note">${t('legendCells')}</span>`;
  $('map-legend').innerHTML = html;
}

/** The flooded-area strip above the time slider, on the slider's own scale. */
function drawStrip() {
  const svg = $('strip');
  if (!state.ensemble || $('time-control').hidden) return;
  const { times } = state.ensemble;
  const n = times.length;
  const tl = state.timeline;
  const w = svg.clientWidth || 600;
  const h = svg.clientHeight || 56;
  // A range input's thumb centre runs from about half a thumb in from each end.
  const inset = 8;
  const top = 15;
  const base = h - 16;
  const sx = (s) => inset + (s / (n - 1)) * (w - 2 * inset);
  const xt = (ms) => sx((ms - times[0].getTime()) / STEP_MS);
  const barW = Math.max(1, (w - 2 * inset) / (n - 1) - 1);

  let bars = '';
  let maxLabel = '';
  if (tl && tl.everWet) {
    let maxWet = 0;
    for (let s = 0; s < n; s++) maxWet = Math.max(maxWet, tl.stepWet[s]);
    for (let s = 0; s < n; s++) {
      if (!tl.stepWet[s]) continue;
      const bh = Math.max(1.5, (tl.stepWet[s] / maxWet) * (base - top));
      bars += `<rect x="${(sx(s) - barW / 2).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${barW.toFixed(1)}"
                     height="${bh.toFixed(1)}" fill="var(--accent)"/>`;
    }
    maxLabel = `max ${formatCells(maxWet)}`;
  }

  const ticks = dayTicks(times[0].getTime(), times[n - 1].getTime(), w - 2 * inset, 78);
  const now = Date.now();
  const nowX = now >= times[0].getTime() && now <= times[n - 1].getTime() + STEP_MS ? Math.min(xt(now), w - inset) : null;
  const cursor = state.mapView === 'time' ? sx(state.timeStep) : null;

  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `
    <text x="${inset}" y="10" font-size="10.5" fill="var(--ink-2)">${t('stripLabel')}</text>
    <text x="${w - inset}" y="10" font-size="10.5" fill="var(--ink-2)" text-anchor="end">${maxLabel}</text>
    <line x1="${inset}" x2="${w - inset}" y1="${base}" y2="${base}" stroke="var(--rule)"/>
    ${bars}
    ${ticks.map((tk) => {
      const tx = xt(tk.ms);
      return `<line x1="${tx}" x2="${tx}" y1="${base}" y2="${base + (tk.label ? 4 : 2)}" stroke="var(--ink-muted)"/>
        ${tk.label && tx - 32 >= 0 && tx + 32 <= w ? `<text x="${tx}" y="${h - 2}" font-size="10" text-anchor="middle" fill="var(--ink-muted)">${tk.label}</text>` : ''}`;
    }).join('')}
    ${nowX === null ? '' : `<line x1="${nowX}" x2="${nowX}" y1="${top - 3}" y2="${base}" stroke="var(--ink)" stroke-width="1.5"/>`}
    ${cursor === null ? '' : `<line x1="${cursor}" x2="${cursor}" y1="${top - 3}" y2="${base + 3}" stroke="var(--critical)" stroke-width="2"/>`}`;
}

function updateTimeReadout() {
  const { times } = state.ensemble;
  const n = times.length;
  const step = state.timeStep;
  const time = times[step];
  const now = Date.now();
  let rel;
  if (now >= time.getTime() && now < time.getTime() + STEP_MS) rel = t('timeNow');
  else if (time.getTime() > now) rel = t('relIn', formatHours(Math.round((time - now) / HOUR_MS)));
  else rel = t('relAgo', formatHours(Math.round((now - time) / HOUR_MS)));

  const slider = $('time-slider');
  slider.max = String(n - 1);
  if (Number(slider.value) !== step) slider.value = String(step);
  slider.setAttribute('aria-valuetext', `${formatDateTime(time)} (${rel})`);
  $('time-readout').innerHTML = `${formatDateTime(time)}<span class="rel">(${rel})</span>`;
  $('time-prev').disabled = step === 0;
  $('time-next').disabled = step === n - 1;
}

function syncViewControls() {
  const forecast = state.mode === 'forecast';
  const view = state.mapView;
  $('view-control').hidden = !forecast;
  document.querySelectorAll('#view-control button').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  const timed = forecast && view !== 'peak';
  $('time-control').hidden = !timed;
  $('time-slider').hidden = !(forecast && view === 'time');
  $('time-buttons').hidden = !(forecast && view === 'time');
  $('map-note').hidden = !timed;
  $('strip').style.cursor = timed ? 'pointer' : 'default';
}

// ------------------------------------------------------------------ render

function renderStats(cells) {
  $('stats').innerHTML = cells
    .map(([k, v, small]) => `<div class="stat"><div class="k">${k}</div><div class="v${small ? ' small' : ''}">${v}</div></div>`)
    .join('');
}

function renderVerdict() {
  const { wet, flow } = peakResult();
  const threshold = state.meta.flood_threshold_m3s;
  $('verdict').innerHTML = wet === 0
    ? `<div class="notice info"><span class="icon">i</span><span>
         <strong>${t('noFloodTitle')}</strong>
         ${t('noFloodBody', formatFlow(flow), state.percentile, threshold)}</span></div>`
    : `<div class="notice"><span class="icon">!</span><span>
         <strong>${t('floodTitle')}</strong>
         ${t('floodBody', formatCells(wet), state.percentile, formatFlow(flow))}
         ${state.storm ? t('floodStormNote') : ''}
       </span></div>`;
}

/** Peak flows per WIB calendar day; flooded area too once the timeline is ready. */
function dailyRows() {
  const { times, pooledPerStep } = state.ensemble;
  const threshold = state.meta.flood_threshold_m3s;
  const tl = state.timeline;
  const rows = [];
  let current = null;
  times.forEach((time, i) => {
    const day = wibDayNumber(time);
    if (!current || current.day !== day) {
      current = { day, date: wibMidnight(day), steps: 0, p50: 0, p90: 0, maxWet: tl ? 0 : null };
      rows.push(current);
    }
    current.steps++;
    current.p50 = Math.max(current.p50, percentileOf(pooledPerStep[i], 50));
    current.p90 = Math.max(current.p90, percentileOf(pooledPerStep[i], 90));
    if (tl) current.maxWet = Math.max(current.maxWet, tl.stepWet[i]);
  });
  for (const row of rows) row.flooding = row.p90 >= threshold;
  return rows;
}

function renderSummaryTable() {
  const rows = dailyRows();
  const today = wibDayNumber(new Date());
  state.renderedDay = today;
  $('summary').innerHTML = `
    <thead><tr><th>${t('thDate')}</th><th>${t('thP50')}</th><th>${t('thP90')}</th>
      <th>${t('thArea', state.percentile)}</th><th>${t('thStatus')}</th></tr></thead>
    <tbody>${rows.map((r) => `
      <tr class="${r.flooding ? 'flooding' : ''} ${r.day === today ? 'today' : ''}">
        <td>${formatDate(r.date)}${r.day === today ? `<span class="tag today">${t('rowToday')}</span>` : ''}${
          r.steps < 4 ? `<span class="tag">${t('rowPartDay')}</span>` : ''}</td>
        <td>${formatNumber(r.p50, 1)}</td><td>${formatNumber(r.p90, 1)}</td>
        <td>${r.maxWet === null ? '…' : formatCells(r.maxWet)}</td>
        <td>${r.flooding ? t('rowFlooding') : t('rowNoFlood')}</td>
      </tr>`).join('')}</tbody>`;
}

function renderMap() {
  syncViewControls();
  updateTimelineStatus();
  const { times } = state.ensemble;
  const pct = state.percentile;
  const tl = state.timeline;
  const pending = [[t('statFlooded'), '…']];

  switch (state.mapView) {
    case 'time': {
      const step = state.timeStep;
      $('map-sub').textContent = t('mapSubTime', formatDateTime(times[step]), pct);
      renderLegend('depth');
      updateTimeReadout();
      if (!tl) { paintDepthCm(null); renderStats(pending); break; }
      paintDepthCm(tl.stepDepthCm.get(step));
      const wet = tl.stepWet[step];
      renderStats([
        [t('statTime'), `${formatDate(times[step])} ${formatClock(times[step])}`, true],
        [t('statFlooded'), formatCells(wet)],
        [t('statDeepest'), formatDepth(tl.stepMax[step])],
        [t('statMeanWet'), formatDepth(wet ? tl.stepSum[step] / wet : 0)],
      ]);
      break;
    }
    case 'arrival': {
      $('map-sub').textContent = t('mapSubArrival', pct);
      renderLegend('arrival');
      if (!tl) { paintDepthCm(null); renderStats(pending); break; }
      paintArrival(tl);
      const now = Date.now();
      let next24 = 0;
      times.forEach((time, s) => {
        if (time.getTime() > now && time.getTime() <= now + DAY_MS) next24 += tl.arrivalsPerStep[s];
      });
      renderStats([
        [t('statFirstFlood'), tl.firstWetStep >= 0 ? formatDateTime(times[tl.firstWetStep]) : '—', true],
        [t('statEverFlooded'), formatCells(tl.everWet)],
        [t('statNext24h'), formatCells(next24)],
      ]);
      break;
    }
    case 'duration': {
      $('map-sub').textContent = t('mapSubDuration', pct);
      renderLegend('duration');
      if (!tl) { paintDepthCm(null); renderStats(pending); break; }
      paintDuration(tl);
      renderStats([
        [t('statLongest'), tl.maxWetSteps ? formatHours(tl.maxWetSteps * STEP_HOURS) : '—'],
        [t('statEverFlooded'), formatCells(tl.everWet)],
        [t('statOver24h'), formatCells(tl.cellsWetForAtLeast[Math.ceil(24 / STEP_HOURS)] || 0)],
      ]);
      break;
    }
    default: {
      const peak = peakResult();
      paintDepth(peak.depth);
      renderStats([
        [t('statSituation'), peak.wet === 0 ? t('headlineNoFlooding') : t('headlineFlooding')],
        [t('statFlooded'), formatCells(peak.wet)],
        [t('statDeepest'), formatDepth(peak.max)],
        [t('statMeanWet'), formatDepth(peak.mean)],
      ]);
      $('map-sub').textContent = t('mapSubForecast', formatDateTime(times[peak.step]), pct);
      renderLegend('depth');
    }
  }
  drawStrip();
}

function renderExplore() {
  const em = state.emulator;
  const depth = em.depthAt(state.flow);
  state.exploreDepth = depth;
  paintDepth(depth);
  const flowText = `${formatNumber(state.flow)} ${t('flowUnit')}`;
  renderStats([
    [t('statFlow'), flowText],
    [t('statFlooded'), formatCells(em.wetCells(depth))],
    [t('statDeepest'), formatDepth(em.maxDepth(depth))],
    [t('statMeanWet'), formatDepth(em.meanWetDepth(depth))],
  ]);
  $('verdict').innerHTML = '';
  $('map-sub').textContent = t('mapSubExplore', flowText);
  renderLegend('depth');
  syncViewControls();
  updateTimelineStatus();
}

function render() {
  if (!state.ensemble || !state.map) return;
  if (state.mode === 'explore') {
    renderExplore();
    return;
  }
  renderVerdict();
  renderSummaryTable();
  drawChart();
  renderMap();
}

let renderQueued = false;
/** Coalesce bursts of input (slider drags, repeated taps) into one render per frame. */
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

// -------------------------------------------------------------- freshness

const LEVELS = { ok: 0, warn: 1, stale: 2 };
const runInterval = () => state.runInfo?.updateIntervalMs || DEFAULT_RUN_INTERVAL_MS;

/**
 * Is what is on screen current? Returns a level and the reasons for it.
 *
 * A GEFS run is published roughly six hours after it starts and runs every six
 * hours, so the newest run is normally 6-12 h old. Beyond 2 intervals + 3 h at
 * least one run has been missed (late); beyond 4 intervals (24 h) the forecast
 * is out of date.
 */
function assessFreshness(now = Date.now()) {
  const reasons = [];
  let level = 'ok';
  const raise = (to, key, args = []) => {
    reasons.push([key, args]);
    if (LEVELS[to] > LEVELS[level]) level = to;
  };
  const interval = runInterval();
  const computed = formatDateTime(state.computedAt);

  if (state.validUntil && now >= state.validUntil.getTime()) {
    raise('stale', 'reasonExpired', [formatDateTime(state.validUntil)]);
  }
  if (state.runInfo) {
    const age = now - state.runInfo.initialisedAt.getTime();
    const key = state.connection === 'ok' ? 'reasonRunAge' : 'reasonRunAgeOnly';
    const args = [formatDateTime(state.runInfo.initialisedAt), Math.floor(age / HOUR_MS), Math.round(interval / HOUR_MS)];
    if (age > 4 * interval) raise('stale', key, args);
    else if (age > 2 * interval + 3 * HOUR_MS) raise('warn', key, args);
  } else {
    raise('warn', 'reasonRunUnknown');
    const age = now - state.computedAt.getTime();
    if (age > 2 * interval) raise('stale', 'reasonComputedAge', [computed, Math.floor(age / HOUR_MS)]);
    else if (age > interval) raise('warn', 'reasonComputedAge', [computed, Math.floor(age / HOUR_MS)]);
  }
  if (state.connection === 'offline') raise('warn', 'reasonOffline', [computed]);
  else if (state.connection === 'failed') raise('warn', 'reasonCheckFailed', [computed]);
  for (const [key, args] of state.dataIssues) raise('warn', key, args);

  return { level, reasons };
}

function updateFreshness() {
  if (!state.computedAt) return;
  const f = assessFreshness();
  state.freshness = f;

  const banner = $('fresh-banner');
  banner.hidden = f.level === 'ok';
  banner.classList.toggle('stale', f.level === 'stale');
  const title = f.level === 'stale' ? t('freshStaleTitle') : t('freshWarnTitle');
  const texts = f.reasons.map(([key, args]) => t(key, ...args));
  // Only touch the DOM when the words change, so screen readers are not
  // re-alerted every minute.
  const signature = [title, ...texts].join('\n');
  if (banner.dataset.signature !== signature) {
    banner.dataset.signature = signature;
    $('fresh-title').textContent = title;
    $('fresh-reasons').replaceChildren(...texts.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
  }
  const retry = $('fresh-retry');
  retry.disabled = state.checking;
  retry.textContent = state.checking ? t('freshChecking') : t('freshRetry');

  const pill = $('fresh-pill');
  pill.className = `fresh-pill ${f.level === 'ok' ? '' : f.level}`.trim();
  pill.textContent = f.level === 'ok'
    ? t('freshPillOk', `${formatClock(state.lastCheckAt || state.computedAt)} WIB`)
    : t(f.level === 'stale' ? 'freshPillStale' : 'freshPillWarn');

  document.body.classList.toggle('is-stale', f.level === 'stale');
  document.querySelectorAll('.stale-badge').forEach((b) => { b.hidden = f.level !== 'stale'; });
}

function updateInfo() {
  if (!state.computedAt) return;
  const now = Date.now();
  const ri = state.runInfo;
  const interval = runInterval();
  const checkMinutes = CHECK_EVERY_MS / 60000;

  $('fact-issued').textContent = ri ? formatDateTime(ri.initialisedAt) : t('infoIssuedUnknown');
  $('fact-issued-detail').textContent = ri
    ? t('infoIssuedDetail', ri.model, formatDateTime(ri.availableAt))
    : t('infoIssuedUnknownDetail');
  $('fact-computed').textContent = formatDateTime(state.computedAt);
  $('fact-computed-detail').textContent = formatAgo(now - state.computedAt);
  $('fact-updates').textContent = t('infoUpdatesValue', Math.round(interval / HOUR_MS));
  if (ri) {
    const next = new Date(ri.availableAt.getTime() + interval);
    $('fact-updates-detail').textContent = now > next.getTime() + HOUR_MS
      ? t('infoUpdatesOverdue', formatDateTime(next), checkMinutes)
      : t('infoUpdatesDetail', formatDateTime(next), checkMinutes);
  } else {
    $('fact-updates-detail').textContent = t('infoUpdatesDetailUnknown', checkMinutes);
  }
  $('fact-valid').textContent = formatDateTime(state.validUntil);
  $('fact-valid-detail').textContent = t('infoValidDetail',
    Math.round((state.validUntil - state.ensemble.times[0]) / DAY_MS));
}

/** Ask Open-Meteo whether a newer run exists, and refresh everything if so. */
async function checkForUpdate() {
  if (state.checking || !state.ready) return;
  state.checking = true;
  updateFreshness();
  try {
    const info = await fetchRunInfo();
    state.lastCheckAt = new Date();
    state.connection = 'ok';
    if (!state.runInfo || info.initialisedAt > state.runInfo.initialisedAt) {
      await refreshForecast();
    }
  } catch (error) {
    console.warn('Update check failed', error);
    state.connection = navigator.onLine === false ? 'offline' : 'failed';
    if (state.status?.key === 'statusUpdating' || state.status?.key === 'statusRunning') {
      setStatusKey('statusUpdateFailed', [error.message], 'error', false);
    }
  } finally {
    state.checking = false;
    updateInfo();
    updateFreshness();
  }
}

async function refreshForecast() {
  setStatusKey('statusUpdating');
  const data = await loadForecastData();
  adoptForecastData(data);
  await recomputeForecast();
  render();
  const issued = data.runInfo ? data.runInfo.initialisedAt : state.computedAt;
  setStatusKey('statusUpdated', [formatDateTime(issued)], 'info', false);
}

/** Minute-by-minute upkeep: ages, the "now" line, and anything relative to now. */
function tick() {
  updateInfo();
  updateFreshness();
  if (state.mode !== 'forecast') return;
  drawChart();
  if (state.mapView === 'arrival' && state.timeline) renderMap();
  else if (state.mapView === 'time') { updateTimeReadout(); drawStrip(); }
  else drawStrip();
  if (wibDayNumber(new Date()) !== state.renderedDay) renderSummaryTable();
}

function wireFreshness() {
  if (navigator.onLine === false) state.connection = 'offline';
  window.addEventListener('offline', () => {
    state.connection = 'offline';
    updateFreshness();
  });
  window.addEventListener('online', () => checkForUpdate());
  // Phones freeze background tabs; check as soon as the page is looked at again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !state.ready) return;
    tick();
    if (!state.lastCheckAt || Date.now() - state.lastCheckAt > 5 * 60 * 1000) checkForUpdate();
  });
  setInterval(tick, TICK_MS);
  setInterval(checkForUpdate, CHECK_EVERY_MS);
  $('fresh-retry').addEventListener('click', () => checkForUpdate());
  $('fresh-reload').addEventListener('click', () => location.reload());
}

// ------------------------------------------------------------------ export

function exportContext() {
  const f = assessFreshness();
  return {
    runInfo: state.runInfo,
    computedAt: state.computedAt,
    validUntil: state.validUntil,
    exportedAt: new Date(),
    storm: state.storm,
    stormMm: STORM_MM,
    stormDay: STORM_DAYS_AHEAD,
    pct: state.percentile,
    threshold: state.meta.flood_threshold_m3s,
    freshness: { level: f.level, englishReasons: f.reasons.map(([key, args]) => tIn('en', key, ...args)) },
  };
}

async function exportCsv(kind) {
  if (!state.ensemble) return;
  if (!state.timeline && state.timelinePromise) await state.timelinePromise;
  const timeline = state.timeline?.pct === state.percentile ? state.timeline : null;
  const info = exportContext();
  const stamp = fileStamp(state.runInfo?.initialisedAt || state.computedAt);
  const suffix = state.storm ? '-storm-scenario' : '';
  if (kind === '6h') {
    const { times, pooledPerStep } = state.ensemble;
    const steps = times.map((time, i) => ({
      time,
      p10: percentileOf(pooledPerStep[i], 10), p33: percentileOf(pooledPerStep[i], 33),
      p50: percentileOf(pooledPerStep[i], 50), p66: percentileOf(pooledPerStep[i], 66),
      p90: percentileOf(pooledPerStep[i], 90),
    }));
    downloadText(`manyfews-majalaya-6h-${stamp}WIB${suffix}.csv`, sixHourlyCsv(info, steps, timeline));
  } else {
    downloadText(`manyfews-majalaya-daily-${stamp}WIB${suffix}.csv`, dailyCsv(info, dailyRows()));
  }
}

/**
 * PDF goes through the print dialog. Before it opens, lay the map and chart out
 * at A4 width: Leaflet only learns its size from resize events, which printing
 * does not send, so it would otherwise print a screen-width map cropped on the
 * right, and the chart would be a shrunken screen-width drawing.
 */
function preparePrint() {
  if (!state.ready || document.body.classList.contains('printing')) return;
  stopPlaying();
  const centre = state.map.getCenter();
  const zoom = state.map.getZoom();
  document.body.classList.add('printing');
  state.map.invalidateSize({ pan: false });
  state.map.setView(centre, zoom, { animate: false });
  if (state.mode === 'forecast') drawChart({ width: 720, height: 300 });
  const scenario = state.storm ? t('scenarioStorm', STORM_MM, STORM_DAYS_AHEAD) : t('scenarioLive');
  const view = state.mode === 'explore'
    ? t('modeExplore')
    : t({ peak: 'mapViewPeak', time: 'mapViewTime', arrival: 'mapViewArrival', duration: 'mapViewDuration' }[state.mapView]);
  $('print-meta').textContent = [
    t('printedAt', formatDateTime(new Date())),
    t('printSettings', state.percentile, scenario, view),
    location.href,
  ].join(' · ');
  updateInfo();
  updateFreshness();
}

function finishPrint() {
  if (!document.body.classList.contains('printing')) return;
  const centre = state.map.getCenter();
  const zoom = state.map.getZoom();
  document.body.classList.remove('printing');
  state.map.invalidateSize({ pan: false });
  state.map.setView(centre, zoom, { animate: false });
  drawChart();
}

function wireExport() {
  $('export-csv-6h').addEventListener('click', () => exportCsv('6h'));
  $('export-csv-daily').addEventListener('click', () => exportCsv('daily'));
  $('export-pdf').addEventListener('click', () => {
    preparePrint();
    window.print();
  });
  window.addEventListener('beforeprint', preparePrint);
  window.addEventListener('afterprint', finishPrint);
}

// ---------------------------------------------------------- geolocation

function geoErrorMessage(error) {
  switch (error.code) {
    case error.PERMISSION_DENIED: return t('locateDenied');
    case error.POSITION_UNAVAILABLE: return t('locateUnavailable');
    case error.TIMEOUT: return t('locateTimeout');
    default: return t('locateUnavailable');
  }
}

function removeUserMarker() {
  if (state.userMarker) { state.map.removeLayer(state.userMarker); state.userMarker = null; }
  if (state.userAccuracyCircle) { state.map.removeLayer(state.userAccuracyCircle); state.userAccuracyCircle = null; }
  $('locate-btn').setAttribute('aria-pressed', 'false');
  $('locate-btn').textContent = t('locateButton');
}

function placeUserMarker(lat, lng, accuracy) {
  removeUserMarker();
  state.userMarker = L.marker([lat, lng], {
    icon: L.divIcon({
      className: 'you-are-here-icon',
      html: '<span class="you-are-here-dot"></span>',
      iconSize: [14, 14],
    }),
  }).addTo(state.map).bindPopup(t('youAreHere'));
  if (accuracy) {
    state.userAccuracyCircle = L.circle([lat, lng], {
      radius: accuracy, color: cssVar('--accent') || '#2a78d6', weight: 1, fillOpacity: 0.08,
      interactive: false,
    }).addTo(state.map);
  }
  state.userMarker.openPopup();
  state.map.panTo([lat, lng]);
  $('locate-btn').setAttribute('aria-pressed', 'true');
  $('locate-btn').textContent = t('locateButtonHide');
}

function wireLocate() {
  $('locate-btn').addEventListener('click', () => {
    if (state.userMarker) {
      removeUserMarker();
      $('locate-status').textContent = '';
      return;
    }
    if (!navigator.geolocation) {
      $('locate-status').textContent = t('locateUnsupported');
      return;
    }
    $('locate-status').textContent = t('locateLocating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        $('locate-status').textContent = '';
        placeUserMarker(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      },
      (error) => { $('locate-status').textContent = geoErrorMessage(error); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  });
}

// ------------------------------------------------------------------- setup

function setFlow(value) {
  const v = Number.isFinite(value) ? Math.round(Math.min(FLOW_MAX, Math.max(FLOW_MIN, value))) : state.flow;
  state.flow = v;
  $('flow-slider').value = String(v);
  $('flow-input').value = String(v);
  $('flow-slider').setAttribute('aria-valuetext', `${v} ${t('flowUnit')}`);
  scheduleRender();
}

function setTimeStep(step) {
  const n = state.ensemble.times.length;
  state.timeStep = Math.max(0, Math.min(n - 1, step));
  renderMap();
  drawChart();
}

function updatePlayButton() {
  const button = $('time-play');
  const playing = state.playTimer !== null;
  button.querySelector('.play').style.display = playing ? 'none' : '';
  button.querySelector('.pause').style.display = playing ? '' : 'none';
  button.setAttribute('aria-label', playing ? t('timePause') : t('timePlay'));
  button.setAttribute('aria-pressed', String(playing));
}

function stopPlaying() {
  if (state.playTimer === null) return;
  clearInterval(state.playTimer);
  state.playTimer = null;
  updatePlayButton();
}

function togglePlay() {
  if (state.playTimer !== null) { stopPlaying(); return; }
  const last = state.ensemble.times.length - 1;
  if (state.timeStep >= last) setTimeStep(0);
  state.playTimer = setInterval(() => {
    if (state.timeStep >= last) { stopPlaying(); return; }
    setTimeStep(state.timeStep + 1);
  }, PLAY_FRAME_MS);
  updatePlayButton();
}

function setMapView(view) {
  if (view !== 'time') stopPlaying();
  state.mapView = view;
  state.map.closePopup();
  renderMap();
  drawChart();
}

function wireControls() {
  const setMode = (mode, initial = false) => {
    stopPlaying();
    state.mode = mode;
    $('mode-forecast').setAttribute('aria-pressed', String(mode === 'forecast'));
    $('mode-explore').setAttribute('aria-pressed', String(mode === 'explore'));
    $('flow-control').hidden = mode !== 'explore';
    $('pct-control').hidden = mode !== 'forecast';
    $('storm-control').hidden = mode !== 'forecast';
    $('chart-panel').hidden = mode !== 'forecast';
    $('table-panel').hidden = mode !== 'forecast';
    if (!initial) {
      state.map.closePopup();
      render();
    }
  };

  $('mode-forecast').addEventListener('click', () => setMode('forecast'));
  $('mode-explore').addEventListener('click', () => setMode('explore'));

  // Apply the starting mode so the flow slider is hidden until it is relevant.
  setMode(state.mode, true);

  document.querySelectorAll('#pct-control button').forEach((button) => {
    button.addEventListener('click', () => {
      if (Number(button.dataset.pct) === state.percentile) return;
      state.percentile = Number(button.dataset.pct);
      document.querySelectorAll('#pct-control button').forEach((b) =>
        b.setAttribute('aria-pressed', String(b === button)));
      startTimeline();
      render();
    });
  });

  // Flow: slider for speed; buttons and a number box for exact values.
  $('flow-slider').addEventListener('input', () => setFlow(Number($('flow-slider').value)));
  document.querySelectorAll('.stepper [data-delta]').forEach((button) => {
    button.addEventListener('click', () => setFlow(state.flow + Number(button.dataset.delta)));
  });
  $('flow-input').addEventListener('change', () => setFlow(Number($('flow-input').value)));
  $('flow-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') setFlow(Number($('flow-input').value));
  });

  $('storm-toggle').addEventListener('change', async (event) => {
    state.storm = event.target.checked;
    await recomputeForecast();
    render();
    setStatusKey(state.storm ? 'stormOn' : 'stormOff',
      state.storm ? [STORM_MM, STORM_DAYS_AHEAD] : [], 'info', false);
  });

  document.querySelectorAll('#view-control button').forEach((button) => {
    button.addEventListener('click', () => setMapView(button.dataset.view));
  });
  $('time-slider').addEventListener('input', () => {
    stopPlaying();
    setTimeStep(Number($('time-slider').value));
  });
  $('time-prev').addEventListener('click', () => { stopPlaying(); setTimeStep(state.timeStep - 1); });
  $('time-next').addEventListener('click', () => { stopPlaying(); setTimeStep(state.timeStep + 1); });
  $('time-now').addEventListener('click', () => { stopPlaying(); setTimeStep(stepAt(Date.now())); });
  $('time-play').addEventListener('click', togglePlay);
  // Tapping the strip jumps to that moment.
  $('strip').addEventListener('click', (event) => {
    const rect = $('strip').getBoundingClientRect();
    const n = state.ensemble.times.length;
    const step = Math.round(((event.clientX - rect.left - 8) / (rect.width - 16)) * (n - 1));
    stopPlaying();
    state.timeStep = Math.max(0, Math.min(n - 1, step));
    setMapView('time');
  });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (state.mode === 'forecast') { drawChart(); drawStrip(); }
    }, 150);
  });
}

async function main() {
  initLocale();
  applyStaticTranslations();
  wireLanguageSwitch();

  try {
    const t0 = performance.now();

    setStatusKey('statusLoadingModelSized', [() => formatNumber(MODEL_SIZE_MB, 1)]);
    state.emulator = await FloodEmulator.load('data');
    state.meta = state.emulator.meta;
    [state.params, state.extent] = await Promise.all([
      fetch('data/params.json').then((response) => response.json()),
      loadExtent(),
    ]);

    adoptForecastData(await loadForecastData((key) => setStatusKey(key)));
    await recomputeForecast();

    // Reveal the panels *before* building the map - Leaflet measures its
    // container on construction, and a hidden one measures zero.
    $('info-panel').hidden = false;
    $('controls-panel').hidden = false;
    $('chart-panel').hidden = false;
    $('map-panel').hidden = false;
    $('table-panel').hidden = false;
    await nextFrame();

    initMap();
    wireControls();
    wireLocate();
    wireExport();
    wireFreshness();
    state.ready = true;
    updateInfo();
    updateFreshness();
    render();

    const elapsed = (performance.now() - t0) / 1000;
    const cells = state.emulator.n;
    setStatusKey('statusReady', [
      () => formatNumber(elapsed, 1),
      () => formatArea(cells * CELL_AREA_M2),
      () => formatNumber(cells),
      state.ensemble.nMembers, state.params.sets.length,
    ], 'info', false);
  } catch (error) {
    console.error(error);
    setStatusKey('statusError', [error.message], 'error', false);
  }
}

main();
