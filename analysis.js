(function () {
  'use strict';

  const tabDailyView = document.getElementById('tabDailyView');
  const tabAnalysisView = document.getElementById('tabAnalysisView');
  const dailyHeaderControls = document.getElementById('dailyHeaderControls');
  const analysisHeaderControls = document.getElementById('analysisHeaderControls');
  const dailyScrollableContent = document.getElementById('dailyScrollableContent');
  const analysisScreen = document.getElementById('analysisScreen');
  const analysisContentRoot = document.getElementById('analysisContentRoot');
  const analysisTimeframeBar = document.getElementById('analysisTimeframeBar');
  const analysisRangeLabel = document.getElementById('analysisRangeLabel');
  const btnAnalysisPrev = document.getElementById('btnAnalysisPrev');
  const btnAnalysisNext = document.getElementById('btnAnalysisNext');

  if (!analysisScreen || !analysisContentRoot) return;

  const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MOOD_EMOJI = {
    crying: '😭',
    struggling: '😣',
    neutral: '😐',
    relieved: '😌',
    good: '🙂',
    glowing: '✨'
  };
  const MOOD_SCORE = {
    crying: 1,
    struggling: 2,
    neutral: 3,
    relieved: 4,
    good: 5,
    glowing: 6
  };
  const WATER_TIER = { low: 1, normal: 2, high: 3 };
  const WATER_LABEL = { low: '< 2L', normal: '2L', high: '> 2L' };
  const CHEVRON_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M3.33333 10L8 5.33333L12.6667 10" stroke="#386652" stroke-width="1.66667" stroke-linecap="round" stroke-linejoin="round" /></svg>';

  let activeView = 'daily'; // 'daily' | 'analysis'
  let timeframe = 'weekly'; // 'weekly' | 'monthly' | 'yearly'
  let periodOffset = 0; // 0 = current week/month/year, -1 = previous, etc.
  let symptomOverlayMode = 'none'; // 'none' | 'sleep' | 'humidity' | 'exercise'
  let analysisPhotoFilter = 'All'; // 'All' | 'Selfie' | 'Meals'
  let savedDailyScrollY = 0;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeDate(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function toDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getLogsMap() {
    if (window.EczemaJournalAPI && typeof window.EczemaJournalAPI.getAllLogsByDate === 'function') {
      return window.EczemaJournalAPI.getAllLogsByDate() || {};
    }
    try {
      const raw = localStorage.getItem('ECZEMA_JOURNAL_LOGS_BY_DATE_V2');
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function toast(msg) {
    if (window.EczemaJournalAPI && typeof window.EczemaJournalAPI.showToast === 'function') {
      window.EczemaJournalAPI.showToast(msg);
    }
  }

  // Extractors for a single day log snapshot
  function getSliderVal(log, prefix, exactKey) {
    if (!log || !log.sliders) return null;
    if (exactKey && typeof log.sliders[exactKey] === 'number') {
      return log.sliders[exactKey];
    }
    const foundKey = Object.keys(log.sliders).find((k) => k.startsWith(prefix));
    if (foundKey && typeof log.sliders[foundKey] === 'number') {
      return log.sliders[foundKey];
    }
    return null;
  }

  function parseBedTimeHours(timeStr) {
    if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return null;
    const [hh, mm] = timeStr.split(':').map(Number);
    if (isNaN(hh) || isNaN(mm)) return null;
    let hrs = hh + mm / 60;
    // Map overnight bedtimes (e.g. 00:30, 01:15) after 24 so 22:30 -> 22.5 and 00:30 -> 24.5
    if (hrs < 12) hrs += 24;
    return hrs;
  }

  function formatBedTimeFromHours(hrs) {
    if (hrs == null || isNaN(hrs)) return '—';
    const wrapped = ((hrs % 24) + 24) % 24;
    const totalMins = Math.round(wrapped * 60);
    const h24 = Math.floor(totalMins / 60) % 24;
    const m = totalMins % 60;
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  }

  function computeSleepDurationHours(bedStr, wakeStr) {
    if (!bedStr || !wakeStr || !bedStr.includes(':') || !wakeStr.includes(':')) return null;
    const [bh, bm] = bedStr.split(':').map(Number);
    const [wh, wm] = wakeStr.split(':').map(Number);
    if ([bh, bm, wh, wm].some(isNaN)) return null;
    let bedMin = bh * 60 + bm;
    let wakeMin = wh * 60 + wm;
    if (wakeMin <= bedMin) wakeMin += 24 * 60;
    const diffHours = (wakeMin - bedMin) / 60;
    return diffHours > 0 && diffHours <= 20 ? Number(diffHours.toFixed(2)) : null;
  }

  function getActiveChipLabels(log, wrapId) {
    if (!log || !log.chipLists || !Array.isArray(log.chipLists[wrapId])) return [];
    return log.chipLists[wrapId].filter((c) => c && c.active && c.label).map((c) => c.label);
  }

  // Build period buckets based on timeframe ('weekly' | 'monthly' | 'yearly') and periodOffset
  function buildPeriodData() {
    const logsMap = getLogsMap();
    const today = normalizeDate(new Date());

    if (timeframe === 'weekly') {
      // 7-day rolling window ending on today + (periodOffset * 7)
      const endDate = new Date(today);
      endDate.setDate(today.getDate() + periodOffset * 7);
      const startDate = new Date(endDate);
      startDate.setDate(endDate.getDate() - 6);

      const days = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(startDate);
        d.setDate(startDate.getDate() + i);
        const key = toDateKey(d);
        days.push({
          date: d,
          key,
          shortLabel: SHORT_DAYS[d.getDay()],
          fullLabel: `${SHORT_DAYS[d.getDay()]}, ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`,
          log: logsMap[key] || null
        });
      }

      const rangeText = `${startDate.getDate()} ${SHORT_MONTHS[startDate.getMonth()]} – ${endDate.getDate()} ${SHORT_MONTHS[endDate.getMonth()]} ${endDate.getFullYear()}`;
      return {
        timeframe: 'weekly',
        totalDays: 7,
        denomLabel: '7',
        rangeText,
        days,
        buckets: days.map((d) => ({
          label: d.shortLabel,
          fullLabel: d.fullLabel,
          days: [d]
        }))
      };
    }

    if (timeframe === 'monthly') {
      const targetMonthDate = new Date(today.getFullYear(), today.getMonth() + periodOffset, 1);
      const year = targetMonthDate.getFullYear();
      const month = targetMonthDate.getMonth();
      const daysInMonth = new Date(year, month + 1, 0).getDate();

      const days = [];
      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const d = new Date(year, month, dayNum);
        const key = toDateKey(d);
        days.push({
          date: d,
          key,
          shortLabel: String(dayNum),
          fullLabel: `${SHORT_DAYS[d.getDay()]}, ${dayNum} ${SHORT_MONTHS[month]}`,
          log: logsMap[key] || null
        });
      }

      return {
        timeframe: 'monthly',
        totalDays: daysInMonth,
        denomLabel: String(daysInMonth),
        rangeText: `${SHORT_MONTHS[month]} ${year}`,
        days,
        buckets: days.map((d) => ({
          label: d.shortLabel,
          fullLabel: d.fullLabel,
          days: [d]
        }))
      };
    }

    // Yearly: 12 monthly buckets for targetYear
    const targetYear = today.getFullYear() + periodOffset;
    const days = [];
    const buckets = [];
    for (let m = 0; m < 12; m++) {
      const dim = new Date(targetYear, m + 1, 0).getDate();
      const monthDays = [];
      for (let dayNum = 1; dayNum <= dim; dayNum++) {
        const d = new Date(targetYear, m, dayNum);
        const key = toDateKey(d);
        const entry = {
          date: d,
          key,
          shortLabel: SHORT_MONTHS[m],
          fullLabel: `${dayNum} ${SHORT_MONTHS[m]} ${targetYear}`,
          log: logsMap[key] || null
        };
        days.push(entry);
        monthDays.push(entry);
      }
      buckets.push({
        label: SHORT_MONTHS[m].slice(0, 1),
        fullLabel: `${SHORT_MONTHS[m]} ${targetYear}`,
        days: monthDays
      });
    }

    return {
      timeframe: 'yearly',
      totalDays: days.length,
      denomLabel: String(days.length),
      rangeText: `Year ${targetYear}`,
      days,
      buckets
    };
  }

  function avgNonNull(values) {
    const valid = values.filter((v) => typeof v === 'number' && !isNaN(v));
    if (valid.length === 0) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  }

  // Offline rule-based AI text synthesizer for notes (Toss & Turn, Harsh Environment, Others)
  function summarizeNotes(notesWithDates, contextType) {
    const valid = notesWithDates.filter((n) => n.text && n.text.trim().length > 0);
    if (valid.length === 0) {
      if (contextType === 'toss') return 'No night itch or toss-and-turn notes recorded in this period.';
      if (contextType === 'harsh') return 'No harsh environment exposure notes recorded in this period.';
      return 'No tracking notes recorded yet for this section.';
    }

    const keywordGroups = [
      { key: '3 AM / early morning waking', rx: /\b(2\s*am|3\s*am|4\s*am|midnight|middle of night|woke)\b/i },
      { key: 'inner elbows / arms', rx: /\b(elbow|arm|wrist|forearm)\b/i },
      { key: 'neck / face', rx: /\b(neck|face|cheek|eyelid|lip)\b/i },
      { key: 'hands / legs', rx: /\b(hand|finger|leg|knee|ankle)\b/i },
      { key: 'AC / dry indoor air', rx: /\b(ac|air con|office|dry|heater|airflow)\b/i },
      { key: 'heat / sweat / dust', rx: /\b(heat|hot|sweat|dust|pollen|humid|clean|detergent|soap)\b/i }
    ];

    const detectedThemes = [];
    keywordGroups.forEach((g) => {
      const count = valid.filter((n) => g.rx.test(n.text)).length;
      if (count > 0) detectedThemes.push(`${g.key} (${count}×)`);
    });

    const latest = valid[valid.length - 1];
    const themeStr = detectedThemes.length > 0
      ? ` Key recurring patterns: ${detectedThemes.slice(0, 3).join(', ')}.`
      : '';

    return `Logged on ${valid.length} day${valid.length === 1 ? '' : 's'}.${themeStr} Latest note (${latest.dateLabel}): "${latest.text.trim()}".`;
  }

  // Compute AI Trigger-to-Flare Correlation Insights
  function buildCorrelationInsights(period) {
    const loggedDays = period.days.filter((d) => d.log);
    if (loggedDays.length === 0) {
      return [
        'Start logging your daily skin mood, sleep, diet, and symptoms to unlock automated trigger-to-flare correlations.'
      ];
    }

    const insights = [];

    // Compute average symptom severity per day
    const dayMetrics = loggedDays.map((d) => {
      const s1 = getSliderVal(d.log, 'symptom_symptomBadge1', 'symptom_symptomBadge1') || 0;
      const s2 = getSliderVal(d.log, 'symptom_symptomBadge2', 'symptom_symptomBadge2') || 0;
      const s3 = getSliderVal(d.log, 'symptom_symptomBadge3', 'symptom_symptomBadge3') || 0;
      const s4 = getSliderVal(d.log, 'symptom_symptomBadge4', 'symptom_symptomBadge4') || 0;
      const avgSym = (s1 + s2 + s3 + s4) / 4;
      const sleepHrs = computeSleepDurationHours(
        d.log.textValues && d.log.textValues.bedTimeInput,
        d.log.textValues && d.log.textValues.wakeTimeInput
      );
      const humidity = getSliderVal(d.log, 'humidity_');
      const loads = getActiveChipLabels(d.log, 'loadChipsWrap');
      const water = d.log.waterIntake;
      return { day: d, avgSym, itch: s2, dry: s3, sleepHrs, humidity, loads, water };
    });

    // 1. Sleep vs Symptoms
    const shortSleep = dayMetrics.filter((m) => m.sleepHrs !== null && m.sleepHrs < 7);
    const goodSleep = dayMetrics.filter((m) => m.sleepHrs !== null && m.sleepHrs >= 7);
    if (shortSleep.length > 0 && goodSleep.length > 0) {
      const avgShort = avgNonNull(shortSleep.map((m) => m.avgSym));
      const avgGood = avgNonNull(goodSleep.map((m) => m.avgSym));
      if (avgShort !== null && avgGood !== null) {
        const diff = Math.round(avgShort - avgGood);
        if (diff >= 5) {
          insights.push(`Flare severity averaged ${diff}% higher on days with under 7 hours of sleep.`);
        } else {
          insights.push(`Sleep duration averaged ${avgNonNull(dayMetrics.map((m) => m.sleepHrs)).toFixed(1)}h across logged days.`);
        }
      }
    }

    // 2. Physical/Mental Load vs Symptoms
    const stressed = dayMetrics.filter((m) => m.loads.length > 0);
    const calmLoad = dayMetrics.filter((m) => m.loads.length === 0);
    if (stressed.length > 0) {
      const topLoadCounts = {};
      stressed.forEach((m) => m.loads.forEach((l) => { topLoadCounts[l] = (topLoadCounts[l] || 0) + 1; }));
      const topLoad = Object.entries(topLoadCounts).sort((a, b) => b[1] - a[1])[0];
      const avgStressed = Math.round(avgNonNull(stressed.map((m) => m.avgSym)) || 0);
      const avgCalm = calmLoad.length > 0 ? Math.round(avgNonNull(calmLoad.map((m) => m.avgSym)) || 0) : null;
      if (avgCalm !== null && avgStressed > avgCalm) {
        insights.push(`On days with "${topLoad[0]}" (${topLoad[1]}×), average symptom severity was ${avgStressed}% vs. ${avgCalm}% on lower-stress days.`);
      } else {
        insights.push(`Most frequent physical/mental load: "${topLoad[0]}" logged on ${topLoad[1]} day${topLoad[1] === 1 ? '' : 's'}.`);
      }
    }

    // 3. Water Intake & Humidity
    const goodWaterDays = dayMetrics.filter((m) => m.water === 'normal' || m.water === 'high').length;
    const optimalHumDays = dayMetrics.filter((m) => m.humidity !== null && m.humidity >= 40 && m.humidity <= 60).length;
    insights.push(
      `Logged ${loggedDays.length}/${period.totalDays} days • Hydration target (≥ 2L) met on ${goodWaterDays} day${goodWaterDays === 1 ? '' : 's'}` +
      (optimalHumDays > 0 ? ` • Optimal humidity (40–60%) on ${optimalHumDays} day${optimalHumDays === 1 ? '' : 's'}.` : '.')
    );

    return insights.slice(0, 3);
  }

  // Reusable SVG Line Chart Builder with Interactive Tap-to-Inspect Scrubber + Optional Overlay + Optimal Band
  function renderLineChartCard(options) {
    const {
      title,
      statText,
      buckets,
      values, // array of number | null matching buckets
      minY,
      maxY,
      yTicks, // array of { value, label }
      strokeColor = '#386652',
      formatValue = (v) => String(Math.round(v)),
      optimalBand = null, // { min, max }
      refLine = null, // { value, label }
      overlayValues = null, // array of number | null normalized 0..100 or same scale
      overlayMin = 0,
      overlayMax = 100,
      overlayLabel = '',
      overlayFormat = (v) => String(Math.round(v))
    } = options;

    const W = 320;
    const H = 132;
    const padL = 44;
    const padR = 12;
    const padT = 12;
    const padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const n = buckets.length;

    const xFor = (i) => (n <= 1 ? padL + plotW / 2 : padL + (i / (n - 1)) * plotW);
    const yFor = (v) => {
      const clamped = Math.max(minY, Math.min(maxY, v));
      const ratio = maxY > minY ? (clamped - minY) / (maxY - minY) : 0;
      return padT + (1 - ratio) * plotH;
    };

    const gridLinesSvg = (yTicks || []).map((t) => {
      const y = yFor(t.value);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#dce8e2" stroke-width="1" />
        <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#688276" font-family="Inter, sans-serif">${escapeHtml(t.label)}</text>
      `;
    }).join('');

    let bandSvg = '';
    if (optimalBand) {
      const yTop = yFor(optimalBand.max);
      const yBot = yFor(optimalBand.min);
      bandSvg = `<rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${Math.max(1, yBot - yTop).toFixed(1)}" fill="rgba(72, 187, 120, 0.14)" />`;
    }

    let refLineSvg = '';
    if (refLine && typeof refLine.value === 'number') {
      const ry = yFor(refLine.value);
      refLineSvg = `<line x1="${padL}" y1="${ry.toFixed(1)}" x2="${W - padR}" y2="${ry.toFixed(1)}" stroke="#6fa994" stroke-width="1.2" stroke-dasharray="4 3" />`;
    }

    // Main polyline segments (break across null gaps)
    const segments = [];
    let currentSeg = [];
    values.forEach((v, i) => {
      if (v !== null && !isNaN(v)) {
        currentSeg.push(`${xFor(i).toFixed(1)},${yFor(v).toFixed(1)}`);
      } else if (currentSeg.length > 0) {
        segments.push(currentSeg);
        currentSeg = [];
      }
    });
    if (currentSeg.length > 0) segments.push(currentSeg);

    const linesSvg = segments
      .filter((seg) => seg.length >= 2)
      .map((seg) => `<polyline fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${seg.join(' ')}" />`)
      .join('');

    // Optional overlay dashed line (mapped onto plotH)
    let overlaySvg = '';
    if (Array.isArray(overlayValues) && overlayLabel) {
      const oSegs = [];
      let cur = [];
      overlayValues.forEach((ov, i) => {
        if (ov !== null && !isNaN(ov)) {
          const r = overlayMax > overlayMin ? Math.max(0, Math.min(1, (ov - overlayMin) / (overlayMax - overlayMin))) : 0;
          const oy = padT + (1 - r) * plotH;
          cur.push(`${xFor(i).toFixed(1)},${oy.toFixed(1)}`);
        } else if (cur.length > 0) {
          oSegs.push(cur);
          cur = [];
        }
      });
      if (cur.length > 0) oSegs.push(cur);
      overlaySvg = oSegs
        .filter((seg) => seg.length >= 2)
        .map((seg) => `<polyline fill="none" stroke="#6366f1" stroke-width="1.6" stroke-dasharray="4 3" stroke-linecap="round" points="${seg.join(' ')}" />`)
        .join('');
    }

    // Data dots + invisible larger hit targets
    const dotsSvg = values.map((v, i) => {
      if (v === null || isNaN(v)) return '';
      const cx = xFor(i);
      const cy = yFor(v);
      const ovVal = Array.isArray(overlayValues) ? overlayValues[i] : null;
      const ovText = ovVal !== null && !isNaN(ovVal) && overlayLabel ? ` • ${overlayLabel}: ${overlayFormat(ovVal)}` : '';
      const inspectText = `${buckets[i].fullLabel}: ${formatValue(v)}${ovText}`;
      return `
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${n > 15 ? 2.6 : 4}" fill="#ffffff" stroke="${strokeColor}" stroke-width="2" />
        <circle class="chart-point-hit" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="12" fill="transparent" data-inspect="${escapeHtml(inspectText)}" />
      `;
    }).join('');

    // X-axis labels (show every label for weekly/yearly, every 5th for monthly)
    const step = n > 15 ? 5 : 1;
    const xLabelsSvg = buckets.map((b, i) => {
      if (i % step !== 0 && i !== n - 1) return '';
      return `<text x="${xFor(i).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#688276" font-family="Inter, sans-serif">${escapeHtml(b.label)}</text>`;
    }).join('');

    const hasAnyValue = values.some((v) => v !== null && !isNaN(v));
    const avgVal = avgNonNull(values);
    const defaultScrubber = hasAnyValue
      ? `Avg: ${formatValue(avgVal)} — tap any dot to inspect`
      : 'No data logged in this period yet';

    const card = document.createElement('div');
    card.className = 'analysis-subblock';
    card.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">${title}</span>
        ${statText ? `<span class="analysis-metric-stat">${escapeHtml(statText)}</span>` : ''}
      </div>
      <div class="analysis-chart-card">
        <svg class="analysis-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(title)} chart">
          ${bandSvg}
          ${gridLinesSvg}
          ${refLineSvg}
          ${overlaySvg}
          ${linesSvg}
          ${dotsSvg}
          ${xLabelsSvg}
        </svg>
        ${overlayLabel ? `
          <div class="chart-legend-row">
            <span class="chart-legend-item"><span class="chart-legend-swatch" style="background:${strokeColor};"></span>Severity</span>
            <span class="chart-legend-item"><span class="chart-legend-swatch" style="background:#6366f1;"></span>${escapeHtml(overlayLabel)} (overlay)</span>
          </div>
        ` : ''}
        <div class="chart-scrubber-bar">
          <span class="scrubber-text">${escapeHtml(defaultScrubber)}</span>
        </div>
      </div>
    `;

    const scrubberEl = card.querySelector('.scrubber-text');
    card.querySelectorAll('.chart-point-hit').forEach((pt) => {
      pt.addEventListener('click', () => {
        if (scrubberEl) scrubberEl.textContent = pt.getAttribute('data-inspect') || defaultScrubber;
      });
    });

    return card;
  }

  // Stacked Bar Chart for Bath Timing & Bowel Movement (Morning / Afternoon / Evening stacked per day)
  function renderBathBowelStackedChart(period) {
    const W = 320;
    const H = 148;
    const padL = 32;
    const padR = 10;
    const padT = 14;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const buckets = period.buckets;
    const n = buckets.length;
    const maxStack = 3; // Morning + Afternoon + Evening
    const yFor = (val) => padT + (1 - Math.min(maxStack, val) / maxStack) * plotH;

    const gridSvg = [0, 1, 2, 3].map((v) => {
      const y = yFor(v);
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#dce8e2" stroke-width="1" />
        <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#688276" font-family="Inter, sans-serif">${v}</text>
      `;
    }).join('');

    const slotW = plotW / n;
    const barW = Math.max(3, Math.min(11, slotW * 0.32));
    const barGap = Math.max(1.5, Math.min(3, slotW * 0.08));

    const bathColors = { morning: '#93c5fd', afternoon: '#3b82f6', evening: '#1d4ed8' };
    const bowelColors = { morning: '#a7f3d0', afternoon: '#34d399', evening: '#059669' };

    let barsSvg = '';
    const step = n > 15 ? 5 : 1;
    let xLabelsSvg = '';

    buckets.forEach((b, i) => {
      const centerX = padL + i * slotW + slotW / 2;
      const bathX = centerX - barW - barGap / 2;
      const bowelX = centerX + barGap / 2;

      // For Weekly/Monthly (1 day per bucket), stack each checked slot (height 1 each).
      // For Yearly (multiple days per bucket), show average count per logged day (0..3).
      let bathSlots = [];
      let bowelSlots = [];
      let inspectText = '';

      if (b.days.length === 1) {
        const cb = (b.days[0].log && b.days[0].log.checkboxes) || {};
        if (cb.checkBathMorning) bathSlots.push({ key: 'morning', label: 'Morning' });
        if (cb.checkBathAfternoon) bathSlots.push({ key: 'afternoon', label: 'Afternoon' });
        if (cb.checkBathEvening) bathSlots.push({ key: 'evening', label: 'Evening' });

        if (cb.checkBowelMorning) bowelSlots.push({ key: 'morning', label: 'Morning' });
        if (cb.checkBowelAfternoon) bowelSlots.push({ key: 'afternoon', label: 'Afternoon' });
        if (cb.checkBowelEvening) bowelSlots.push({ key: 'evening', label: 'Evening' });

        const bathSummary = bathSlots.length ? bathSlots.map((s) => s.label).join(' + ') : 'None';
        const bowelSummary = bowelSlots.length ? bowelSlots.map((s) => s.label).join(' + ') : 'None';
        inspectText = `${b.fullLabel} — Bath: ${bathSummary} | Bowel: ${bowelSummary}`;

        bathSlots.forEach((slot, idx) => {
          const yTop = yFor(idx + 1);
          const yBot = yFor(idx);
          barsSvg += `<rect class="chart-point-hit" x="${bathX.toFixed(1)}" y="${(yTop + 1).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, yBot - yTop - 1.5).toFixed(1)}" rx="2.5" fill="${bathColors[slot.key]}" data-inspect="${escapeHtml(inspectText)}" />`;
        });

        bowelSlots.forEach((slot, idx) => {
          const yTop = yFor(idx + 1);
          const yBot = yFor(idx);
          barsSvg += `<rect class="chart-point-hit" x="${bowelX.toFixed(1)}" y="${(yTop + 1).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, yBot - yTop - 1.5).toFixed(1)}" rx="2.5" fill="${bowelColors[slot.key]}" data-inspect="${escapeHtml(inspectText)}" />`;
        });
      } else {
        const logged = b.days.filter((d) => d.log);
        const avgBath = logged.length
          ? logged.reduce((acc, d) => {
              const cb = d.log.checkboxes || {};
              return acc + (cb.checkBathMorning ? 1 : 0) + (cb.checkBathAfternoon ? 1 : 0) + (cb.checkBathEvening ? 1 : 0);
            }, 0) / logged.length
          : 0;
        const avgBowel = logged.length
          ? logged.reduce((acc, d) => {
              const cb = d.log.checkboxes || {};
              return acc + (cb.checkBowelMorning ? 1 : 0) + (cb.checkBowelAfternoon ? 1 : 0) + (cb.checkBowelEvening ? 1 : 0);
            }, 0) / logged.length
          : 0;

        inspectText = `${b.fullLabel} — Avg Bath: ${avgBath.toFixed(1)}/day | Avg Bowel: ${avgBowel.toFixed(1)}/day`;
        if (avgBath > 0) {
          const yTop = yFor(avgBath);
          const yBot = yFor(0);
          barsSvg += `<rect class="chart-point-hit" x="${bathX.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, yBot - yTop).toFixed(1)}" rx="2.5" fill="#3b82f6" data-inspect="${escapeHtml(inspectText)}" />`;
        }
        if (avgBowel > 0) {
          const yTop = yFor(avgBowel);
          const yBot = yFor(0);
          barsSvg += `<rect class="chart-point-hit" x="${bowelX.toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, yBot - yTop).toFixed(1)}" rx="2.5" fill="#059669" data-inspect="${escapeHtml(inspectText)}" />`;
        }
      }

      if (i % step === 0 || i === n - 1) {
        xLabelsSvg += `<text x="${centerX.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="8.5" font-weight="600" fill="#688276" font-family="Inter, sans-serif">${escapeHtml(b.label)}</text>`;
      }
    });

    const card = document.createElement('div');
    card.className = 'analysis-subblock';
    card.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">Bath Timing &amp; Bowel Movement</span>
        <span class="analysis-metric-stat">Stacked Bar</span>
      </div>
      <div class="analysis-chart-card">
        <svg class="analysis-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bath Timing and Bowel Movement stacked bar chart">
          ${gridSvg}
          ${barsSvg}
          ${xLabelsSvg}
        </svg>
        <div class="chart-legend-row">
          <span class="chart-legend-item"><span class="chart-legend-swatch" style="background:#3b82f6;"></span>Bath (AM/PM/Eve)</span>
          <span class="chart-legend-item"><span class="chart-legend-swatch" style="background:#059669;"></span>Bowel (AM/PM/Eve)</span>
        </div>
        <div class="chart-scrubber-bar">
          <span class="scrubber-text">Tap any bar to see Morning / Afternoon / Evening breakdown</span>
        </div>
      </div>
    `;
    const scrubberEl = card.querySelector('.scrubber-text');
    card.querySelectorAll('.chart-point-hit').forEach((bar) => {
      bar.addEventListener('click', () => {
        if (scrubberEl) scrubberEl.textContent = bar.getAttribute('data-inspect') || '';
      });
    });
    return card;
  }

  // Helper to render x/7 (or x/30, x/365) chip frequency list
  function renderFrequencyBlock(title, countsMap, denomLabel, emptyMessage, detailMap) {
    const entries = Object.entries(countsMap).sort((a, b) => b[1] - a[1]);
    const block = document.createElement('div');
    block.className = 'analysis-subblock';
    block.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">${escapeHtml(title)}</span>
        ${entries.length > 0 ? `<span class="analysis-metric-stat">${entries.length} tracked</span>` : ''}
      </div>
    `;

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'analysis-empty-note';
      empty.textContent = emptyMessage || 'Nothing selected in this period.';
      block.appendChild(empty);
      return block;
    }

    if (detailMap) {
      const list = document.createElement('div');
      list.className = 'freq-list';
      entries.forEach(([name, count]) => {
        const sub = detailMap[name] || '';
        const row = document.createElement('div');
        row.className = 'freq-row';
        row.innerHTML = `
          <div class="freq-row-left">
            <span class="freq-name">${escapeHtml(name)}</span>
            ${sub ? `<span class="freq-sub">${escapeHtml(sub)}</span>` : ''}
          </div>
          <span class="freq-badge">${count}/${denomLabel}</span>
        `;
        list.appendChild(row);
      });
      block.appendChild(list);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'freq-pills-wrap';
      entries.forEach(([name, count]) => {
        const pill = document.createElement('span');
        pill.className = 'freq-pill';
        pill.innerHTML = `<span>${escapeHtml(name)}</span><span class="freq-pill-count">${count}/${denomLabel}</span>`;
        wrap.appendChild(pill);
      });
      block.appendChild(wrap);
    }

    return block;
  }

  // Helper to create an expandable Section Card matching Daily view design
  function createSectionCard(emoji, title, subtitle, isHighlight) {
    const section = document.createElement('section');
    section.className = 'section-card' + (isHighlight ? ' symptoms-card' : '');
    section.innerHTML = `
      <button type="button" class="accordion-header">
        <div class="header-left">
          <div class="header-icon-box${isHighlight ? ' dark-green' : ''}">
            <span>${emoji}</span>
          </div>
          <div class="header-titles">
            <h2 class="header-title">${escapeHtml(title)}</h2>
            <p class="header-subtitle">${escapeHtml(subtitle)}</p>
          </div>
        </div>
        <div class="accordion-chevron">${CHEVRON_SVG}</div>
      </button>
      <div class="accordion-body gap-14"></div>
    `;
    const headerBtn = section.querySelector('.accordion-header');
    headerBtn.addEventListener('click', () => {
      section.classList.toggle('accordion-card-collapsed');
    });
    return { section, body: section.querySelector('.accordion-body') };
  }

  // Single-row 7-day check strip (or monthly heatmap / yearly count) + AI Summary
  function renderCheckStripWithAiSummary(title, period, checkboxId, noteInputId, contextType) {
    const block = document.createElement('div');
    block.className = 'analysis-subblock';
    const checkedDays = period.days.filter((d) => d.log && d.log.checkboxes && d.log.checkboxes[checkboxId]);
    const notes = period.days
      .filter((d) => d.log && d.log.textValues && d.log.textValues[noteInputId])
      .map((d) => ({ dateLabel: d.fullLabel, text: d.log.textValues[noteInputId] }));

    block.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">${escapeHtml(title)}</span>
        <span class="analysis-metric-stat">${checkedDays.length}/${period.denomLabel} days</span>
      </div>
    `;

    if (period.timeframe === 'weekly') {
      const strip = document.createElement('div');
      strip.className = 'habit-single-strip';
      period.days.forEach((d) => {
        const isChecked = Boolean(d.log && d.log.checkboxes && d.log.checkboxes[checkboxId]);
        const noteText = (d.log && d.log.textValues && d.log.textValues[noteInputId]) || '';
        const cell = document.createElement('div');
        cell.className = 'habit-single-cell';
        cell.innerHTML = `
          <span class="mood-day-label">${escapeHtml(d.shortLabel)}</span>
          <button type="button" class="habit-dot-btn" title="${escapeHtml(noteText || d.fullLabel)}">
            ${isChecked ? '<span class="habit-dot-checked">✓</span>' : '<span class="habit-dot-empty"></span>'}
          </button>
        `;
        cell.querySelector('.habit-dot-btn').addEventListener('click', () => {
          toast(noteText ? `${d.fullLabel}: ${noteText}` : `${d.fullLabel}: ${isChecked ? 'Checked' : 'Not checked'}`);
        });
        strip.appendChild(cell);
      });
      block.appendChild(strip);
    } else if (period.timeframe === 'monthly') {
      const grid = document.createElement('div');
      grid.className = 'month-heatmap-grid';
      period.days.forEach((d) => {
        const isChecked = Boolean(d.log && d.log.checkboxes && d.log.checkboxes[checkboxId]);
        const cell = document.createElement('div');
        cell.className = 'month-heatmap-cell' + (isChecked ? ' checked' : '');
        cell.textContent = d.shortLabel;
        cell.title = `${d.fullLabel}: ${isChecked ? 'Yes' : 'No'}`;
        grid.appendChild(cell);
      });
      block.appendChild(grid);
    }

    const aiBox = document.createElement('div');
    aiBox.className = 'ai-summary-box';
    aiBox.innerHTML = `
      <span class="ai-summary-label">✨ AI Summary</span>
      <span class="ai-summary-text">${escapeHtml(summarizeNotes(notes, contextType))}</span>
    `;
    block.appendChild(aiBox);
    return block;
  }

  // Exposed to Sunlight: 7-day check strip (or monthly heatmap) + Duration / UV / Protection breakdown pills
  function renderSunlightAnalysisBlock(period) {
    const block = document.createElement('div');
    block.className = 'analysis-subblock';
    const checkedDays = period.days.filter((d) => d.log && d.log.checkboxes && d.log.checkboxes.checkSunlight);

    block.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">Exposed to Sunlight</span>
        <span class="analysis-metric-stat">${checkedDays.length}/${period.denomLabel} days</span>
      </div>
    `;

    const durationCounts = {};
    const uvCounts = {};
    const protectionCounts = {};

    function getSunlightDetailText(log) {
      if (!log || !log.textValues) return '';
      const parts = [
        log.textValues.sunlightDurationSelect,
        log.textValues.sunlightUvSelect,
        log.textValues.sunlightProtectionSelect
      ].filter(Boolean);
      return parts.join(' • ');
    }

    checkedDays.forEach((d) => {
      const tv = (d.log && d.log.textValues) || {};
      if (tv.sunlightDurationSelect) {
        durationCounts[tv.sunlightDurationSelect] = (durationCounts[tv.sunlightDurationSelect] || 0) + 1;
      }
      if (tv.sunlightUvSelect) {
        uvCounts[tv.sunlightUvSelect] = (uvCounts[tv.sunlightUvSelect] || 0) + 1;
      }
      if (tv.sunlightProtectionSelect) {
        protectionCounts[tv.sunlightProtectionSelect] = (protectionCounts[tv.sunlightProtectionSelect] || 0) + 1;
      }
    });

    if (period.timeframe === 'weekly') {
      const strip = document.createElement('div');
      strip.className = 'habit-single-strip';
      period.days.forEach((d) => {
        const isChecked = Boolean(d.log && d.log.checkboxes && d.log.checkboxes.checkSunlight);
        const detailText = isChecked ? getSunlightDetailText(d.log) : '';
        const cell = document.createElement('div');
        cell.className = 'habit-single-cell';
        cell.innerHTML = `
          <span class="mood-day-label">${escapeHtml(d.shortLabel)}</span>
          <button type="button" class="habit-dot-btn" title="${escapeHtml(detailText || d.fullLabel)}">
            ${isChecked ? '<span class="habit-dot-checked">✓</span>' : '<span class="habit-dot-empty"></span>'}
          </button>
        `;
        cell.querySelector('.habit-dot-btn').addEventListener('click', () => {
          toast(detailText ? `${d.fullLabel}: ${detailText}` : `${d.fullLabel}: ${isChecked ? 'Exposed to sunlight' : 'Not checked'}`);
        });
        strip.appendChild(cell);
      });
      block.appendChild(strip);
    } else if (period.timeframe === 'monthly') {
      const grid = document.createElement('div');
      grid.className = 'month-heatmap-grid';
      period.days.forEach((d) => {
        const isChecked = Boolean(d.log && d.log.checkboxes && d.log.checkboxes.checkSunlight);
        const detailText = isChecked ? getSunlightDetailText(d.log) : '';
        const cell = document.createElement('div');
        cell.className = 'month-heatmap-cell' + (isChecked ? ' checked' : '');
        cell.textContent = d.shortLabel;
        cell.title = detailText ? `${d.fullLabel}: ${detailText}` : `${d.fullLabel}: ${isChecked ? 'Yes' : 'No'}`;
        grid.appendChild(cell);
      });
      block.appendChild(grid);
    }

    const categories = [
      { label: 'Duration', counts: durationCounts },
      { label: 'Protection', counts: protectionCounts }
    ];

    const hasAnyBreakdown = categories.some((c) => Object.keys(c.counts).length > 0);
    if (hasAnyBreakdown) {
      const breakdownWrap = document.createElement('div');
      breakdownWrap.className = 'sunlight-breakdown-grid';
      categories.forEach((cat) => {
        const entries = Object.entries(cat.counts).sort((a, b) => b[1] - a[1]);
        if (entries.length === 0) return;
        const row = document.createElement('div');
        row.className = 'sunlight-breakdown-row';
        const pillsHtml = entries
          .map(
            ([name, cnt]) =>
              `<span class="sunlight-pill">${escapeHtml(name)} <strong>×${cnt}</strong></span>`
          )
          .join('');
        row.innerHTML = `
          <span class="sunlight-breakdown-label">${escapeHtml(cat.label)}</span>
          <div class="sunlight-breakdown-pills">${pillsHtml}</div>
        `;
        breakdownWrap.appendChild(row);
      });
      block.appendChild(breakdownWrap);
    } else {
      const empty = document.createElement('div');
      empty.className = 'analysis-empty-inline';
      empty.textContent =
        checkedDays.length > 0
          ? 'Sunlight checked — select Duration or Protection to see breakdown.'
          : 'No sunlight exposure logged in this period.';
      block.appendChild(empty);
    }

    return block;
  }

  // Main Render Function for the Entire Analysis Screen
  function renderAnalysisScreen() {
    const period = buildPeriodData();
    if (analysisRangeLabel) {
      analysisRangeLabel.textContent = period.rangeText;
    }

    analysisContentRoot.innerHTML = '';

    // ---------------------------------------------------------
    // 0. AI TRIGGER-TO-FLARE CORRELATION BANNER (Research Addition)
    // ---------------------------------------------------------
    const correlationCard = document.createElement('div');
    correlationCard.className = 'ai-correlation-card';
    const insights = buildCorrelationInsights(period);
    correlationCard.innerHTML = `
      <div class="ai-correlation-header">
        <span class="ai-correlation-title">✨ Skin &amp; Trigger Insights</span>
        <span class="ai-badge">${escapeHtml(period.timeframe.toUpperCase())}</span>
      </div>
      <div class="ai-insights-list">
        ${insights.map((txt) => `<div class="ai-insight-item">${escapeHtml(txt)}</div>`).join('')}
      </div>
    `;
    analysisContentRoot.appendChild(correlationCard);

    // ---------------------------------------------------------
    // 1. HOW YOUR SKIN IS FEELING (7 Emojis / Distribution)
    // ---------------------------------------------------------
    const moodCounts = {};
    let calmCount = 0;
    let loggedMoodCount = 0;
    period.days.forEach((d) => {
      const m = d.log && d.log.mood;
      if (m && MOOD_EMOJI[m]) {
        moodCounts[m] = (moodCounts[m] || 0) + 1;
        loggedMoodCount++;
        if (MOOD_SCORE[m] >= 4) calmCount++;
      }
    });

    const moodCard = createSectionCard(
      '😌',
      'How Your Skin Is Feeling',
      loggedMoodCount > 0 ? `${calmCount}/${loggedMoodCount} calm/good days` : 'Mood & skin comfort check-ins',
      false
    );

    if (period.timeframe === 'weekly') {
      const strip = document.createElement('div');
      strip.className = 'mood-week-strip';
      period.days.forEach((d) => {
        const m = d.log && d.log.mood;
        const emoji = m && MOOD_EMOJI[m] ? MOOD_EMOJI[m] : null;
        const cell = document.createElement('div');
        cell.className = 'mood-day-cell' + (emoji ? ' logged' : '');
        cell.innerHTML = `
          <span class="mood-day-label">${escapeHtml(d.shortLabel)}</span>
          ${emoji ? `<span class="mood-day-emoji">${emoji}</span>` : '<span class="mood-empty-circle"></span>'}
        `;
        strip.appendChild(cell);
      });
      moodCard.body.appendChild(strip);
    } else {
      const distRow = document.createElement('div');
      distRow.className = 'mood-dist-row';
      const keys = Object.keys(MOOD_EMOJI);
      keys.forEach((k) => {
        const count = moodCounts[k] || 0;
        if (count > 0 || loggedMoodCount === 0) {
          const pill = document.createElement('span');
          pill.className = 'mood-dist-pill';
          pill.textContent = `${MOOD_EMOJI[k]} ${count}d`;
          distRow.appendChild(pill);
        }
      });
      moodCard.body.appendChild(distRow);
    }
    analysisContentRoot.appendChild(moodCard.section);

    // ---------------------------------------------------------
    // 2. FOOD & DRINK ANALYSIS
    // ---------------------------------------------------------
    const foodCard = createSectionCard('🥗', 'Food and Drink', 'Eating habits, meals, water & nutrition', false);

    // 2a. Food Texture After Chewing (Dropdown: Liquid paste → Mostly chunks) Line Chart
    const eatingVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => {
        const selVal = d.log && d.log.textValues && d.log.textValues.eatingHabitsSelect;
        if (selVal !== undefined && selVal !== '') {
          const n = parseFloat(selVal);
          if (!isNaN(n) && n > 0) return n;
        }
        const v = getSliderVal(d.log, 'eatingHabits_');
        return v !== null && v > 0 ? v : null;
      }))
    );
    foodCard.body.appendChild(
      renderLineChartCard({
        title: 'Food Texture After Chewing (Liquid → Chunks)',
        buckets: period.buckets,
        values: eatingVals,
        minY: 0,
        maxY: 100,
        yTicks: [
          { value: 10, label: 'Liquid' },
          { value: 55, label: 'Semi' },
          { value: 95, label: 'Chunks' }
        ],
        formatValue: (v) =>
          v <= 22
            ? 'Liquid paste'
            : v <= 45
              ? 'Soft mash'
              : v <= 65
                ? 'Semi-soft'
                : v <= 85
                  ? 'Chunky'
                  : 'Mostly chunks'
      })
    );

    // 2b. Multitask + Breakfast, Lunch, Dinner, Snacks, Drinks Check/Circle Matrix
    const mealRowsDef = [
      { label: 'Multitask', checkId: 'checkMultitaskEating', noteId: null },
      { label: 'Breakfast', checkId: 'checkMealBreakfast', noteId: 'mealNoteBreakfast' },
      { label: 'Lunch', checkId: 'checkMealLunch', noteId: 'mealNoteLunch' },
      { label: 'Dinner', checkId: 'checkMealDinner', noteId: 'mealNoteDinner' },
      { label: 'Snacks', checkId: 'checkMealSnacks', noteId: 'mealNoteSnacks' },
      { label: 'Drinks', checkId: 'checkMealDrinks', noteId: 'mealNoteDrinks' }
    ];
    const mealMatrixBlock = document.createElement('div');
    mealMatrixBlock.className = 'analysis-subblock';
    mealMatrixBlock.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">Meals &amp; Eating Check-ins</span>
        <span class="analysis-metric-stat">${period.timeframe === 'weekly' ? '7 Days' : `/${period.denomLabel} Days`}</span>
      </div>
    `;

    if (period.timeframe === 'weekly') {
      const wrap = document.createElement('div');
      wrap.className = 'habit-matrix-wrap';
      const table = document.createElement('table');
      table.className = 'habit-matrix-table';
      table.innerHTML = `
        <thead>
          <tr>
            <th>Habit</th>
            ${period.days.map((d) => `<th>${escapeHtml(d.shortLabel)}</th>`).join('')}
          </tr>
        </thead>
        <tbody></tbody>
      `;
      const tbody = table.querySelector('tbody');
      mealRowsDef.forEach((rowDef) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${escapeHtml(rowDef.label)}</td>`;
        period.days.forEach((d) => {
          const isChecked = Boolean(d.log && d.log.checkboxes && d.log.checkboxes[rowDef.checkId]);
          const noteText = rowDef.noteId && d.log && d.log.textValues ? d.log.textValues[rowDef.noteId] : '';
          const td = document.createElement('td');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'habit-dot-btn';
          btn.innerHTML = isChecked ? '<span class="habit-dot-checked">✓</span>' : '<span class="habit-dot-empty"></span>';
          btn.addEventListener('click', () => {
            if (noteText) toast(`${d.fullLabel} (${rowDef.label}): ${noteText}`);
            else toast(`${d.fullLabel} (${rowDef.label}): ${isChecked ? 'Logged' : 'Not logged'}`);
          });
          td.appendChild(btn);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      wrap.appendChild(table);
      mealMatrixBlock.appendChild(wrap);
    } else {
      const list = document.createElement('div');
      list.className = 'freq-pills-wrap';
      mealRowsDef.forEach((rowDef) => {
        const count = period.days.filter((d) => d.log && d.log.checkboxes && d.log.checkboxes[rowDef.checkId]).length;
        const pill = document.createElement('span');
        pill.className = 'freq-pill';
        pill.innerHTML = `<span>${escapeHtml(rowDef.label)}</span><span class="freq-pill-count">${count}/${period.denomLabel}</span>`;
        list.appendChild(pill);
      });
      mealMatrixBlock.appendChild(list);
    }
    foodCard.body.appendChild(mealMatrixBlock);

    // 2c. Water Intake Line Chart (<2L, 2L, >2L)
    const waterVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => (d.log && d.log.waterIntake && WATER_TIER[d.log.waterIntake]) || null))
    );
    foodCard.body.appendChild(
      renderLineChartCard({
        title: 'Water Intake',
        buckets: period.buckets,
        values: waterVals,
        minY: 1,
        maxY: 3,
        yTicks: [
          { value: 1, label: '< 2L' },
          { value: 2, label: '2L' },
          { value: 3, label: '> 2L' }
        ],
        refLine: { value: 2, label: '2L' },
        strokeColor: '#0284c7',
        formatValue: (v) => (v < 1.5 ? '< 2 Liters' : v <= 2.5 ? '2 Liters' : '> 2 Liters')
      })
    );

    // 2d. Nutrition Portion Breakdown Average Pie Chart
    const nutriKeys = [
      { key: 'greens', label: 'Greens / Veggies', color: '#48bb78' },
      { key: 'fats', label: 'Healthy Fats / Seeds', color: '#ed8936' },
      { key: 'grains', label: 'Whole Grains', color: '#ecc94b' },
      { key: 'protein', label: 'Clean Protein', color: '#ed64a6' }
    ];
    const nutriAvgs = nutriKeys.map((nk) => {
      const vals = period.days
        .map((d) => {
          const raw = d.log && d.log.nutritionPortions ? d.log.nutritionPortions[nk.key] : '';
          return raw !== '' && raw != null && !isNaN(parseFloat(raw)) ? parseFloat(raw) : null;
        })
        .filter((v) => v !== null);
      return { ...nk, avg: vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, hasData: vals.length > 0 };
    });
    const nutriTotal = nutriAvgs.reduce((acc, item) => acc + item.avg, 0);
    let pieBg = '#e2ede8';
    if (nutriTotal > 0) {
      let cum = 0;
      const stops = nutriAvgs.map((item) => {
        const start = (cum / nutriTotal) * 100;
        cum += item.avg;
        const end = (cum / nutriTotal) * 100;
        return `${item.color} ${start.toFixed(1)}% ${end.toFixed(1)}%`;
      });
      pieBg = `conic-gradient(from 0deg, ${stops.join(', ')})`;
    }
    const nutriBlock = document.createElement('div');
    nutriBlock.className = 'analysis-subblock';
    nutriBlock.innerHTML = `
      <div class="analysis-metric-head">
        <span class="analysis-metric-title">Nutrition Portion Breakdown (${period.timeframe === 'weekly' ? '7-Day Avg' : 'Period Avg'})</span>
      </div>
      <div class="nutrition-card">
        <div class="nutrition-pie" style="background: ${pieBg};"></div>
        <div class="nutrition-legend">
          ${nutriAvgs.map((item) => `
            <div class="row-between" style="padding: 3px 0;">
              <div class="legend-left">
                <span class="legend-dot" style="background-color: ${item.color};"></span>
                <span class="legend-name">${escapeHtml(item.label)}</span>
              </div>
              <span class="slider-value-bold">${nutriTotal > 0 ? `${Math.round((item.avg / nutriTotal) * 100)}%` : '0%'}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    foodCard.body.appendChild(nutriBlock);

    // 2e. Natural / Unprocessed Ingredients Line Chart
    const naturalVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => {
        const v = getSliderVal(d.log, 'naturalIngredients_');
        return v !== null && v > 0 ? v : null;
      }))
    );
    const naturalAvg = avgNonNull(naturalVals);
    foodCard.body.appendChild(
      renderLineChartCard({
        title: 'Natural / Unprocessed Ingredients',
        statText: naturalAvg !== null ? `Avg ${Math.round(naturalAvg)}%` : '',
        buckets: period.buckets,
        values: naturalVals,
        minY: 0,
        maxY: 100,
        yTicks: [
          { value: 0, label: '0%' },
          { value: 50, label: '50%' },
          { value: 100, label: '100%' }
        ],
        refLine: naturalAvg !== null ? { value: naturalAvg, label: 'Avg' } : null,
        formatValue: (v) => `${Math.round(v)}%`
      })
    );

    analysisContentRoot.appendChild(foodCard.section);

    // ---------------------------------------------------------
    // 3. MED & SUPPLEMENTS ANALYSIS (x/7)
    // ---------------------------------------------------------
    const medCounts = {};
    const medTimingDetails = {};
    period.days.forEach((d) => {
      const activeMeds = getActiveChipLabels(d.log, 'supplementsChipsWrap');
      const timings = (d.log && d.log.medTimings) || {};
      activeMeds.forEach((name) => {
        medCounts[name] = (medCounts[name] || 0) + 1;
        if (!medTimingDetails[name]) medTimingDetails[name] = { m: 0, n: 0, ni: 0 };
        const t = timings[name];
        if (t) {
          if (t.morning) medTimingDetails[name].m++;
          if (t.noon) medTimingDetails[name].n++;
          if (t.night) medTimingDetails[name].ni++;
        }
      });
    });
    const medDetailStrings = {};
    Object.entries(medTimingDetails).forEach(([name, t]) => {
      const parts = [];
      if (t.m) parts.push(`AM ${t.m}×`);
      if (t.n) parts.push(`Noon ${t.n}×`);
      if (t.ni) parts.push(`Night ${t.ni}×`);
      medDetailStrings[name] = parts.join(' • ');
    });
    const medCard = createSectionCard('💊', 'Med & Supplements', 'Consistency & dosage frequency', false);
    medCard.body.appendChild(
      renderFrequencyBlock('Taken Medications & Supplements', medCounts, period.denomLabel, 'No medications or supplements selected in this period.', medDetailStrings)
    );
    analysisContentRoot.appendChild(medCard.section);

    // ---------------------------------------------------------
    // 4. PRODUCT ON SKIN ANALYSIS (x/7)
    // ---------------------------------------------------------
    const prodCard = createSectionCard('🧴', 'Product on Skin', 'Topicals, cleansers & compresses frequency', false);
    const prodGroups = [
      { title: 'Moisturizer / Emollient', wrapId: 'moisturizerChipsWrap' },
      { title: 'Body Bath / Cleanser', wrapId: 'cleanserChipsWrap' },
      { title: 'Anti-bacterial and Compresses', wrapId: 'compressChipsWrap' }
    ];
    prodGroups.forEach((pg) => {
      const counts = {};
      period.days.forEach((d) => {
        getActiveChipLabels(d.log, pg.wrapId).forEach((lbl) => {
          counts[lbl] = (counts[lbl] || 0) + 1;
        });
      });
      prodCard.body.appendChild(renderFrequencyBlock(pg.title, counts, period.denomLabel, 'None selected.'));
    });
    analysisContentRoot.appendChild(prodCard.section);

    // ---------------------------------------------------------
    // 5. ROUTINE & SLEEP ANALYSIS
    // ---------------------------------------------------------
    const sleepCard = createSectionCard('🌙', 'Routine & Sleep', 'Bed time, duration, exercise, bath & bowel', false);

    // 5a. Sleep Time (Bed Time) Line Chart
    const bedTimeVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => parseBedTimeHours(d.log && d.log.textValues && d.log.textValues.bedTimeInput)))
    );
    const bedAvg = avgNonNull(bedTimeVals);
    sleepCard.body.appendChild(
      renderLineChartCard({
        title: 'Sleep Time (Bed Time)',
        statText: bedAvg !== null ? `Avg ${formatBedTimeFromHours(bedAvg)}` : '',
        buckets: period.buckets,
        values: bedTimeVals,
        minY: 20, // 8:00 PM
        maxY: 26, // 2:00 AM
        yTicks: [
          { value: 20, label: '8 PM' },
          { value: 22, label: '10 PM' },
          { value: 24, label: '12 AM' },
          { value: 26, label: '2 AM' }
        ],
        strokeColor: '#4f46e5',
        formatValue: (v) => formatBedTimeFromHours(v)
      })
    );

    // 5b. Period of Sleep (Wake Up Time - Sleep Time) Line Chart
    const sleepDurationVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => computeSleepDurationHours(
        d.log && d.log.textValues && d.log.textValues.bedTimeInput,
        d.log && d.log.textValues && d.log.textValues.wakeTimeInput
      )))
    );
    const sleepDurAvg = avgNonNull(sleepDurationVals);
    sleepCard.body.appendChild(
      renderLineChartCard({
        title: 'Period of Sleep (Duration)',
        statText: sleepDurAvg !== null ? `Avg ${sleepDurAvg.toFixed(1)}h` : '',
        buckets: period.buckets,
        values: sleepDurationVals,
        minY: 0,
        maxY: 12,
        yTicks: [
          { value: 0, label: '0h' },
          { value: 4, label: '4h' },
          { value: 8, label: '8h' },
          { value: 12, label: '12h' }
        ],
        refLine: { value: 8, label: '8h' },
        strokeColor: '#386652',
        formatValue: (v) => `${v.toFixed(1)} hrs`
      })
    );

    // 5c. Toss and Turn (7-Day Checks + AI Summary)
    sleepCard.body.appendChild(
      renderCheckStripWithAiSummary('Toss and Turn / Night Itch', period, 'checkNightItch', 'nightItchNoteInput', 'toss')
    );

    // 5d. Exercise Intensity Line Chart (from dropdown or legacy slider)
    const exerciseVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => {
        const selVal = d.log && d.log.textValues && d.log.textValues.exerciseIntensitySelect;
        if (selVal !== undefined && selVal !== '') {
          const n = parseFloat(selVal);
          if (!isNaN(n) && n > 0) return n;
        }
        const v = getSliderVal(d.log, 'exerciseIntensity_');
        return v !== null && v > 0 ? v : null;
      }))
    );
    const formatExerciseLabel = (v) =>
      v < 25 ? 'Light (No sweat)' : v < 55 ? 'Gentle (Light sweat)' : v < 80 ? 'Moderate (Sweating)' : 'Intense (Heavy sweat)';

    sleepCard.body.appendChild(
      renderLineChartCard({
        title: 'Exercise Intensity',
        buckets: period.buckets,
        values: exerciseVals,
        minY: 0,
        maxY: 100,
        yTicks: [
          { value: 15, label: 'Light' },
          { value: 55, label: 'Mod' },
          { value: 95, label: 'Intense' }
        ],
        strokeColor: '#d97706',
        formatValue: formatExerciseLabel
      })
    );

    // 5e. Type of Exercise Frequency (x/7)
    const exerciseCounts = {};
    period.days.forEach((d) => {
      getActiveChipLabels(d.log, 'exerciseChipsWrap').forEach((lbl) => {
        exerciseCounts[lbl] = (exerciseCounts[lbl] || 0) + 1;
      });
    });
    sleepCard.body.appendChild(renderFrequencyBlock('Type of Exercise', exerciseCounts, period.denomLabel, 'No exercise types selected in this period.'));

    // 5f. Bath Timing & Bowel Movement Stacked Bar Chart
    sleepCard.body.appendChild(renderBathBowelStackedChart(period));

    analysisContentRoot.appendChild(sleepCard.section);

    // ---------------------------------------------------------
    // 6. CLOTHES & ENVIRONMENT ANALYSIS
    // ---------------------------------------------------------
    const envCard = createSectionCard('🌤️', 'Clothes & Environment', 'Fabrics, fit, load, temp, humidity, sun & AC', false);

    // 6a. Worn Fabric Frequency (x/7)
    const fabricCounts = {};
    period.days.forEach((d) => {
      getActiveChipLabels(d.log, 'fabricsChipsWrap').forEach((lbl) => {
        fabricCounts[lbl] = (fabricCounts[lbl] || 0) + 1;
      });
    });
    envCard.body.appendChild(renderFrequencyBlock('Worn Fabrics', fabricCounts, period.denomLabel, 'No fabrics selected in this period.'));

    // 6b. Fit and Friction Frequency (x/7)
    const fitCounts = {};
    const FIT_OPTIONS = [
      { id: 'checkFitTight', label: 'Tight' },
      { id: 'checkFitFitted', label: 'Fitted' },
      { id: 'checkFitLoose', label: 'Loose' },
      { id: 'checkFitScratchy', label: 'Scratchy Seam or Tag' }
    ];
    period.days.forEach((d) => {
      const cb = d.log && d.log.checkboxes;
      if (!cb) return;
      FIT_OPTIONS.forEach((opt) => {
        if (cb[opt.id]) {
          fitCounts[opt.label] = (fitCounts[opt.label] || 0) + 1;
        }
      });
    });
    envCard.body.appendChild(renderFrequencyBlock('Fit and Friction', fitCounts, period.denomLabel, 'No fit or friction options selected in this period.'));

    // 6c. Physical and Mental Load Frequency (x/7)
    const loadCounts = {};
    period.days.forEach((d) => {
      getActiveChipLabels(d.log, 'loadChipsWrap').forEach((lbl) => {
        loadCounts[lbl] = (loadCounts[lbl] || 0) + 1;
      });
    });
    envCard.body.appendChild(renderFrequencyBlock('Physical & Mental Load', loadCounts, period.denomLabel, 'No physical or mental loads selected.'));

    // 6d. Room Temp / Weather Temp Line Chart
    const tempVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => {
        if (d.log && d.log.weather && typeof d.log.weather.temperature === 'number') {
          return d.log.weather.temperature;
        }
        const v = getSliderVal(d.log, 'roomTemp_');
        return v !== null && v > 10 ? v : null;
      }))
    );
    const tempAvg = avgNonNull(tempVals);
    envCard.body.appendChild(
      renderLineChartCard({
        title: 'Temperature (°C)',
        statText: tempAvg !== null ? `Avg ${Math.round(tempAvg)}°C` : '',
        buckets: period.buckets,
        values: tempVals,
        minY: 10,
        maxY: 40,
        yTicks: [
          { value: 10, label: '10°C' },
          { value: 25, label: '25°C' },
          { value: 40, label: '40°C' }
        ],
        strokeColor: '#ea580c',
        formatValue: (v) => `${Math.round(v)}°C`
      })
    );

    // 6e. Humidity Line Chart (with 40-60% optimal band)
    const humVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => {
        if (d.log && d.log.weather && typeof d.log.weather.humidity === 'number') {
          return d.log.weather.humidity;
        }
        const v = getSliderVal(d.log, 'humidity_');
        return v !== null && v > 0 ? v : null;
      }))
    );
    const humAvg = avgNonNull(humVals);
    envCard.body.appendChild(
      renderLineChartCard({
        title: 'Humidity (40–60% Optimal Band)',
        statText: humAvg !== null ? `Avg ${Math.round(humAvg)}%` : '',
        buckets: period.buckets,
        values: humVals,
        minY: 0,
        maxY: 100,
        yTicks: [
          { value: 0, label: '0%' },
          { value: 50, label: '50%' },
          { value: 100, label: '100%' }
        ],
        optimalBand: { min: 40, max: 60 },
        strokeColor: '#0284c7',
        formatValue: (v) => `${Math.round(v)}%`
      })
    );

    // 6e-2. UV Level Line Chart (driven directly by the user's editable UV Level selection)
    function mapEditableUvLevelToValue(uvStr) {
      if (!uvStr) return null;
      if (uvStr === 'Low (0–2)' || uvStr === 'Low (Morning/Late Afternoon)') return 1.5;
      if (uvStr === 'Moderate (3–5)' || uvStr === 'Moderate') return 4;
      if (uvStr === 'High (6–7)' || uvStr === 'High (Midday)') return 6.5;
      if (uvStr === 'Very High / Extreme (8+)') return 9;
      return null;
    }

    const uvVals = period.buckets.map((b) =>
      avgNonNull(b.days.map((d) => {
        const uvSel = d.log && d.log.textValues && d.log.textValues.sunlightUvSelect;
        return mapEditableUvLevelToValue(uvSel);
      }))
    );
    const formatUvTooltip = (v) => {
      if (v < 3) return 'Low (UV 0–2)';
      if (v < 5.5) return 'Moderate (UV 3–5)';
      if (v < 8) return 'High (UV 6–7)';
      return 'Very High / Extreme (UV 8+)';
    };
    const uvAvg = avgNonNull(uvVals);
    envCard.body.appendChild(
      renderLineChartCard({
        title: 'UV Level',
        statText: uvAvg !== null ? formatUvTooltip(uvAvg).split(' (')[0] : '',
        buckets: period.buckets,
        values: uvVals,
        minY: 0,
        maxY: 10,
        yTicks: [
          { value: 1.5, label: 'Low' },
          { value: 4, label: 'Mod' },
          { value: 6.5, label: 'High' },
          { value: 9, label: 'Ext' }
        ],
        strokeColor: '#ca8a04',
        formatValue: formatUvTooltip
      })
    );

    // 6e-3. Weather Conditions Frequency (x/7)
    const weatherCondCounts = {};
    period.days.forEach((d) => {
      const cond = d.log && d.log.weather && d.log.weather.condition;
      if (cond) {
        weatherCondCounts[cond] = (weatherCondCounts[cond] || 0) + 1;
      }
    });
    envCard.body.appendChild(
      renderFrequencyBlock('Weather Conditions', weatherCondCounts, period.denomLabel, 'No weather conditions logged in this period.')
    );

    // 6f. Exposed to Sunlight (7-Day Checks + Duration / UV / Protection Breakdown)
    envCard.body.appendChild(renderSunlightAnalysisBlock(period));

    // 6g. Exposed to Harsh Environment (7-Day Checks + Factors Breakdown + AI Summary)
    const harshBlock = renderCheckStripWithAiSummary(
      'Exposed to Harsh Environment / AC',
      period,
      'checkHarshEnv',
      'harshEnvNoteInput',
      'harsh'
    );
    const harshChipCounts = {};
    period.days.forEach((d) => {
      if (d.log && Array.isArray(d.log.harshEnvChips)) {
        d.log.harshEnvChips.forEach((lbl) => {
          if (lbl) harshChipCounts[lbl] = (harshChipCounts[lbl] || 0) + 1;
        });
      }
    });
    const harshEntries = Object.entries(harshChipCounts).sort((a, b) => b[1] - a[1]);
    if (harshEntries.length > 0) {
      const factorsWrap = document.createElement('div');
      factorsWrap.className = 'sunlight-breakdown-grid';
      factorsWrap.innerHTML = `
        <div class="sunlight-breakdown-row">
          <span class="sunlight-breakdown-label">Logged Factors</span>
          <div class="sunlight-breakdown-pills">
            ${harshEntries
              .map(([lbl, cnt]) => `<span class="sunlight-pill">${escapeHtml(lbl)} <strong>×${cnt}</strong></span>`)
              .join('')}
          </div>
        </div>
      `;
      const aiSummaryEl = harshBlock.querySelector('.ai-summary-box');
      if (aiSummaryEl) harshBlock.insertBefore(factorsWrap, aiSummaryEl);
      else harshBlock.appendChild(factorsWrap);
    }
    envCard.body.appendChild(harshBlock);

    analysisContentRoot.appendChild(envCard.section);

    // ---------------------------------------------------------
    // 7. SKIN SYMPTOMS & FLARE-UPS (with Trigger Overlay Toggle)
    // ---------------------------------------------------------
    const symCard = createSectionCard('🔍', 'Skin Symptoms & Flare-ups', 'Body zones frequency & severity trends', true);

    // Overlay selector bar
    const overlayBar = document.createElement('div');
    overlayBar.className = 'overlay-toggle-bar';
    overlayBar.innerHTML = `
      <span class="overlay-toggle-label">Overlay Trigger:</span>
      <button type="button" class="overlay-toggle-pill ${symptomOverlayMode === 'none' ? 'active' : ''}" data-overlay="none">None</button>
      <button type="button" class="overlay-toggle-pill ${symptomOverlayMode === 'sleep' ? 'active' : ''}" data-overlay="sleep">Sleep (h)</button>
      <button type="button" class="overlay-toggle-pill ${symptomOverlayMode === 'humidity' ? 'active' : ''}" data-overlay="humidity">Humidity (%)</button>
      <button type="button" class="overlay-toggle-pill ${symptomOverlayMode === 'uv' ? 'active' : ''}" data-overlay="uv">UV Index</button>
      <button type="button" class="overlay-toggle-pill ${symptomOverlayMode === 'exercise' ? 'active' : ''}" data-overlay="exercise">Exercise</button>
    `;
    overlayBar.querySelectorAll('.overlay-toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        symptomOverlayMode = btn.getAttribute('data-overlay') || 'none';
        renderAnalysisScreen();
      });
    });
    symCard.body.appendChild(overlayBar);

    const overlayMeta = {
      none: { values: null, min: 0, max: 100, label: '', fmt: (v) => String(v) },
      sleep: { values: sleepDurationVals, min: 0, max: 12, label: 'Sleep', fmt: (v) => `${v.toFixed(1)}h` },
      humidity: { values: humVals, min: 0, max: 100, label: 'Humidity', fmt: (v) => `${Math.round(v)}%` },
      uv: { values: uvVals, min: 0, max: 10, label: 'UV Level', fmt: formatUvTooltip },
      exercise: { values: exerciseVals, min: 0, max: 100, label: 'Exercise', fmt: formatExerciseLabel }
    }[symptomOverlayMode];

    const builtInSymptoms = [
      { name: 'Weeping / Oozing', color: '#f59e0b', wrapId: 'weepingZonesWrap', sliderKey: 'symptom_symptomBadge1' },
      { name: 'Itch & Pruritus', color: '#e77e68', wrapId: 'itchZonesWrap', sliderKey: 'symptom_symptomBadge2' },
      { name: 'Drying & Flaking', color: '#059669', wrapId: 'dryingZonesWrap', sliderKey: 'symptom_symptomBadge3' },
      { name: 'Stinging / Pain', color: '#6b7280', wrapId: 'stingingZonesWrap', sliderKey: 'symptom_symptomBadge4' }
    ];

    builtInSymptoms.forEach((sym) => {
      const zoneCounts = {};
      period.days.forEach((d) => {
        getActiveChipLabels(d.log, sym.wrapId).forEach((z) => {
          zoneCounts[z] = (zoneCounts[z] || 0) + 1;
        });
      });

      const sevVals = period.buckets.map((b) =>
        avgNonNull(b.days.map((d) => {
          const v = getSliderVal(d.log, sym.sliderKey, sym.sliderKey);
          return d.log && v !== null ? v : null;
        }))
      );
      const sevAvg = avgNonNull(sevVals);

      const chartBlock = renderLineChartCard({
        title: `<span class="symptom-dot" style="background-color:${sym.color};"></span> ${escapeHtml(sym.name)}`,
        statText: sevAvg !== null ? `Avg ${Math.round(sevAvg)}%` : '',
        buckets: period.buckets,
        values: sevVals,
        minY: 0,
        maxY: 100,
        yTicks: [
          { value: 0, label: '0%' },
          { value: 50, label: '50%' },
          { value: 100, label: '100%' }
        ],
        strokeColor: sym.color,
        formatValue: (v) => `${Math.round(v)}% severity`,
        overlayValues: overlayMeta.values,
        overlayMin: overlayMeta.min,
        overlayMax: overlayMeta.max,
        overlayLabel: overlayMeta.label,
        overlayFormat: overlayMeta.fmt
      });

      // Insert body zone frequency pills right above the chart
      const zoneEntries = Object.entries(zoneCounts).sort((a, b) => b[1] - a[1]);
      if (zoneEntries.length > 0) {
        const pillsWrap = document.createElement('div');
        pillsWrap.className = 'freq-pills-wrap';
        zoneEntries.forEach(([zName, count]) => {
          const pill = document.createElement('span');
          pill.className = 'freq-pill';
          pill.innerHTML = `<span>${escapeHtml(zName)}</span><span class="freq-pill-count">${count}/${period.denomLabel}</span>`;
          pillsWrap.appendChild(pill);
        });
        chartBlock.insertBefore(pillsWrap, chartBlock.querySelector('.analysis-chart-card'));
      }

      symCard.body.appendChild(chartBlock);
    });

    // Dynamic Custom Symptoms (if any exist in this period)
    const customSymNames = new Set();
    period.days.forEach((d) => {
      if (d.log && Array.isArray(d.log.customSymptoms)) {
        d.log.customSymptoms.forEach((cs) => {
          if (cs && cs.name) customSymNames.add(cs.name.trim());
        });
      }
    });

    customSymNames.forEach((symName) => {
      const zoneCounts = {};
      period.days.forEach((d) => {
        if (!d.log || !Array.isArray(d.log.customSymptoms)) return;
        const match = d.log.customSymptoms.find((cs) => cs.name && cs.name.trim() === symName);
        if (match && Array.isArray(match.zones)) {
          match.zones.filter((z) => z.active).forEach((z) => {
            zoneCounts[z.label] = (zoneCounts[z.label] || 0) + 1;
          });
        }
      });

      const sevVals = period.buckets.map((b) =>
        avgNonNull(b.days.map((d) => {
          if (!d.log || !Array.isArray(d.log.customSymptoms)) return null;
          const match = d.log.customSymptoms.find((cs) => cs.name && cs.name.trim() === symName);
          return match && typeof match.value === 'number' ? match.value : null;
        }))
      );

      const chartBlock = renderLineChartCard({
        title: `<span class="symptom-dot" style="background-color:#059669;"></span> ${escapeHtml(symName)}`,
        buckets: period.buckets,
        values: sevVals,
        minY: 0,
        maxY: 100,
        yTicks: [
          { value: 0, label: '0%' },
          { value: 50, label: '50%' },
          { value: 100, label: '100%' }
        ],
        strokeColor: '#059669',
        formatValue: (v) => `${Math.round(v)}% severity`,
        overlayValues: overlayMeta.values,
        overlayMin: overlayMeta.min,
        overlayMax: overlayMeta.max,
        overlayLabel: overlayMeta.label,
        overlayFormat: overlayMeta.fmt
      });

      const zoneEntries = Object.entries(zoneCounts).sort((a, b) => b[1] - a[1]);
      if (zoneEntries.length > 0) {
        const pillsWrap = document.createElement('div');
        pillsWrap.className = 'freq-pills-wrap';
        zoneEntries.forEach(([zName, count]) => {
          const pill = document.createElement('span');
          pill.className = 'freq-pill';
          pill.innerHTML = `<span>${escapeHtml(zName)}</span><span class="freq-pill-count">${count}/${period.denomLabel}</span>`;
          pillsWrap.appendChild(pill);
        });
        chartBlock.insertBefore(pillsWrap, chartBlock.querySelector('.analysis-chart-card'));
      }
      symCard.body.appendChild(chartBlock);
    });

    analysisContentRoot.appendChild(symCard.section);

    // ---------------------------------------------------------
    // 8. OTHERS (IF ANY — AI SUMMARY)
    // ---------------------------------------------------------
    const othersBySection = {};
    period.days.forEach((d) => {
      if (!d.log || !Array.isArray(d.log.customOthers)) return;
      d.log.customOthers.forEach((sec) => {
        if (!sec || !sec.name) return;
        const key = sec.name.trim();
        if (!othersBySection[key]) {
          othersBySection[key] = { emoji: sec.emoji || '📝', count: 0, notes: [] };
        }
        othersBySection[key].count++;
        if (sec.note && sec.note.trim()) {
          othersBySection[key].notes.push({ dateLabel: d.fullLabel, text: sec.note.trim() });
        }
      });
    });

    const otherEntries = Object.entries(othersBySection);
    if (otherEntries.length > 0) {
      const othersCard = createSectionCard('⚙️', 'Others — AI Summary', `${otherEntries.length} custom tracking section${otherEntries.length === 1 ? '' : 's'}`, false);
      otherEntries.forEach(([secName, info]) => {
        const block = document.createElement('div');
        block.className = 'analysis-subblock';
        block.innerHTML = `
          <div class="analysis-metric-head">
            <span class="analysis-metric-title">${escapeHtml(info.emoji)} ${escapeHtml(secName)}</span>
            <span class="analysis-metric-stat">${info.count}/${period.denomLabel} days</span>
          </div>
          <div class="ai-summary-box">
            <span class="ai-summary-label">✨ AI Summary</span>
            <span class="ai-summary-text">${escapeHtml(summarizeNotes(info.notes, 'other'))}</span>
          </div>
        `;
        othersCard.body.appendChild(block);
      });
      analysisContentRoot.appendChild(othersCard.section);
    }

    // ---------------------------------------------------------
    // 9. PHOTOS TIMELINE (7 DAYS WITH TIMESTAMP + BEFORE/AFTER)
    // ---------------------------------------------------------
    const allPeriodPhotos = [];
    period.days.forEach((d) => {
      if (d.log && Array.isArray(d.log.photos)) {
        d.log.photos.forEach((p) => {
          allPeriodPhotos.push({ ...p, dateKey: d.key, dateLabel: d.fullLabel });
        });
      }
    });

    const photosCard = createSectionCard(
      '📷',
      'Photos Timeline',
      `${allPeriodPhotos.length} photo${allPeriodPhotos.length === 1 ? '' : 's'} with timestamps`,
      false
    );

    // Filter pills (All | Selfie | Meals)
    const pFilterBar = document.createElement('div');
    pFilterBar.className = 'photo-filter-bar';
    ['All', 'Selfie', 'Meals'].forEach((tag) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'photo-filter-pill' + (analysisPhotoFilter === tag ? ' active' : '');
      btn.textContent = tag;
      btn.addEventListener('click', () => {
        analysisPhotoFilter = tag;
        renderAnalysisScreen();
      });
      pFilterBar.appendChild(btn);
    });
    photosCard.body.appendChild(pFilterBar);

    // Before vs. After Skin Comparison if 2+ Selfies exist
    const selfiePhotos = allPeriodPhotos.filter((p) => (p.tag || '').toLowerCase() === 'selfie');
    if (selfiePhotos.length >= 2 && analysisPhotoFilter !== 'Meals') {
      const firstSelfie = selfiePhotos[0];
      const latestSelfie = selfiePhotos[selfiePhotos.length - 1];
      const baBlock = document.createElement('div');
      baBlock.className = 'analysis-subblock';
      baBlock.innerHTML = `
        <div class="analysis-metric-head">
          <span class="analysis-metric-title">Skin Progress: Earliest vs. Latest Selfie</span>
        </div>
        <div class="before-after-grid">
          <div class="before-after-card">
            <img src="${firstSelfie.src}" alt="Earliest skin selfie" />
            <div class="before-after-meta">Before • ${escapeHtml(firstSelfie.dateLabel)} ${escapeHtml(firstSelfie.time || '')}</div>
          </div>
          <div class="before-after-card">
            <img src="${latestSelfie.src}" alt="Latest skin selfie" />
            <div class="before-after-meta">Latest • ${escapeHtml(latestSelfie.dateLabel)} ${escapeHtml(latestSelfie.time || '')}</div>
          </div>
        </div>
      `;
      photosCard.body.appendChild(baBlock);
    }

    const filteredPhotos = allPeriodPhotos.filter((p) => {
      if (analysisPhotoFilter === 'All') return true;
      const isSelfie = (p.tag || '').toLowerCase() === 'selfie';
      return analysisPhotoFilter === 'Selfie' ? isSelfie : !isSelfie;
    });

    if (filteredPhotos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'analysis-empty-note';
      empty.textContent = 'No photos logged for this period yet.';
      photosCard.body.appendChild(empty);
    } else {
      // Group by day (newest first)
      const byDay = {};
      filteredPhotos.forEach((p) => {
        if (!byDay[p.dateKey]) byDay[p.dateKey] = { label: p.dateLabel, items: [] };
        byDay[p.dateKey].items.push(p);
      });

      Object.keys(byDay).sort().reverse().forEach((dKey) => {
        const group = byDay[dKey];
        const dayGroupEl = document.createElement('div');
        dayGroupEl.className = 'analysis-photo-day-group';
        dayGroupEl.innerHTML = `<span class="analysis-photo-day-title">${escapeHtml(group.label)}</span>`;
        const grid = document.createElement('div');
        grid.className = 'photos-grid';
        group.items.forEach((item) => {
          const tagClass = `tag-${(item.tag || 'selfie').toLowerCase()}`;
          const pCard = document.createElement('div');
          pCard.className = 'photo-log-card';
          pCard.innerHTML = `
            <div class="photo-thumb-wrap">
              <img src="${item.src}" alt="" />
              <span class="photo-tag-badge ${tagClass}">${escapeHtml(item.tag || 'Photo')}</span>
            </div>
            <div class="photo-card-meta">
              <span class="photo-card-caption">${escapeHtml(item.caption || item.tag || 'Photo')}</span>
              <span class="photo-card-time">${escapeHtml(item.dateLabel)} • ${escapeHtml(item.time || '')}</span>
            </div>
          `;
          grid.appendChild(pCard);
        });
        dayGroupEl.appendChild(grid);
        photosCard.body.appendChild(dayGroupEl);
      });
    }
    analysisContentRoot.appendChild(photosCard.section);

    // ---------------------------------------------------------
    // 10. DERMATOLOGIST SUMMARY REPORT (Print / Save PDF)
    // ---------------------------------------------------------
    const reportCard = document.createElement('section');
    reportCard.className = 'report-action-card';
    reportCard.innerHTML = `
      <div class="header-left">
        <div class="header-icon-box"><span>🩺</span></div>
        <div class="header-titles">
          <h2 class="header-title">Dermatologist Summary Report</h2>
          <p class="header-subtitle">Print or save this ${escapeHtml(period.timeframe)} view as a PDF</p>
        </div>
      </div>
      <button type="button" class="selfie-primary-btn" id="btnPrintDermReport">
        <span>Print / Save PDF Report</span>
      </button>
    `;
    reportCard.querySelector('#btnPrintDermReport').addEventListener('click', () => {
      window.print();
    });
    analysisContentRoot.appendChild(reportCard);
  }

  // View Switcher (Daily <-> Analysis)
  function switchAppView(view) {
    if (view === activeView) return;
    if (view === 'analysis') {
      savedDailyScrollY = window.scrollY;
      if (window.EczemaJournalAPI && typeof window.EczemaJournalAPI.saveCurrentDayLog === 'function') {
        window.EczemaJournalAPI.saveCurrentDayLog();
      }
    }
    activeView = view;
    const isAnalysis = activeView === 'analysis';

    if (tabDailyView) {
      tabDailyView.classList.toggle('active', !isAnalysis);
      if (!isAnalysis) tabDailyView.setAttribute('aria-current', 'page');
      else tabDailyView.removeAttribute('aria-current');
    }
    if (tabAnalysisView) {
      tabAnalysisView.classList.toggle('active', isAnalysis);
      if (isAnalysis) tabAnalysisView.setAttribute('aria-current', 'page');
      else tabAnalysisView.removeAttribute('aria-current');
    }

    if (dailyHeaderControls) dailyHeaderControls.classList.toggle('is-hidden', isAnalysis);
    if (analysisHeaderControls) analysisHeaderControls.classList.toggle('is-hidden', !isAnalysis);
    if (dailyScrollableContent) dailyScrollableContent.classList.toggle('is-hidden', isAnalysis);
    if (analysisScreen) analysisScreen.classList.toggle('is-hidden', !isAnalysis);

    if (isAnalysis) {
      renderAnalysisScreen();
      window.scrollTo(0, 0);
    } else {
      window.scrollTo(0, savedDailyScrollY);
    }
  }

  if (tabDailyView) {
    tabDailyView.addEventListener('click', () => switchAppView('daily'));
  }
  if (tabAnalysisView) {
    tabAnalysisView.addEventListener('click', () => switchAppView('analysis'));
  }

  // Timeframe Pill Switcher (Weekly | Monthly | Yearly)
  if (analysisTimeframeBar) {
    const pills = Array.from(analysisTimeframeBar.querySelectorAll('.timeframe-pill'));
    pills.forEach((pill) => {
      pill.addEventListener('click', () => {
        timeframe = pill.getAttribute('data-timeframe') || 'weekly';
        periodOffset = 0;
        pills.forEach((p) => {
          const isAct = p === pill;
          p.classList.toggle('active', isAct);
          p.setAttribute('aria-selected', String(isAct));
        });
        renderAnalysisScreen();
      });
    });
  }

  if (btnAnalysisPrev) {
    btnAnalysisPrev.addEventListener('click', () => {
      periodOffset -= 1;
      renderAnalysisScreen();
    });
  }

  if (btnAnalysisNext) {
    btnAnalysisNext.addEventListener('click', () => {
      if (periodOffset >= 0) {
        toast(`Already viewing current ${timeframe === 'weekly' ? 'week' : timeframe === 'monthly' ? 'month' : 'year'}`);
        return;
      }
      periodOffset += 1;
      renderAnalysisScreen();
    });
  }

  // Re-render if IndexedDB hydration updates logs while user is on Analysis view
  window.addEventListener('eczema-journal-logs-updated', () => {
    if (activeView === 'analysis') {
      renderAnalysisScreen();
    }
  });
})();
