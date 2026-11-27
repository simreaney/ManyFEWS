/**
 * Open-Meteo ingestion in the browser.
 *
 * Mirrors manyfews_core/weather.py. Both endpoints send
 * `access-control-allow-origin: *`, so a page served from GitHub Pages can call
 * them directly - no proxy, no key, no backend.
 *
 * Hourly values are aggregated into the six-hour buckets the model wants:
 * rainfall sums, temperature keeps the extremes, humidity and the decomposed
 * wind components average.
 */

const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';

// gfs_seamless takes its first ten days from GEFS 0.25°, so that model's run
// metadata dates the part of the forecast that matters. Same CORS policy as
// the data endpoints.
const RUN_META_URL = 'https://ensemble-api.open-meteo.com/data/ncep_gefs025/static/meta.json';

const HOURLY = [
  'precipitation',
  'temperature_2m',
  'windspeed_10m',
  'winddirection_10m',
  'relativehumidity_2m',
].join(',');

const KELVIN = 273.15;
const BUCKET_HOURS = 6;
export const STEP_MS = BUCKET_HOURS * 3600 * 1000;
const SERIES_KEYS = ['times', 'rh', 'tmaxK', 'tminK', 'windU', 'windV', 'precip'];

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function daysFromToday(offset) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
}

async function getJson(url, params) {
  const query = new URLSearchParams({ ...params, timeformat: 'unixtime', timezone: 'UTC' });
  // no-cache: revalidate, so a periodic refresh cannot be served yesterday's copy.
  const response = await fetch(`${url}?${query}`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Open-Meteo returned HTTP ${response.status}`);
  return response.json();
}

/**
 * When the weather model behind the ensemble last ran, and how often it runs.
 *
 * @returns {Promise<{model: string, initialisedAt: Date, availableAt: Date, updateIntervalMs: number}>}
 */
export async function fetchRunInfo() {
  const response = await fetch(RUN_META_URL, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Open-Meteo returned HTTP ${response.status}`);
  const meta = await response.json();
  const init = Number(meta.last_run_initialisation_time);
  const available = Number(meta.last_run_availability_time);
  const interval = Number(meta.update_interval_seconds);
  if (!(init > 0 && available > 0 && interval > 0)) {
    throw new Error('Open-Meteo model metadata is missing run times');
  }
  return {
    model: 'NCEP GEFS',
    initialisedAt: new Date(init * 1000),
    availableAt: new Date(available * 1000),
    updateIntervalMs: interval * 1000,
  };
}

/** True if a series has no missing six-hour steps. */
export function isContinuous(series) {
  const { times } = series;
  for (let i = 1; i < times.length; i++) {
    if (times[i] - times[i - 1] !== STEP_MS) return false;
  }
  return times.length > 0;
}

/**
 * Make ensemble members safe to pool, and say what was lost doing it.
 *
 * bucketTo6h drops incomplete buckets, so a member with a hole in its data
 * comes back shorter *and shifted*: pooling it step by step with the others
 * would mix different times. Such members are left out. The rest are cut to
 * their common length, since members can end at different times.
 *
 * @returns {{members: object[], dropped: number, trimmedSteps: number}}
 */
export function reconcileMembers(members) {
  const continuous = members.filter(isContinuous);
  if (!continuous.length) throw new Error('No ensemble member had a complete series');
  const start = continuous[0].times[0].getTime();
  const kept = continuous.filter((m) => m.times[0].getTime() === start);

  const length = Math.min(...kept.map((m) => m.times.length));
  const longest = Math.max(...kept.map((m) => m.times.length));
  const trimmed = kept.map((m) => {
    const out = { ...m };
    for (const key of SERIES_KEYS) out[key] = m[key].slice(0, length);
    return out;
  });
  return { members: trimmed, dropped: members.length - kept.length, trimmedSteps: longest - length };
}

/** Wind speed and meteorological direction to components, m/s. */
export function windComponents(speedKmh, directionDeg) {
  const speed = speedKmh / 3.6;
  const rad = (directionDeg * Math.PI) / 180;
  return [-speed * Math.sin(rad), -speed * Math.cos(rad)];
}

/**
 * Aggregate one member's hourly series into six-hour buckets.
 *
 * Incomplete buckets are dropped rather than guessed at, which is what the
 * archive's null-padded recent days produce.
 */
export function bucketTo6h(hourly, suffix = '') {
  const times = hourly.time || [];
  const precip = hourly[`precipitation${suffix}`] || [];
  const temp = hourly[`temperature_2m${suffix}`] || [];
  const wspd = hourly[`windspeed_10m${suffix}`] || [];
  const wdir = hourly[`winddirection_10m${suffix}`] || [];
  const rh = hourly[`relativehumidity_2m${suffix}`] || [];

  const out = { times: [], rh: [], tmaxK: [], tminK: [], windU: [], windV: [], precip: [] };
  const end = times.length - (times.length % BUCKET_HOURS);

  for (let start = 0; start < end; start += BUCKET_HOURS) {
    let sumP = 0, sumRH = 0, sumU = 0, sumV = 0;
    let tMax = -Infinity, tMin = Infinity;
    let count = 0;
    let complete = true;

    for (let i = start; i < start + BUCKET_HOURS; i++) {
      if (precip[i] == null || temp[i] == null || rh[i] == null ||
          wspd[i] == null || wdir[i] == null) {
        complete = false;
        break;
      }
      sumP += precip[i];
      sumRH += rh[i];
      tMax = Math.max(tMax, temp[i]);
      tMin = Math.min(tMin, temp[i]);
      const [u, v] = windComponents(wspd[i], wdir[i]);
      sumU += u;
      sumV += v;
      count++;
    }
    if (!complete) continue;

    out.times.push(new Date(times[start] * 1000));
    out.precip.push(sumP);
    out.rh.push(sumRH / count);
    out.tmaxK.push(tMax + KELVIN);
    out.tminK.push(tMin + KELVIN);
    out.windU.push(sumU / count);
    out.windV.push(sumV / count);
  }

  // Truncate to whole days - the model groups four buckets per day.
  const whole = Math.floor(out.times.length / 4) * 4;
  for (const key of Object.keys(out)) out[key] = out[key].slice(0, whole);
  return out;
}

/** Ensemble member suffixes present in a response, control run first. */
export function memberSuffixes(hourly) {
  const found = [];
  for (const key of Object.keys(hourly)) {
    if (key === 'precipitation') found.push('');
    else if (key.startsWith('precipitation_member')) found.push(key.slice('precipitation'.length));
  }
  return found.sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
}

/**
 * Observed history for the spin-up.
 *
 * Ends `lagDays` back because Open-Meteo's archive trails real time by about
 * five days; asking for anything more recent returns nulls, which silently
 * shift the day grouping.
 */
export async function fetchHistory(catchment, days = 29, lagDays = 6) {
  const end = daysFromToday(-lagDays);
  const start = new Date(end.getTime() - (days - 1) * 86400000);

  const raw = await getJson(ARCHIVE_URL, {
    latitude: catchment.weather_lat,
    longitude: catchment.weather_lon,
    hourly: HOURLY,
    start_date: isoDate(start),
    end_date: isoDate(end),
  });

  const series = bucketTo6h(raw.hourly || {});
  if (series.times.length < days * 4 - 4) {
    throw new Error(
      `Archive returned only ${series.times.length} of ${days * 4} expected buckets.`
    );
  }
  return series;
}

/** The ensemble forecast, one series per member. */
export async function fetchForecast(catchment, { model = 'gfs_seamless', days = 16, maxMembers = 10 } = {}) {
  const start = daysFromToday(0);
  const end = new Date(start.getTime() + (days - 1) * 86400000);

  const raw = await getJson(ENSEMBLE_URL, {
    latitude: catchment.weather_lat,
    longitude: catchment.weather_lon,
    hourly: HOURLY,
    models: model,
    start_date: isoDate(start),
    end_date: isoDate(end),
  });

  const hourly = raw.hourly || {};
  let suffixes = memberSuffixes(hourly);
  if (!suffixes.length) throw new Error('Open-Meteo response contained no precipitation data');
  if (maxMembers > 0) suffixes = suffixes.slice(0, maxMembers);

  return suffixes.map((suffix) => ({
    member: suffix ? `member${suffix.slice('_member'.length)}` : 'control',
    ...bucketTo6h(hourly, suffix),
  }));
}

/**
 * Replace one day's rainfall with a design storm.
 *
 * Mirrors the Django test mode, which replaces rather than adds. Note that its
 * 100 mm default is not enough to flood this catchment - roughly 200 mm is.
 */
export function injectStorm(series, totalMm, daysAhead) {
  const first = series.times[0];
  const dayStart = Date.UTC(
    first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate() + daysAhead
  );
  const dayEnd = dayStart + 86400000;

  const target = [];
  series.times.forEach((t, i) => {
    if (t.getTime() >= dayStart && t.getTime() < dayEnd) target.push(i);
  });
  if (!target.length) return series;

  const precip = [...series.precip];
  for (const i of target) precip[i] = totalMm / target.length;
  return { ...series, precip };
}
