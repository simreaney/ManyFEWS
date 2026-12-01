/**
 * Minimal i18n: English + Indonesian, with locale auto-detected from the
 * browser and overridable by the user (persisted in localStorage).
 */

const STORAGE_KEY = 'manyfews-locale';

const STRINGS = {
  en: {
    docTitle: 'ManyFEWS — Majalaya flood forecast',
    metaDescription: 'Live ensemble flood forecast for Majalaya, West Java. Runs entirely in the browser.',
    title: 'ManyFEWS — Majalaya flood forecast',
    subtitle: 'Live ensemble forecast for the upper Citarum, West Java. Everything below is computed in your browser: there is no server. All times are WIB (UTC+7).',
    langButtonLabel: 'Language',

    statusLoadingModel: 'Loading the flood model…',
    statusLoadingModelSized: (mb) => `Loading the flood model (${mb} MB)…`,
    statusFetchingHistory: 'Fetching observed weather for the spin-up…',
    statusSpinningUp: 'Spinning up the catchment model…',
    statusFetchingForecast: 'Fetching the ensemble forecast…',
    statusRunning: 'Running the catchment model…',
    statusReady: (elapsed, area, cells, members, sets) =>
      `Ready in ${elapsed}s — a ${area} flood grid of ${cells} cells, each 2 × 2 m; ${members} weather members × ${sets} parameter sets.`,
    statusError: (message) => `Could not load: ${message}`,
    statusUpdating: 'Updating to the latest forecast…',
    statusUpdated: (issued) => `Updated to the forecast issued ${issued}.`,
    statusUpdateFailed: (message) => `Could not update (${message}). Still showing the earlier forecast.`,
    stormOn: (mm, day) => `Synthetic ${mm} mm storm applied on day ${day}.`,
    stormOff: 'Live forecast.',

    infoIssued: 'Forecast issued',
    infoIssuedDetail: (model, available) => `${model} weather ensemble run, via Open-Meteo. Available from ${available}.`,
    infoIssuedUnknown: 'Unknown',
    infoIssuedUnknownDetail: 'The weather model run time could not be retrieved.',
    infoComputed: 'Flood forecast computed',
    infoUpdates: 'Updated',
    infoUpdatesValue: (hours) => `Every ${hours} hours`,
    infoUpdatesDetail: (next, minutes) => `Next weather run expected around ${next}. This page checks for it every ${minutes} min.`,
    infoUpdatesOverdue: (next, minutes) => `Next weather run was expected around ${next} and is overdue. This page checks every ${minutes} min.`,
    infoUpdatesDetailUnknown: (minutes) => `This page checks for a new forecast every ${minutes} min.`,
    infoValid: 'Valid until',
    infoValidDetail: (days) => `End of the ${days}-day forecast.`,
    freshPillOk: (checked) => `Current — last checked ${checked}`,
    freshPillWarn: 'Check the warning above',
    freshPillStale: 'Out of date',
    exportLabel: 'Export',
    exportCsv6h: 'CSV · 6-hourly',
    exportCsvDaily: 'CSV · daily',
    exportPdf: 'PDF',
    exportPdfTitle: 'Opens the print dialog — choose "Save as PDF".',

    freshWarnTitle: 'Check before relying on this forecast.',
    freshStaleTitle: 'Out of date — do not read this as the current forecast.',
    freshRetry: 'Check again',
    freshReload: 'Reload page',
    freshChecking: 'Checking…',
    staleBadge: 'Out of date',
    reasonExpired: (valid) => `The forecast period ended at ${valid}.`,
    reasonRunAge: (issued, hours, every) =>
      `The weather model run behind this forecast is from ${issued}, ${hours} hours ago. New runs normally arrive every ${every} hours, so the source data are late.`,
    reasonRunAgeOnly: (issued, hours) => `The weather model run behind this forecast is from ${issued}, ${hours} hours ago.`,
    reasonRunUnknown: 'The weather model run time could not be confirmed, so the issue time of this forecast is unknown.',
    reasonComputedAge: (computed, hours) =>
      `This forecast was computed ${hours} hours ago (${computed}) and has not been updated since.`,
    reasonOffline: (computed) =>
      `Connection lost. The forecast shown was computed at ${computed} and cannot update until the connection returns.`,
    reasonCheckFailed: (computed) =>
      `The weather service could not be reached at the last check. The forecast shown was computed at ${computed}.`,
    reasonMembers: (got, expected) =>
      `Only ${got} of ${expected} weather ensemble members were usable, so the uncertainty bands are narrower than they should be.`,
    reasonTrimmed: (hours) => `Some ensemble members ended early; the last ${hours} hours of the forecast were dropped.`,
    reasonHorizon: (days, expected) => `The forecast covers only ${days} of the ${expected} days requested.`,
    reasonHistory: (have, expected) =>
      `The observed weather used to spin up the model is incomplete (${have} of ${expected} six-hour steps).`,

    modeLabel: 'View',
    modeForecast: 'Live forecast',
    modeExplore: 'Explore by flow',
    pctLabel: 'Confidence',
    pctMedian: 'Median',
    pct90: '90th percentile',
    flowLabel: 'River flow',
    flowUnit: 'm³/s',
    flowDown10: 'Decrease river flow by 10 m³/s',
    flowDown1: 'Decrease river flow by 1 m³/s',
    flowUp1: 'Increase river flow by 1 m³/s',
    flowUp10: 'Increase river flow by 10 m³/s',
    flowInputLabel: 'River flow in m³/s',
    scenarioLabel: 'Scenario',
    stormCheck: 'Add a 200 mm storm on day 2',

    locateLabel: 'Location',
    locateButton: 'Show my location',
    locateButtonHide: 'Hide my location',
    locateLocating: 'Locating…',
    locateDenied: 'Location permission was denied.',
    locateUnavailable: 'Your location is unavailable.',
    locateTimeout: 'Locating timed out.',
    locateUnsupported: 'Geolocation is not supported by this browser.',
    youAreHere: 'You are here',

    chartTitleH2: 'River flow forecast',
    chartSub: (members) => `100 rainfall-runoff parameter sets × ${members} weather ensemble members, at six-hourly steps.`,
    chartTitleSvg: 'River flow forecast with uncertainty bands',
    chartAxisLabel: 'River flow (m³/s)',
    chartAxisTime: 'Date (WIB)',
    chartFloodStart: (threshold) => `flooding starts — ${threshold} m³/s`,
    chartLegendP10P90: '10th–90th percentile',
    chartLegendP30P50: '30th–50th percentile',
    chartLegendMedian: 'Median',
    chartLegendMapTime: 'Time shown on the map',
    chartNow: (clock) => `Now ${clock}`,

    mapTitleH2: 'Flood map',
    mapSubDefault: 'The river channel is excluded — the model reports water there, but that is just the river.',
    mapSubExplore: (flow) => `Flooding at a chosen river flow of ${flow}, independent of any forecast. The river channel is excluded.`,
    mapSubForecast: (date, pct) => `Peak of the forecast, ${date}, at the ${pct}th percentile. The river channel is excluded.`,
    mapSubTime: (date, pct) => `Depth at ${date}, at the ${pct}th percentile. Drag the slider or press play to step through the forecast.`,
    mapSubArrival: (pct) => `When each place first floods, at the ${pct}th percentile. Tap the map for exact times.`,
    mapSubDuration: (pct) => `How long each place is flooded in total during the forecast, at the ${pct}th percentile. Tap the map for exact values.`,
    mapViewLabel: 'Map shows',
    mapViewPeak: 'Peak depth',
    mapViewTime: 'Depth over time',
    mapViewArrival: 'Arrival time',
    mapViewDuration: 'Duration',
    timeSliderLabel: 'Forecast time',
    timePlay: 'Play',
    timePause: 'Pause',
    timePrev: 'Previous 6 hours',
    timeNext: 'Next 6 hours',
    timeNow: 'Now',
    timeNote: 'Arrival and duration come from when the forecast river flow at each 6-hour step passes the level that wets each place. The depth model has no flood-wave travel time, so treat timings as accurate to about ±6 hours.',
    timelineComputing: (done) => `Working out when and where flooding occurs… ${done}%`,
    timelineNone: (pct) => `Nowhere floods at the ${pct}th percentile at any time in this forecast.`,
    stripLabel: 'Flooded area',
    legendDepth: 'Depth',
    legendArrival: 'Floods',
    legendDuration: 'Flooded for',
    legendLimit: 'Prediction area limit',
    legendCells: 'Flooded means deeper than 1 cm. The grid is made of 2 × 2 m cells (4 m² each).',
    arrivalBins: ['now or earlier', '< 6 h', '6–12 h', '12–24 h', '1–2 days', '2–3 days', '> 3 days'],
    durationBins: ['6 h', '12 h', '18–24 h', '1–2 days', '2–4 days', '> 4 days'],
    limitTooltip: 'Flood depth predictions are only available inside this outline.',
    statSituation: 'Situation',
    statFlow: 'River flow',
    statTime: 'Time',
    statFlooded: 'Flooded area',
    statDeepest: 'Deepest',
    statMeanWet: 'Mean depth where flooded',
    statFirstFlood: 'First flooding',
    statEverFlooded: 'Flooded at any time',
    statNext24h: 'Starts in the next 24 h',
    statLongest: 'Longest flooding',
    statOver24h: 'Flooded for 24 h or more',
    headlineNoFlooding: 'No flooding',
    headlineFlooding: 'Flooding',
    noFloodTitle: 'No flooding forecast.',
    noFloodBody: (peakFlow, pct, threshold) =>
      `Peak flow reaches ${peakFlow} at the ${pct}th percentile, below the ${threshold} m³/s at which flooding begins. The map will be empty — this is the normal result for this catchment. Try the storm scenario, or switch to Explore by flow.`,
    floodTitle: 'Flooding forecast.',
    floodBody: (area, pct, peakFlow) =>
      `${area} flooded at the ${pct}th percentile, peak flow ${peakFlow}.`,
    floodStormNote: 'Driven by a synthetic storm — this is not a real forecast.',
    hoursShort: (h) => `${h} h`,
    daysShort: (d) => `${d} days`,
    agoJustNow: 'just now',
    agoMinutes: (n) => `${n} min ago`,
    agoHours: (n) => `${n} h ago`,
    agoDays: (n) => `${n} days ago`,
    relIn: (span) => `in ${span}`,
    relAgo: (span) => `${span} ago`,

    popupDepthAt: (date) => `Depth at ${date}`,
    popupDepthFlow: (flow) => `Depth at ${flow}`,
    popupPeak: (pct) => `Peak depth (${pct}th percentile)`,
    popupArrives: 'Floods from',
    popupDuration: 'Time flooded',
    popupNotFlooded: 'Not flooded in this forecast',
    popupDry: 'Dry',
    popupChannel: 'River channel — not counted as flooding.',
    popupOutside: 'No prediction for this spot.',
    popupPending: 'Timing still being worked out…',

    tableTitleH2: 'Daily summary',
    tableSub: 'Peak flow per WIB calendar day across all members and parameter sets. The first and last days are only partly covered by the forecast.',
    thDate: 'Date', thP50: 'Peak flow p50 (m³/s)', thP90: 'Peak flow p90 (m³/s)',
    thArea: (pct) => `Max flooded area (p${pct})`, thStatus: 'Status',
    rowFlooding: 'Flooding possible', rowNoFlood: 'No flooding',
    rowPartDay: 'part day', rowToday: 'today',

    printedAt: (date) => `Printed ${date}`,
    printSettings: (pct, scenario, view) => `Confidence: ${pct}th percentile · Scenario: ${scenario} · Map: ${view}`,
    scenarioLive: 'live forecast',
    scenarioStorm: (mm, day) => `synthetic ${mm} mm storm on day ${day} (not a real forecast)`,

    footerWhatTitle: 'What this is',
    footerWhatBody: 'A demonstration port of <a href="https://github.com/simreaney/ManyFEWS">ManyFEWS</a>, running the full chain — Open-Meteo ensemble forecast, FAO56 evapotranspiration, a PDM soil store, two routing stores, and a per-cell flood-depth emulator — entirely client-side. Weather comes from <a href="https://open-meteo.com">Open-Meteo</a>; basemap from OpenStreetMap.',
    footerLimitsTitle: 'Limitations',
    footerLimits: [
      'The depth model is a statistical emulator of a 2D hydraulic model, not hydraulics. It is valid roughly between 50 and 300 m³/s; outside that range the fitted cubics diverge, so the input is clamped.',
      'Depth depends on peak flow alone — no hydrograph shape, no antecedent floodplain wetness, no breaches or blockages.',
      'Arrival times and durations only say when the river flow is high enough to flood each place. They are at six-hour resolution and include no travel time across the floodplain.',
      'The map only predicts depth inside the model domain, shown as a dashed outline — nothing is known outside it.',
      'Uncertainty shown is parametric only. It says nothing about whether the model structure or the underlying hydraulic model is right.',
      'Not an operational warning system. No alerts, no accounts, no oversight.',
    ],
    footerDevTitle: 'Developers',
    footerDevCredit: 'Created by Sim Reaney. Source code available on <a href="https://github.com/simreaney/ManyFEWS">GitHub</a>.',
    footerDevProject: 'This is from the <a href="https://gtr.ukri.org/find-research-and-innovation/project/0705b67b-a8e7-48d0-a7d4-a0127e641065">JavaFloodOne research project</a>, co-funded by NERC in the UK and Ristekdikti in Indonesia.',
    footerDevPartners: 'The project was a collaboration between Durham University, UK, the Bandung Institute of Technology (ITB), Indonesia, and the UK Centre for Ecology & Hydrology, UK.',
  },

  id: {
    docTitle: 'ManyFEWS — Prakiraan banjir Majalaya',
    metaDescription: 'Prakiraan banjir ansambel langsung untuk Majalaya, Jawa Barat. Berjalan sepenuhnya di peramban.',
    title: 'ManyFEWS — Prakiraan banjir Majalaya',
    subtitle: 'Prakiraan ansambel langsung untuk hulu Citarum, Jawa Barat. Semua di bawah ini dihitung di peramban Anda: tidak ada server. Semua waktu dalam WIB (UTC+7).',
    langButtonLabel: 'Bahasa',

    statusLoadingModel: 'Memuat model banjir…',
    statusLoadingModelSized: (mb) => `Memuat model banjir (${mb} MB)…`,
    statusFetchingHistory: 'Mengambil data cuaca teramati untuk pemanasan model…',
    statusSpinningUp: 'Memanaskan model DAS…',
    statusFetchingForecast: 'Mengambil prakiraan ansambel…',
    statusRunning: 'Menjalankan model DAS…',
    statusReady: (elapsed, area, cells, members, sets) =>
      `Siap dalam ${elapsed} dtk — grid banjir seluas ${area} berisi ${cells} sel berukuran 2 × 2 m; ${members} anggota cuaca × ${sets} set parameter.`,
    statusError: (message) => `Tidak dapat memuat: ${message}`,
    statusUpdating: 'Memperbarui ke prakiraan terbaru…',
    statusUpdated: (issued) => `Diperbarui ke prakiraan yang diterbitkan ${issued}.`,
    statusUpdateFailed: (message) => `Tidak dapat memperbarui (${message}). Masih menampilkan prakiraan sebelumnya.`,
    stormOn: (mm, day) => `Hujan lebat sintetis ${mm} mm diterapkan pada hari ke-${day}.`,
    stormOff: 'Prakiraan langsung.',

    infoIssued: 'Prakiraan diterbitkan',
    infoIssuedDetail: (model, available) => `Run ansambel cuaca ${model}, melalui Open-Meteo. Tersedia sejak ${available}.`,
    infoIssuedUnknown: 'Tidak diketahui',
    infoIssuedUnknownDetail: 'Waktu run model cuaca tidak dapat diambil.',
    infoComputed: 'Prakiraan banjir dihitung',
    infoUpdates: 'Diperbarui',
    infoUpdatesValue: (hours) => `Setiap ${hours} jam`,
    infoUpdatesDetail: (next, minutes) => `Run cuaca berikutnya diperkirakan sekitar ${next}. Halaman ini memeriksanya setiap ${minutes} menit.`,
    infoUpdatesOverdue: (next, minutes) => `Run cuaca berikutnya diperkirakan sekitar ${next} dan sudah terlambat. Halaman ini memeriksa setiap ${minutes} menit.`,
    infoUpdatesDetailUnknown: (minutes) => `Halaman ini memeriksa prakiraan baru setiap ${minutes} menit.`,
    infoValid: 'Berlaku hingga',
    infoValidDetail: (days) => `Akhir prakiraan ${days} hari.`,
    freshPillOk: (checked) => `Terkini — terakhir diperiksa ${checked}`,
    freshPillWarn: 'Periksa peringatan di atas',
    freshPillStale: 'Kedaluwarsa',
    exportLabel: 'Ekspor',
    exportCsv6h: 'CSV · per 6 jam',
    exportCsvDaily: 'CSV · harian',
    exportPdf: 'PDF',
    exportPdfTitle: 'Membuka dialog cetak — pilih "Simpan sebagai PDF".',

    freshWarnTitle: 'Periksa sebelum mengandalkan prakiraan ini.',
    freshStaleTitle: 'Kedaluwarsa — jangan anggap ini sebagai prakiraan terkini.',
    freshRetry: 'Periksa lagi',
    freshReload: 'Muat ulang halaman',
    freshChecking: 'Memeriksa…',
    staleBadge: 'Kedaluwarsa',
    reasonExpired: (valid) => `Periode prakiraan berakhir pada ${valid}.`,
    reasonRunAge: (issued, hours, every) =>
      `Run model cuaca untuk prakiraan ini berasal dari ${issued}, ${hours} jam yang lalu. Run baru biasanya tersedia setiap ${every} jam, jadi data sumber terlambat.`,
    reasonRunAgeOnly: (issued, hours) => `Run model cuaca untuk prakiraan ini berasal dari ${issued}, ${hours} jam yang lalu.`,
    reasonRunUnknown: 'Waktu run model cuaca tidak dapat dipastikan, sehingga waktu terbit prakiraan ini tidak diketahui.',
    reasonComputedAge: (computed, hours) =>
      `Prakiraan ini dihitung ${hours} jam yang lalu (${computed}) dan belum diperbarui sejak itu.`,
    reasonOffline: (computed) =>
      `Koneksi terputus. Prakiraan yang ditampilkan dihitung pada ${computed} dan tidak dapat diperbarui sampai koneksi kembali.`,
    reasonCheckFailed: (computed) =>
      `Layanan cuaca tidak dapat dihubungi pada pemeriksaan terakhir. Prakiraan yang ditampilkan dihitung pada ${computed}.`,
    reasonMembers: (got, expected) =>
      `Hanya ${got} dari ${expected} anggota ansambel cuaca yang dapat digunakan, sehingga pita ketidakpastian lebih sempit dari seharusnya.`,
    reasonTrimmed: (hours) => `Beberapa anggota ansambel berakhir lebih awal; ${hours} jam terakhir prakiraan dihapus.`,
    reasonHorizon: (days, expected) => `Prakiraan hanya mencakup ${days} dari ${expected} hari yang diminta.`,
    reasonHistory: (have, expected) =>
      `Data cuaca teramati untuk pemanasan model tidak lengkap (${have} dari ${expected} langkah enam jam).`,

    modeLabel: 'Tampilan',
    modeForecast: 'Prakiraan langsung',
    modeExplore: 'Jelajahi berdasarkan debit',
    pctLabel: 'Tingkat keyakinan',
    pctMedian: 'Median',
    pct90: 'Persentil ke-90',
    flowLabel: 'Debit sungai',
    flowUnit: 'm³/dtk',
    flowDown10: 'Kurangi debit sungai 10 m³/dtk',
    flowDown1: 'Kurangi debit sungai 1 m³/dtk',
    flowUp1: 'Tambah debit sungai 1 m³/dtk',
    flowUp10: 'Tambah debit sungai 10 m³/dtk',
    flowInputLabel: 'Debit sungai dalam m³/dtk',
    scenarioLabel: 'Skenario',
    stormCheck: 'Tambahkan hujan lebat 200 mm pada hari ke-2',

    locateLabel: 'Lokasi',
    locateButton: 'Tampilkan lokasi saya',
    locateButtonHide: 'Sembunyikan lokasi saya',
    locateLocating: 'Mencari lokasi…',
    locateDenied: 'Izin lokasi ditolak.',
    locateUnavailable: 'Lokasi Anda tidak tersedia.',
    locateTimeout: 'Pencarian lokasi habis waktu.',
    locateUnsupported: 'Peramban ini tidak mendukung geolokasi.',
    youAreHere: 'Anda di sini',

    chartTitleH2: 'Prakiraan debit sungai',
    chartSub: (members) => `100 set parameter hujan-limpasan × ${members} anggota ansambel cuaca, dengan langkah waktu enam jam.`,
    chartTitleSvg: 'Prakiraan debit sungai dengan pita ketidakpastian',
    chartAxisLabel: 'Debit sungai (m³/dtk)',
    chartAxisTime: 'Tanggal (WIB)',
    chartFloodStart: (threshold) => `banjir mulai — ${threshold} m³/dtk`,
    chartLegendP10P90: 'Persentil ke-10–90',
    chartLegendP30P50: 'Persentil ke-30–50',
    chartLegendMedian: 'Median',
    chartLegendMapTime: 'Waktu yang ditampilkan di peta',
    chartNow: (clock) => `Sekarang ${clock}`,

    mapTitleH2: 'Peta banjir',
    mapSubDefault: 'Alur sungai tidak disertakan — model melaporkan air di sana, tetapi itu hanya sungai.',
    mapSubExplore: (flow) => `Genangan pada debit sungai pilihan ${flow}, terlepas dari prakiraan mana pun. Alur sungai tidak disertakan.`,
    mapSubForecast: (date, pct) => `Puncak prakiraan, ${date}, pada persentil ke-${pct}. Alur sungai tidak disertakan.`,
    mapSubTime: (date, pct) => `Kedalaman pada ${date}, pada persentil ke-${pct}. Geser penggeser atau tekan putar untuk menelusuri prakiraan.`,
    mapSubArrival: (pct) => `Kapan setiap tempat mulai tergenang, pada persentil ke-${pct}. Ketuk peta untuk waktu yang tepat.`,
    mapSubDuration: (pct) => `Berapa lama total setiap tempat tergenang selama prakiraan, pada persentil ke-${pct}. Ketuk peta untuk nilai yang tepat.`,
    mapViewLabel: 'Peta menampilkan',
    mapViewPeak: 'Kedalaman puncak',
    mapViewTime: 'Kedalaman per waktu',
    mapViewArrival: 'Waktu tiba banjir',
    mapViewDuration: 'Lama genangan',
    timeSliderLabel: 'Waktu prakiraan',
    timePlay: 'Putar',
    timePause: 'Jeda',
    timePrev: '6 jam sebelumnya',
    timeNext: '6 jam berikutnya',
    timeNow: 'Sekarang',
    timeNote: 'Waktu tiba dan lama genangan berasal dari kapan debit sungai prakiraan pada setiap langkah 6 jam melewati batas yang membuat setiap tempat tergenang. Model kedalaman tidak memperhitungkan waktu tempuh gelombang banjir, jadi anggap ketepatan waktunya sekitar ±6 jam.',
    timelineComputing: (done) => `Menghitung kapan dan di mana banjir terjadi… ${done}%`,
    timelineNone: (pct) => `Tidak ada tempat yang tergenang pada persentil ke-${pct} di sepanjang prakiraan ini.`,
    stripLabel: 'Luas tergenang',
    legendDepth: 'Kedalaman',
    legendArrival: 'Tergenang',
    legendDuration: 'Tergenang selama',
    legendLimit: 'Batas area prakiraan',
    legendCells: 'Tergenang berarti lebih dalam dari 1 cm. Grid terdiri dari sel 2 × 2 m (masing-masing 4 m²).',
    arrivalBins: ['sekarang atau sebelumnya', '< 6 jam', '6–12 jam', '12–24 jam', '1–2 hari', '2–3 hari', '> 3 hari'],
    durationBins: ['6 jam', '12 jam', '18–24 jam', '1–2 hari', '2–4 hari', '> 4 hari'],
    limitTooltip: 'Prakiraan kedalaman banjir hanya tersedia di dalam garis ini.',
    statSituation: 'Situasi',
    statFlow: 'Debit sungai',
    statTime: 'Waktu',
    statFlooded: 'Luas tergenang',
    statDeepest: 'Terdalam',
    statMeanWet: 'Kedalaman rata-rata area tergenang',
    statFirstFlood: 'Banjir pertama',
    statEverFlooded: 'Tergenang kapan pun',
    statNext24h: 'Mulai dalam 24 jam ke depan',
    statLongest: 'Genangan terlama',
    statOver24h: 'Tergenang 24 jam atau lebih',
    headlineNoFlooding: 'Tidak ada banjir',
    headlineFlooding: 'Banjir',
    noFloodTitle: 'Tidak ada prakiraan banjir.',
    noFloodBody: (peakFlow, pct, threshold) =>
      `Debit puncak mencapai ${peakFlow} pada persentil ke-${pct}, di bawah ${threshold} m³/dtk saat banjir mulai terjadi. Peta akan kosong — ini hasil normal untuk DAS ini. Coba skenario hujan lebat, atau beralih ke Jelajahi berdasarkan debit.`,
    floodTitle: 'Banjir diprakirakan.',
    floodBody: (area, pct, peakFlow) =>
      `${area} tergenang pada persentil ke-${pct}, debit puncak ${peakFlow}.`,
    floodStormNote: 'Didorong oleh hujan lebat sintetis — ini bukan prakiraan nyata.',
    hoursShort: (h) => `${h} jam`,
    daysShort: (d) => `${d} hari`,
    agoJustNow: 'baru saja',
    agoMinutes: (n) => `${n} menit lalu`,
    agoHours: (n) => `${n} jam lalu`,
    agoDays: (n) => `${n} hari lalu`,
    relIn: (span) => `${span} lagi`,
    relAgo: (span) => `${span} lalu`,

    popupDepthAt: (date) => `Kedalaman pada ${date}`,
    popupDepthFlow: (flow) => `Kedalaman pada ${flow}`,
    popupPeak: (pct) => `Kedalaman puncak (persentil ke-${pct})`,
    popupArrives: 'Tergenang mulai',
    popupDuration: 'Lama tergenang',
    popupNotFlooded: 'Tidak tergenang dalam prakiraan ini',
    popupDry: 'Kering',
    popupChannel: 'Alur sungai — tidak dihitung sebagai banjir.',
    popupOutside: 'Tidak ada prakiraan untuk titik ini.',
    popupPending: 'Waktu masih dihitung…',

    tableTitleH2: 'Ringkasan harian',
    tableSub: 'Debit puncak per hari kalender WIB di semua anggota dan set parameter. Hari pertama dan terakhir hanya sebagian tercakup oleh prakiraan.',
    thDate: 'Tanggal', thP50: 'Debit puncak p50 (m³/dtk)', thP90: 'Debit puncak p90 (m³/dtk)',
    thArea: (pct) => `Luas tergenang maks. (p${pct})`, thStatus: 'Status',
    rowFlooding: 'Banjir mungkin terjadi', rowNoFlood: 'Tidak ada banjir',
    rowPartDay: 'sebagian hari', rowToday: 'hari ini',

    printedAt: (date) => `Dicetak ${date}`,
    printSettings: (pct, scenario, view) => `Tingkat keyakinan: persentil ke-${pct} · Skenario: ${scenario} · Peta: ${view}`,
    scenarioLive: 'prakiraan langsung',
    scenarioStorm: (mm, day) => `hujan lebat sintetis ${mm} mm pada hari ke-${day} (bukan prakiraan nyata)`,

    footerWhatTitle: 'Tentang situs ini',
    footerWhatBody: 'Sebuah demonstrasi dari <a href="https://github.com/simreaney/ManyFEWS">ManyFEWS</a>, menjalankan seluruh rantai proses — prakiraan ansambel Open-Meteo, evapotranspirasi FAO56, penyimpanan tanah PDM, dua penyimpanan aliran, dan emulator kedalaman banjir per sel — sepenuhnya di sisi klien. Data cuaca dari <a href="https://open-meteo.com">Open-Meteo</a>; peta dasar dari OpenStreetMap.',
    footerLimitsTitle: 'Keterbatasan',
    footerLimits: [
      'Model kedalaman adalah emulator statistik dari model hidraulik 2D, bukan hidraulika itu sendiri. Model ini valid kira-kira antara 50 dan 300 m³/dtk; di luar rentang itu kurva kubik yang dipasang menyimpang, sehingga masukan dibatasi (clamped).',
      'Kedalaman hanya bergantung pada debit puncak — tanpa bentuk hidrograf, tanpa kondisi kebasahan dataran banjir sebelumnya, tanpa jebolnya tanggul atau penyumbatan.',
      'Waktu tiba dan lama genangan hanya menunjukkan kapan debit sungai cukup tinggi untuk menggenangi setiap tempat. Resolusinya enam jam dan tidak memperhitungkan waktu tempuh air di dataran banjir.',
      'Peta hanya memprakirakan kedalaman di dalam domain model yang ditampilkan sebagai garis putus-putus — tidak ada informasi di luarnya.',
      'Ketidakpastian yang ditampilkan hanya bersifat parametrik. Ini tidak mengatakan apa pun tentang apakah struktur model atau model hidraulik yang mendasarinya sudah benar.',
      'Bukan sistem peringatan operasional. Tidak ada peringatan, akun, atau pengawasan.',
    ],
    footerDevTitle: 'Pengembang',
    footerDevCredit: 'Dibuat oleh Sim Reaney. Kode sumber tersedia di <a href="https://github.com/simreaney/ManyFEWS">GitHub</a>.',
    footerDevProject: 'Ini berasal dari <a href="https://gtr.ukri.org/find-research-and-innovation/project/0705b67b-a8e7-48d0-a7d4-a0127e641065">proyek penelitian JavaFloodOne</a>, didanai bersama oleh NERC di Inggris dan Ristekdikti di Indonesia.',
    footerDevPartners: 'Proyek ini merupakan kolaborasi antara Durham University, Inggris, Institut Teknologi Bandung (ITB), Indonesia, dan UK Centre for Ecology & Hydrology, Inggris.',
  },
};

let locale = 'en';

function detectLocale() {
  let stored = null;
  try { stored = localStorage.getItem(STORAGE_KEY); } catch { /* storage blocked */ }
  if (stored === 'en' || stored === 'id') return stored;

  const candidates = navigator.languages && navigator.languages.length
    ? navigator.languages
    : [navigator.language];
  const isIndonesian = candidates.some((tag) => (tag || '').toLowerCase().startsWith('id'));
  return isIndonesian ? 'id' : 'en';
}

export function getLocale() {
  return locale;
}

export function setLocale(next) {
  locale = STRINGS[next] ? next : 'en';
  try { localStorage.setItem(STORAGE_KEY, locale); } catch { /* storage blocked */ }
  document.documentElement.lang = locale;
}

export function initLocale() {
  setLocale(detectLocale());
}

/** Look up a string in a given locale, falling back to English. */
export function tIn(loc, key, ...args) {
  const entry = (STRINGS[loc] && STRINGS[loc][key] !== undefined)
    ? STRINGS[loc][key]
    : STRINGS.en[key];
  return typeof entry === 'function' ? entry(...args) : entry;
}

/** Look up a string (or template function) for the active locale, falling back to English. */
export function t(key, ...args) {
  return tIn(locale, key, ...args);
}
