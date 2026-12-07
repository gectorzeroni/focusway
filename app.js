import { createAchievements } from './scripts/achievements.js';
import {
  STORAGE_KEYS,
  addDays,
  dateFromKey,
  formatHalfHourLabel,
  formatHistoryTimes,
  formatMarkTime,
  formatPerformanceDate,
  formatShortDate,
  formatTickCount,
  halfHourIndex,
  migrateProfilePerformanceDays,
  readPerformanceDays,
  readStoredValue,
  storePerformanceDays as writePerformanceDays,
  storeValue,
  todayKey,
} from './scripts/performance-store.js';
import { playSoundEffect } from './scripts/sound-effects.js';
import { createTimelineView, readTimelineSessions } from './scripts/timeline.js';
import { aggregateTimelineSessions } from './scripts/timeline-chart.js';

const timerPane = document.querySelector('.timer-pane');
const timerDisplay = document.querySelector('#timer-display');
const timerStatus = document.querySelector('#timer-status');
const presetButtons = [...document.querySelectorAll('[data-preset-minutes]')];
const timerToggle = document.querySelector('#timer-toggle');
const timerReset = document.querySelector('#timer-reset');
const timerMinus = document.querySelector('#timer-minus');
const timerPlus = document.querySelector('#timer-plus');
const timerProgress = document.querySelector('.timer-progress');
const timerProgressTrack = document.querySelector('.timer-progress-track');
const timerProgressLine = document.querySelector('.timer-progress-line');
const timerLinearProgressBar = document.querySelector('.timer-linear-progress span');
const performanceDate = document.querySelector('#performance-date');
const tallyRemove = document.querySelector('#tally-remove');
const logWorkButton = document.querySelector('#log-work');
const logBreakButton = document.querySelector('#log-break');
const logMeetingButton = document.querySelector('#log-meeting');
const loginButton = document.querySelector('#login-button');
const loginModal = document.querySelector('#login-modal');
const loginClose = document.querySelector('#login-close');
const loginForm = document.querySelector('#login-form');
const loginName = document.querySelector('#login-name');
const historyTotal = document.querySelector('#history-total');
const miniChartButton = document.querySelector('#mini-chart-button');
const sessionCountButton = document.querySelector('#session-count');
let chartOpener = miniChartButton;
const hourGrid = document.querySelector('#hour-grid');
const activityPopover = document.querySelector('#activity-popover');
let inspectedActivityCell = null;
let activityPopoverCloseTimer = null;
let activityPopoverAnimation = null;
const chartModal = document.querySelector('#chart-modal');
const chartClose = document.querySelector('#chart-close');
const chartSubtitle = document.querySelector('#chart-subtitle');
const chartTotal = document.querySelector('#chart-total');
const chartFilters = [...document.querySelectorAll('[data-chart-type]')];
const visibleChartTypes = new Set(['work', 'break', 'meeting']);
const chartRangeSelect = document.querySelector('#chart-range-select');
const chartRangeTrigger = document.querySelector('#chart-range-trigger');
const chartRangeOptions = document.querySelector('#chart-range-options');
const chartSegmentPopover = document.querySelector('#chart-segment-popover');
let chartRangeInput = 'pointer';
const largeChart = document.querySelector('#large-chart');
const chartHistoryList = document.querySelector('#chart-history-list');

const metroPane = document.querySelector('.metronome-pane');
const soundPopover = document.querySelector('#sound-popover');
const soundSticks = document.querySelector('#sound-sticks');
const soundSettingsTrigger = document.querySelector('#sound-settings-trigger');
const metroStatus = document.querySelector('#metro-status');
const bpmInput = document.querySelector('#bpm-input');
const bpmSlider = document.querySelector('#bpm-slider');
const bpmMinus = document.querySelector('#bpm-minus');
const bpmPlus = document.querySelector('#bpm-plus');
const metroToggle = document.querySelector('#metro-toggle');
const beatNodes = [...document.querySelectorAll('.beat')];
const soundModeButtons = [...document.querySelectorAll('[data-sound-mode]')];
const metronomePanel = document.querySelector('#metronome-panel');
const musicPanel = document.querySelector('#music-panel');
const spotifyForm = document.querySelector('#spotify-form');
const spotifyInput = document.querySelector('#spotify-input');
const spotifyFrame = document.querySelector('#spotify-frame');

let timerDuration = 30 * 60;
let timerRemaining = timerDuration;
let timerInterval = null;
let timerEndsAt = 0;
let editingTimer = false;
let timerProgressPathLength = 0;
let timerProgressWidth = 0;
let timerProgressHeight = 0;
let timelineView = null;

function updateTimeline() {
  timelineView?.update({
    duration: timerDuration,
    remaining: timerRemaining,
    endsAt: timerEndsAt,
    running: timerInterval !== null,
    status: timerStatus.textContent,
  });
}

let audioContext = null;
let metroTimer = null;
let metroRunning = false;
let metronomeStartedByTimer = false;
let currentBeat = 0;
let soundMode = 'metronome';
let currentSpotifyEmbedSrc = spotifyFrame.src;

migrateProfilePerformanceDays();
let performanceDays = readPerformanceDays();
const breakDays = readPerformanceDays(undefined, STORAGE_KEYS.breakDays);
const meetingDays = readPerformanceDays(undefined, STORAGE_KEYS.meetingDays);
let performanceMarks = [];
let chartRange = 'today';
let chartCloseTimer = null;
let loginCloseTimer = null;

const spotifyTypes = new Set(['album', 'artist', 'episode', 'playlist', 'show', 'track']);
const METRONOME_DOWNBEAT_VOLUME = 0.14;
const METRONOME_BEAT_VOLUME = 0.095;
const CHART_PANEL_TRANSITION_MS = 300;
const LOGIN_MODAL_TRANSITION_MS = 200;

function clamp(value, min, max) {
  return Math.min(Math.max(Number.isFinite(value) ? value : min, min), max);
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(remainingSeconds)}`
    : `${minutes}:${pad(remainingSeconds)}`;
}

function parseTimerText(value) {
  const text = value.trim();
  if (!text) return null;

  if (text.includes(':')) {
    const parts = text.split(':').map((part) => parseInt(part, 10));
    if (parts.some((part) => !Number.isFinite(part) || part < 0)) return null;

    const [hours = 0, minutes = 0, seconds = 0] =
      parts.length === 3 ? parts : [0, parts[0], parts[1]];

    if (minutes > 59 || seconds > 59) return null;
    return hours * 3600 + minutes * 60 + seconds;
  }

  const minutes = parseInt(text, 10);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes * 60 : null;
}

function updatePresetState() {
  const remainingMinutes = timerDuration / 60;
  presetButtons.forEach((button) => {
    const selected = Number(button.dataset.presetMinutes) === remainingMinutes;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  });
}

function setTimerDuration(duration) {
  timerDuration = Math.max(0, duration);
  timerRemaining = timerDuration;
  updatePresetState();
  updateTimerDisplay();
  updateTimerProgress();
}

function updateTimerDisplay() {
  if (editingTimer) return;
  timerDisplay.textContent = formatTime(timerRemaining);
  timerDisplay.style.setProperty('--timer-digits', Math.max(5, timerDisplay.textContent.length));
}

function updateTimerProgressPath() {
  const { width, height } = timerProgress.getBoundingClientRect();
  const roundedWidth = Math.round(width);
  const roundedHeight = Math.round(height);

  if (!roundedWidth || !roundedHeight) return;
  if (roundedWidth === timerProgressWidth && roundedHeight === timerProgressHeight) return;

  timerProgressWidth = roundedWidth;
  timerProgressHeight = roundedHeight;

  const strokeWidth = parseFloat(getComputedStyle(timerProgressLine).strokeWidth) || 12;
  const inset = strokeWidth / 2;
  const paneRadius = parseFloat(getComputedStyle(timerPane).borderTopLeftRadius) || 24;
  const radius = Math.max(inset, paneRadius - inset);
  const right = roundedWidth - inset;
  const bottom = roundedHeight - inset;
  const centerY = roundedHeight / 2;

  const path = [
    `M ${right} ${centerY}`,
    `V ${inset + radius}`,
    `Q ${right} ${inset} ${right - radius} ${inset}`,
    `H ${inset + radius}`,
    `Q ${inset} ${inset} ${inset} ${inset + radius}`,
    `V ${bottom - radius}`,
    `Q ${inset} ${bottom} ${inset + radius} ${bottom}`,
    `H ${right - radius}`,
    `Q ${right} ${bottom} ${right} ${bottom - radius}`,
    `V ${centerY}`,
  ].join(' ');

  timerProgress.setAttribute('viewBox', `0 0 ${roundedWidth} ${roundedHeight}`);
  timerProgressTrack.setAttribute('d', path);
  timerProgressLine.setAttribute('d', path);
  timerProgressPathLength = timerProgressLine.getTotalLength();
}

function updateTimerProgress() {
  updateTimerProgressPath();
  const remainingProgress = timerDuration > 0 ? clamp(timerRemaining / timerDuration, 0, 1) : 0;
  const visibleLength = timerProgressPathLength * remainingProgress;
  timerProgressLine.style.strokeDasharray = `${visibleLength} ${timerProgressPathLength}`;
  timerProgressLine.style.strokeDashoffset = 0;
  timerLinearProgressBar.style.transform = `scaleX(${remainingProgress.toFixed(4)})`;
  updateTimeline();
}

function exitTimerEditMode() {
  editingTimer = false;
  timerDisplay.classList.remove('is-editing');
}

function selectTimerText() {
  const range = document.createRange();
  range.selectNodeContents(timerDisplay);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

function commitTimerEdit() {
  exitTimerEditMode();

  const duration = parseTimerText(timerDisplay.textContent);
  if (duration === null || duration <= 0) {
    timerStatus.textContent = 'Invalid';
    playSoundEffect('error');
    updateTimerDisplay();
    return false;
  }

  timerStatus.textContent = 'Ready';
  setTimerDuration(duration);
  return true;
}

function setToggleState(
  button,
  active,
  activeLabel = 'Pause',
  inactiveLabel = 'Start',
  activeText = 'Pause',
  inactiveText = 'Start',
) {
  button.classList.toggle('is-active', active);
  button.setAttribute('aria-pressed', String(active));
  button.setAttribute('aria-label', active ? activeLabel : inactiveLabel);
  button.querySelector('.control-label').textContent = active ? activeText : inactiveText;
}

function stopTimer(label = 'Paused') {
  if (timelineView && timerInterval && label !== 'Done') {
    timerRemaining = Math.max(0, (timerEndsAt - Date.now()) / 1000);
  }
  window.clearInterval(timerInterval);
  timerInterval = null;
  timerStatus.textContent = label;
  timerPane.classList.remove('is-running');
  setToggleState(timerToggle, false, 'Pause timer', 'Start timer');

  if (metronomeStartedByTimer) {
    stopMetronome();
    metronomeStartedByTimer = false;
  }
  updateTimeline();
}

function tickTimer() {
  timerRemaining = Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
  updateTimerDisplay();
  updateTimerProgress();

  if (timerRemaining <= 0) {
    stopTimer('Done');
    playTone(880, 0.16, 0.16);
    setTimeout(() => playTone(660, 0.18, 0.14), 130);
  }
}

function startTimer() {
  if (!timerInterval) {
    if (timerRemaining <= 0) {
      timerRemaining = parseTimerText(timerDisplay.textContent) || timerDuration;
      timerDuration = timerRemaining;
    }

    if (timerRemaining <= 0) return;

    timerEndsAt = Date.now() + timerRemaining * 1000;
    timerInterval = window.setInterval(tickTimer, 250);
    timerStatus.textContent = 'Running';
    timerPane.classList.add('is-running');
    setToggleState(timerToggle, true, 'Pause timer', 'Start timer');
    const metronomeWillStart = soundMode === 'metronome' && !metroRunning
      && timelineView?.getSelectedType() !== 'meeting';
    if (soundMode !== 'metronome') {
      playSoundEffect('ready');
    }
    if (metronomeWillStart) {
      startMetronome();
      metronomeStartedByTimer = true;
    }
    tickTimer();
  }
}

function toggleTimer() {
  if ((editingTimer || timerStatus.textContent === 'Editing') && !commitTimerEdit()) {
    return;
  }

  if (timerInterval) {
    stopTimer('Paused');
    playSoundEffect('droplet');
    return;
  }

  startTimer();
}

function handleTimerInput() {
  stopTimer('Ready');
  const duration = parseTimerText(timerDisplay.textContent);
  if (duration !== null) {
    setTimerDuration(duration);
  }
}

function nudgeTimerMinutes(direction) {
  exitTimerEditMode();
  timerDisplay.blur();
  stopTimer('Ready');
  setTimerDuration(Math.max(0, timerDuration + direction * 60));
}

function setBpm(value) {
  const bpm = clamp(parseInt(value, 10), 20, 240);
  bpmInput.value = bpm;
  bpmSlider.value = bpm;

  if (metroRunning) {
    stopMetronome(false);
    startMetronome();
  }
}

function normalizeAccountName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').slice(0, 32);
}

function updateLoginButton() {
  const name = normalizeAccountName(readStoredValue(STORAGE_KEYS.localAccountName));
  loginButton.textContent = name || 'Log in';
  loginButton.setAttribute('aria-label', name ? `Local account: ${name}` : 'Log in');
}

function ensureTodayPerformanceMarks() {
  const key = todayKey();
  performanceDays[key] = performanceDays[key] || [];
  performanceMarks = performanceDays[key];
  return performanceMarks;
}

function storePerformanceDays() {
  writePerformanceDays(performanceDays);
  writePerformanceDays(breakDays, undefined, STORAGE_KEYS.breakDays);
  writePerformanceDays(meetingDays, undefined, STORAGE_KEYS.meetingDays);
}

function entriesForDay(key) {
  return [
    ...(performanceDays[key] || []).map((time) => ({ time, type: 'work' })),
    ...(breakDays[key] || []).map((time) => ({ time, type: 'break' })),
    ...(meetingDays[key] || []).map((time) => ({ time, type: 'meeting' })),
  ].sort((a, b) => a.time - b.time);
}

function clearSvg(svg) {
  while (svg.firstChild) {
    svg.removeChild(svg.firstChild);
  }
}

function makeSvgElement(name, attributes = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  Object.entries(attributes).forEach(([key, value]) => {
    element.setAttribute(key, value);
  });
  return element;
}

function renderActivityActions() {
  ensureTodayPerformanceMarks();
  tallyRemove.disabled = entriesForDay(todayKey()).length === 0;
}

function marksForDay(key) {
  return performanceDays[key] || [];
}

function hourlyPerformance(key = todayKey(), days = performanceDays) {
  const bins = Array.from({ length: 48 }, () => 0);
  (days[key] || []).forEach((mark) => {
    const date = new Date(mark);
    if (todayKey(date) === key) {
      bins[halfHourIndex(date)] += 1;
    }
  });
  return bins;
}

function hourlyPerformanceDetails(key = todayKey(), days = performanceDays, type = 'work') {
  const bins = hourlyPerformance(key, days);
  const marksByHalfHour = Array.from({ length: 48 }, () => []);

  (days[key] || []).forEach((mark) => {
    const date = new Date(mark);
    if (todayKey(date) === key) {
      marksByHalfHour[halfHourIndex(date)].push(mark);
    }
  });

  return {
    bins,
    hoverDetails: marksByHalfHour.map((marks, index) => [
      `${formatHalfHourLabel(index)} · ${marks.length} ${({ work: 'work ticks', break: 'breaks', meeting: 'meetings' })[type]}`,
    ]),
  };
}

function hourlyContributionBins(key = todayKey()) {
  const bins = Array.from({ length: 24 }, () => 0);

  marksForDay(key).forEach((mark) => {
    const date = new Date(mark);
    if (todayKey(date) === key) {
      bins[date.getHours()] += 1;
    }
  });

  return bins;
}

function contributionLevel(count) {
  if (count === 0) return 0;
  return count === 1 ? 1 : 2;
}

function formatHourRange(hour) {
  return `${pad(hour)}:00–${pad(hour + 1)}:00`;
}

function renderHourlyContributionGrid(key = todayKey()) {
  const bins = hourlyContributionBins(key);

  bins.forEach((count, hour) => {
    let cell = hourGrid.children[hour];
    if (!cell) {
      cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'hour-cell';
      const ring = document.createElement('span');
      ring.className = 'hour-cell-ring';
      ring.setAttribute('aria-hidden', 'true');
      const surface = document.createElement('span');
      surface.className = 'hour-cell-surface';
      surface.setAttribute('aria-hidden', 'true');
      cell.append(ring, surface);
      hourGrid.appendChild(cell);
    }

    cell.dataset.level = contributionLevel(count);
    cell.dataset.hour = hour;
    cell.dataset.day = key;
    const breaks = (breakDays[key] || []).filter((mark) => new Date(mark).getHours() === hour).length;
    cell.dataset.breakLevel = contributionLevel(breaks);
    const meetings = (meetingDays[key] || []).filter((mark) => new Date(mark).getHours() === hour).length;
    cell.dataset.meetingLevel = contributionLevel(meetings);
    cell.setAttribute('aria-label', `${formatHourRange(hour)} · ${formatTickCount(count)} worked · ${breaks} ${breaks === 1 ? 'rest entry' : 'rest entries'} · ${meetings} ${meetings === 1 ? 'meeting' : 'meetings'}. Open history`);
  });
  if (inspectedActivityCell) showActivityPopover(inspectedActivityCell);
}

function hideActivityPopover() {
  window.clearTimeout(activityPopoverCloseTimer);
  activityPopoverAnimation?.cancel();
  activityPopoverAnimation = null;
  inspectedActivityCell?.classList.remove('is-inspected');
  inspectedActivityCell?.removeAttribute('aria-describedby');
  inspectedActivityCell = null;
  activityPopover.hidden = true;
}

function scheduleActivityPopoverClose() {
  window.clearTimeout(activityPopoverCloseTimer);
  activityPopoverCloseTimer = window.setTimeout(hideActivityPopover, 120);
}

function showActivityPopover(cell) {
  window.clearTimeout(activityPopoverCloseTimer);
  const entering = inspectedActivityCell !== cell || activityPopover.hidden;
  if (inspectedActivityCell !== cell) hideActivityPopover();
  inspectedActivityCell = cell;
  const hour = Number(cell.dataset.hour);
  const entries = entriesForDay(cell.dataset.day).filter((entry) => new Date(entry.time).getHours() === hour);
  const workCount = entries.filter((entry) => entry.type === 'work').length;
  const restCount = entries.filter((entry) => entry.type === 'break').length;
  const meetingCount = entries.filter((entry) => entry.type === 'meeting').length;
  const date = document.createElement('span');
  date.className = 'activity-popover-date';
  date.textContent = formatPerformanceDate(dateFromKey(cell.dataset.day));
  const heading = document.createElement('strong');
  heading.className = 'activity-popover-hour';
  heading.textContent = formatHourRange(hour);
  const total = document.createElement('span');
  total.className = 'activity-popover-total';
  total.textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
  const counts = document.createElement('div');
  counts.className = 'activity-popover-counts';
  [['work', 'Work', workCount], ['break', 'Rest', restCount], ['meeting', 'Meeting', meetingCount]].forEach(([type, label, count]) => {
    const item = document.createElement('span');
    item.className = `activity-popover-count activity-entry-${type}`;
    item.textContent = `${label} ${count}`;
    counts.appendChild(item);
  });
  const list = document.createElement('ul');
  list.className = 'activity-popover-entries';
  entries.forEach((entry) => {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.className = `activity-entry-label activity-entry-${entry.type}`;
    label.textContent = ({ work: 'Work', break: 'Rest', meeting: 'Meeting' })[entry.type];
    const time = document.createElement('time');
    time.dateTime = new Date(entry.time).toISOString();
    time.textContent = formatMarkTime(entry.time);
    row.append(label, time);
    list.appendChild(row);
  });
  activityPopover.replaceChildren(date, heading, total, counts);
  if (entries.length) activityPopover.appendChild(list);
  else {
    const empty = document.createElement('p');
    empty.className = 'activity-popover-empty';
    empty.textContent = 'No entries logged in this hour.';
    activityPopover.appendChild(empty);
  }
  cell.classList.add('is-inspected');
  cell.setAttribute('aria-describedby', 'activity-popover');
  activityPopover.hidden = false;
  const rect = cell.getBoundingClientRect();
  const popoverRect = activityPopover.getBoundingClientRect();
  const left = clamp(rect.left + rect.width / 2 - popoverRect.width / 2, 12, window.innerWidth - popoverRect.width - 12);
  const above = rect.top >= popoverRect.height + 20;
  const top = above
    ? rect.top - popoverRect.height - 10
    : clamp(rect.bottom + 10, 12, window.innerHeight - popoverRect.height - 12);
  activityPopover.style.left = `${left}px`;
  activityPopover.style.top = `${top}px`;
  activityPopover.style.transformOrigin = `${clamp(rect.left + rect.width / 2 - left, 12, popoverRect.width - 12)}px ${above ? 'bottom' : 'top'}`;
  if (entering && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    activityPopoverAnimation = activityPopover.animate([
      { opacity: 0, transform: `translateY(${above ? 4 : -4}px) scale(0.98)` },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ], { duration: 150, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
  }
}

function recentDayKeys(totalDays) {
  const today = new Date();
  return Array.from({ length: totalDays }, (_, index) => addDays(today, index - totalDays + 1));
}

function recentDayPerformance(totalDays, days = performanceDays) {
  return recentDayKeys(totalDays).map((date) => {
    const key = todayKey(date);
    const marks = (days[key] || []).slice().sort((a, b) => a - b);
    return {
      label: formatShortDate(date),
      value: marks.length,
      marks,
    };
  });
}

function chartPoints(width, height, horizontalInset, verticalInset, bins, max = Math.max(1, ...bins)) {
  return bins.map((value, index) => {
    const denominator = Math.max(1, bins.length - 1);
    const x = horizontalInset + (index / denominator) * (width - horizontalInset * 2);
    const y = height - verticalInset - (value / max) * (height - verticalInset * 2);
    return { x, y, value, index };
  });
}

function renderChart(svg, width, height, series, showLabels = false, labels = [], hoverDetails = []) {
  clearSvg(svg);

  const horizontalInset = showLabels ? 0 : 18;
  const verticalInset = showLabels ? 42 : 18;
  const max = Math.max(1, ...series.flatMap((item) => item.bins));
  const plotted = series.map((item) => ({ ...item, points: chartPoints(width, height, horizontalInset, verticalInset, item.bins, max) }));
  const points = plotted[0].points;
  const hasData = plotted.some((item) => item.bins.some((value) => value > 0));
  svg.classList.toggle('is-empty', !hasData);

  if (showLabels) {
    svg.append(
      makeSvgElement('line', { class: 'chart-grid', x1: horizontalInset, y1: verticalInset, x2: horizontalInset, y2: height - verticalInset }),
      makeSvgElement('line', { class: 'chart-axis', x1: horizontalInset, y1: height - verticalInset, x2: width - horizontalInset, y2: height - verticalInset }),
    );
  }

  plotted.forEach((item) => {
    const path = item.points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    svg.appendChild(makeSvgElement('polyline', { class: `chart-line chart-line-${item.type}`, points: path }));
  });

  if (showLabels) {
    labels.forEach(([index, label]) => {
      const point = points[index];
      if (!point) return;

      const textAnchor = index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle';
      const text = makeSvgElement('text', { class: 'chart-label', x: point.x, y: height - 12, 'text-anchor': textAnchor });
      text.textContent = label;
      svg.appendChild(text);
    });
  }

  const hoverGroup = makeSvgElement('g', { class: 'chart-hover', 'aria-hidden': 'true' });
  hoverGroup.append(
    makeSvgElement('line', { class: 'chart-hover-line', x1: horizontalInset, y1: verticalInset, x2: horizontalInset, y2: height - verticalInset }),
    makeSvgElement('text', { class: 'chart-hover-label', x: horizontalInset, y: verticalInset - 10, 'text-anchor': 'middle' }),
  );
  plotted.forEach((item) => hoverGroup.appendChild(makeSvgElement('ellipse', { class: `chart-hover-dot chart-dot-${item.type}`, 'data-series': item.type, rx: 5, ry: 5 })));
  svg.appendChild(hoverGroup);
  svg.__chartMeta = { width, height, horizontalInset, verticalInset, points, hoverDetails, plotted };
}

function chartConfigForRange(range, sourceDays = performanceDays, type = 'work') {
  if (range === 'previous') {
    const date = addDays(new Date(), -1);
    const key = todayKey(date);
    const details = hourlyPerformanceDetails(key, sourceDays, type);
    return {
      bins: details.bins,
      labels: [[0, '00'], [12, '06'], [24, '12'], [36, '18'], [47, '23:30']],
      hoverDetails: details.hoverDetails,
      subtitle: `${formatPerformanceDate(date)} · previous day`,
      total: (sourceDays[key] || []).length,
    };
  }

  if (range === 'last5') {
    const days = recentDayPerformance(5, sourceDays);
    return {
      bins: days.map((day) => day.value),
      labels: days.map((day, index) => [index, day.label]),
      hoverDetails: days.map((day) => [
        `${day.label} · ${day.value} ${({ work: 'work ticks', break: 'breaks', meeting: 'meetings' })[type]}`,
      ]),
      subtitle: 'Last 5 days',
      total: days.reduce((sum, day) => sum + day.value, 0),
    };
  }

  if (range === 'last30') {
    const days = recentDayPerformance(30, sourceDays);
    return {
      bins: days.map((day) => day.value),
      labels: days
        .map((day, index) => [index, day.label])
        .filter((_, index) => index === 0 || index === 7 || index === 14 || index === 21 || index === 29),
      hoverDetails: days.map((day) => [
        `${day.label} · ${day.value} ${({ work: 'work ticks', break: 'breaks', meeting: 'meetings' })[type]}`,
      ]),
      subtitle: 'Last 30 days',
      total: days.reduce((sum, day) => sum + day.value, 0),
    };
  }

  const details = hourlyPerformanceDetails(todayKey(), sourceDays, type);
  return {
    bins: details.bins,
    labels: [[0, '00'], [12, '06'], [24, '12'], [36, '18'], [47, '23:30']],
    hoverDetails: details.hoverDetails,
    subtitle: `${formatPerformanceDate()} · today`,
    total: (sourceDays[todayKey()] || []).length,
  };
}

function formatChartDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  if (seconds > 0 && minutes === 0) return '<1 min';
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

function syncChartRange() {
  if (!chartRangeTrigger || !chartRangeOptions) return;
  const options = [...chartRangeOptions.querySelectorAll('[data-range]')];
  options.forEach((option) => option.setAttribute('aria-selected', String(option.dataset.range === chartRange)));
  chartRangeTrigger.querySelector('span').textContent = options.find((option) => option.dataset.range === chartRange)?.textContent || 'Today';
}

function setChartRangeOpen(open, restoreFocus = false) {
  if (!chartRangeTrigger || !chartRangeOptions) return;
  chartRangeOptions.dataset.instant = String(chartRangeInput === 'keyboard');
  chartRangeTrigger.setAttribute('aria-expanded', String(open));
  chartRangeOptions.inert = !open;
  chartRangeOptions.dataset.open = String(open);
  if (open) chartRangeOptions.querySelector('[aria-selected="true"]')?.focus();
  else if (restoreFocus) chartRangeTrigger.focus();
}

function hideChartSegmentPopover() {
  if (chartSegmentPopover) chartSegmentPopover.hidden = true;
}

function showChartSegmentPopover(segment) {
  if (!chartSegmentPopover || !segment?.dataset.details) return;
  chartSegmentPopover.textContent = segment.dataset.details;
  chartSegmentPopover.hidden = false;
  const rect = segment.getBoundingClientRect();
  const tip = chartSegmentPopover.getBoundingClientRect();
  chartSegmentPopover.style.left = `${clamp(rect.left + rect.width / 2 - tip.width / 2, 8, window.innerWidth - tip.width - 8)}px`;
  chartSegmentPopover.style.top = `${Math.max(8, rect.top - tip.height - 8)}px`;
}

function renderTimelineChart() {
  hideChartSegmentPopover();
  const sessions = readTimelineSessions(readStoredValue('focusway.timelineSessions'));
  const { bins, days, hourly, sample } = aggregateTimelineSessions(sessions, chartRange);
  const types = ['work', 'meeting', 'break'].filter((type) => visibleChartTypes.has(type));
  const names = { work: 'Work', meeting: 'Meeting', break: 'Rest' };
  const totals = Object.fromEntries(types.map((type) => [type, bins.reduce((sum, bin) => sum + bin[type], 0)]));
  const max = Math.max(hourly ? 3600 : 1, ...bins.map((bin) => types.reduce((sum, type) => sum + bin[type], 0)));
  const width = 720;
  const top = 28;
  const bottom = 258;
  const step = width / bins.length;
  const barWidth = Math.min(36, step * 0.7);
  clearSvg(largeChart);
  largeChart.__chartMeta = null;
  largeChart.classList.toggle('is-empty', !types.some((type) => totals[type] > 0));
  for (let line = 0; line <= 4; line += 1) {
    const y = top + (bottom - top) * line / 4;
    largeChart.appendChild(makeSvgElement('line', { class: 'chart-grid', x1: 0, y1: y, x2: width, y2: y }));
  }
  const scaleLabel = makeSvgElement('text', { class: 'chart-label', x: width, y: top - 8, 'text-anchor': 'end' });
  scaleLabel.textContent = formatChartDuration(max);
  largeChart.appendChild(scaleLabel);
  bins.forEach((bin, index) => {
    const x = index * step + (step - barWidth) / 2;
    const label = hourly ? `${String(index).padStart(2, '0')}:00–${String((index + 1) % 24).padStart(2, '0')}:00` : formatShortDate(days[index]);
    const details = `${label}: ${types.map((type) => `${names[type]} ${formatChartDuration(bin[type])}`).join(', ')}${sample ? ', sample data' : ''}`;
    const group = makeSvgElement('g', { class: 'chart-bar', role: 'group', 'aria-label': details });
    group.appendChild(makeSvgElement('rect', { class: 'chart-bar-target', x: index * step, y: top, width: step, height: bottom - top }));
    let y = bottom;
    types.forEach((type) => {
      const height = bin[type] / max * (bottom - top);
      if (height <= 0) return;
      y -= height;
      const segmentDetails = `${label} · ${names[type]}\n${formatChartDuration(bin[type])}${sample ? ' · Sample' : ''}`;
      const rect = makeSvgElement('rect', { class: `chart-bar-segment chart-bar-${type}`, x, y, width: barWidth, height, tabindex: 0, role: 'img', 'aria-label': segmentDetails.replace('\n', ', '), 'aria-describedby': 'chart-segment-popover' });
      rect.dataset.details = segmentDetails;
      group.appendChild(rect);
    });
    largeChart.appendChild(group);
    const showLabel = hourly ? index % 6 === 0 : (bins.length <= 5 || index % 7 === 0 || index === bins.length - 1);
    if (showLabel) {
      const text = makeSvgElement('text', { class: 'chart-label', x: index * step + step / 2, y: 286, 'text-anchor': 'middle' });
      text.textContent = hourly ? String(index).padStart(2, '0') : formatShortDate(days[index]);
      largeChart.appendChild(text);
    }
  });
  const total = types.reduce((sum, type) => sum + totals[type], 0);
  chartTotal.textContent = formatChartDuration(total);
  chartTotal.setAttribute('aria-label', `${formatChartDuration(total)} timed sessions${sample ? ', sample data' : ''}`);
  document.querySelector('#chart-total-detail').textContent = `${sample ? 'Sample data · ' : ''}${types.map((type) => `${names[type]} ${formatChartDuration(totals[type])}`).join(' · ')}`;
  largeChart.setAttribute('aria-label', `${sample ? 'Sample ' : ''}timed sessions by ${hourly ? 'hour' : 'day'}, stacked by activity`);
  chartSubtitle.textContent = chartRange === 'today' ? `${formatPerformanceDate()} · today` : chartRange === 'previous' ? `${formatPerformanceDate(days[0])} · previous day` : `Last ${days.length} days`;
  chartRangeSelect.value = chartRange;
  syncChartRange();
  chartFilters.forEach((button) => {
    const active = visibleChartTypes.has(button.dataset.chartType);
    button.setAttribute('aria-pressed', String(active));
    button.disabled = active && visibleChartTypes.size === 1;
  });
}

function renderModalChart() {
  if (document.body.dataset.layout === 'timeline') { renderTimelineChart(); return; }
  const work = { ...chartConfigForRange(chartRange), type: 'work' };
  const rest = { ...chartConfigForRange(chartRange, breakDays, 'break'), type: 'break' };
  const meeting = { ...chartConfigForRange(chartRange, meetingDays, 'meeting'), type: 'meeting' };
  const series = [work, rest, meeting].filter((item) => visibleChartTypes.has(item.type));
  const hoverDetails = work.bins.map((_, index) => series.map((item) => item.hoverDetails[index][0]));
  renderChart(largeChart, 720, 300, series, true, work.labels, hoverDetails);
  chartTotal.textContent = series.reduce((sum, item) => sum + item.total, 0);
  chartTotal.setAttribute('aria-label', series.map((item) => `${item.total} ${({ work: 'work ticks', break: 'breaks', meeting: 'meetings' })[item.type]}`).join(', '));
  document.querySelector('#chart-total-detail').textContent = series.map((item) => `${item.total} ${({ work: 'work ticks', break: 'breaks', meeting: 'meetings' })[item.type]}`).join(' · ');
  largeChart.setAttribute('aria-label', `${series.map((item) => ({ work: 'Work ticks', break: 'Breaks', meeting: 'Meetings' })[item.type]).join(' and ')} by ${chartRange === 'today' || chartRange === 'previous' ? 'half hour' : 'day'}`);
  chartFilters.forEach((button) => {
    const active = visibleChartTypes.has(button.dataset.chartType);
    button.setAttribute('aria-pressed', String(active));
    button.disabled = active && visibleChartTypes.size === 1;
  });
  chartSubtitle.textContent = work.subtitle;
  chartRangeSelect.value = chartRange;
}

function renderChartHistory() {
  while (chartHistoryList.firstChild) {
    chartHistoryList.removeChild(chartHistoryList.firstChild);
  }

  const keys = new Set([...Object.keys(performanceDays), ...Object.keys(breakDays), ...Object.keys(meetingDays)]);
  keys.add(todayKey());
  const maxCount = Math.max(1, ...[...keys].map((key) => marksForDay(key).length + (breakDays[key] || []).length + (meetingDays[key] || []).length));

  [...keys]
    .sort((a, b) => b.localeCompare(a))
    .forEach((key) => {
      const row = document.createElement('div');
      row.className = 'chart-history-row';

      const date = document.createElement('time');
      date.dateTime = key;
      date.textContent = formatPerformanceDate(dateFromKey(key));

      const marks = marksForDay(key);
      const count = marks.length;
      const total = document.createElement('strong');
      const breaks = breakDays[key] || [];
      const meetings = meetingDays[key] || [];
      total.textContent = `${formatTickCount(count)} worked · ${breaks.length} ${breaks.length === 1 ? 'break' : 'breaks'} · ${meetings.length} ${meetings.length === 1 ? 'meeting' : 'meetings'}`;

      const times = document.createElement('span');
      times.className = 'chart-history-times';
      times.textContent = marks.length ? `Work: ${formatHistoryTimes(marks)}` : 'No work logged';
      if (breaks.length) {
        const breakTimes = document.createElement('span');
        breakTimes.className = 'chart-history-breaks';
        breakTimes.textContent = `Break: ${formatHistoryTimes(breaks)}`;
        times.appendChild(breakTimes);
      }

      if (meetings.length) {
        const meetingTimes = document.createElement('span');
        meetingTimes.className = 'chart-history-meetings';
        meetingTimes.textContent = `Meeting: ${formatHistoryTimes(meetings)}`;
        times.appendChild(meetingTimes);
      }

      if (document.body.dataset.layout === 'timeline') {
        const values = { work: count, meeting: meetings.length, break: breaks.length };
        const sum = values.work + values.meeting + values.break;
        row.appendChild(date);
        if (sum) {
          const bar = document.createElement('span');
          bar.className = 'history-breakdown';
          bar.style.width = `${sum / maxCount * 100}%`;
          bar.setAttribute('role', 'img');
          const description = `${count} work ${count === 1 ? 'tick' : 'ticks'}, ${meetings.length} ${meetings.length === 1 ? 'meeting' : 'meetings'}, ${breaks.length} ${breaks.length === 1 ? 'break' : 'breaks'}`;
          bar.setAttribute('aria-label', description);
          bar.title = description;
          for (const type of ['work', 'meeting', 'break']) {
            if (!values[type]) continue;
            const piece = document.createElement('span');
            piece.className = `history-breakdown-${type}`;
            piece.style.flexGrow = values[type];
            bar.appendChild(piece);
          }
          const barSlot = document.createElement('span');
          barSlot.className = 'history-breakdown-slot';
          barSlot.appendChild(bar);
          row.appendChild(barSlot);
          row.appendChild(times);
        }
      } else row.append(date, total, times);
      chartHistoryList.appendChild(row);
    });
}

function renderPerformance() {
  ensureTodayPerformanceMarks();
  const todayConfig = chartConfigForRange('today');
  renderActivityActions();
  renderHourlyContributionGrid();
  renderModalChart();
  renderChartHistory();
  const entryCount = entriesForDay(todayKey()).length;
  historyTotal.textContent = `${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`;
  if (sessionCountButton) {
    const countLabel = `${entryCount} ${entryCount === 1 ? 'session' : 'sessions'}`;
    sessionCountButton.textContent = countLabel;
    sessionCountButton.setAttribute('aria-label', `View analytics, ${countLabel} today`);
  }
  miniChartButton.setAttribute(
    'aria-label',
    `Open activity history, ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'} today, ${formatTickCount(todayConfig.total)} worked`,
  );
  performanceDate.dateTime = todayKey();
  performanceDate.textContent = formatPerformanceDate();
}

function updateChartHover(svg, event) {
  const meta = svg.__chartMeta;
  if (!meta || !meta.points.length) return;

  const rect = svg.getBoundingClientRect();
  const pointerX = ((event.clientX - rect.left) / rect.width) * meta.width;
  const scaleX = rect.width / meta.width;
  const scaleY = rect.height / meta.height;
  const screenRadius = meta.height > 100 ? 5 : 4;
  const dotRadiusX = scaleX > 0 ? screenRadius / scaleX : screenRadius;
  const dotRadiusY = scaleY > 0 ? screenRadius / scaleY : screenRadius;
  const nearest = meta.points.reduce((closest, point) => (
    Math.abs(point.x - pointerX) < Math.abs(closest.x - pointerX) ? point : closest
  ), meta.points[0]);
  const hoverGroup = svg.querySelector('.chart-hover');
  if (!hoverGroup) return;

  const labelLines = meta.hoverDetails[nearest.index] || [
    `${nearest.index} · ${formatTickCount(nearest.value)}`,
  ];
  const labelY = Math.max(12, nearest.y - (meta.height > 100 ? 14 : 8));
  const labelX = clamp(nearest.x + 10, 10, meta.width - 76);

  hoverGroup.classList.add('is-visible');
  hoverGroup.querySelector('.chart-hover-line').setAttribute('x1', nearest.x);
  hoverGroup.querySelector('.chart-hover-line').setAttribute('x2', nearest.x);
  meta.plotted.forEach((item) => {
    const point = item.points[nearest.index];
    const dot = hoverGroup.querySelector(`[data-series="${item.type}"]`);
    dot.setAttribute('cx', point.x);
    dot.setAttribute('cy', point.y);
    dot.setAttribute('rx', dotRadiusX);
    dot.setAttribute('ry', dotRadiusY);
  });

  const labelNode = hoverGroup.querySelector('.chart-hover-label');
  labelNode.setAttribute('x', labelX);
  labelNode.setAttribute('y', labelY);
  labelNode.setAttribute('text-anchor', 'start');
  labelNode.textContent = '';
  labelLines.forEach((line, index) => {
    const tspan = makeSvgElement('tspan', {
      x: labelX,
      dy: index === 0 ? 0 : '1.25em',
    });
    tspan.textContent = line;
    labelNode.appendChild(tspan);
  });
}

function hideChartHover(svg) {
  svg.querySelector('.chart-hover')?.classList.remove('is-visible');
}

function addPerformanceMark(type = 'work', time = Date.now()) {
  ensureTodayPerformanceMarks();
  achievements.refresh();
  if (type === 'break' || type === 'meeting') {
    const key = todayKey();
    const days = type === 'break' ? breakDays : meetingDays;
    days[key] = days[key] || [];
    days[key].push(time);
  } else {
    performanceMarks.push(time);
  }
  storePerformanceDays();
  renderPerformance();
  playSoundEffect('press');
  achievements.refresh();
}

function removePerformanceMark() {
  ensureTodayPerformanceMarks();
  const latest = entriesForDay(todayKey()).at(-1);
  if (!latest) return;
  if (latest.type === 'break') breakDays[todayKey()].pop();
  else if (latest.type === 'meeting') meetingDays[todayKey()].pop();
  else performanceMarks.pop();
  timelineView?.removeSession(latest.type, latest.time);
  storePerformanceDays();
  renderPerformance();
  playSoundEffect('whisper');
}

function openLoginModal() {
  window.clearTimeout(loginCloseTimer);
  const storedName = normalizeAccountName(readStoredValue(STORAGE_KEYS.localAccountName));
  loginName.value = storedName;
  loginModal.hidden = false;
  window.requestAnimationFrame(() => {
    loginModal.classList.add('is-open');
  });
  loginName.focus();
  loginName.select();
  playSoundEffect('bloom');
}

function closeLoginModal({ playDismissSound = true } = {}) {
  if (loginModal.hidden) return;

  loginModal.classList.remove('is-open');
  loginCloseTimer = window.setTimeout(() => {
    loginModal.hidden = true;
  }, LOGIN_MODAL_TRANSITION_MS);
  loginButton.focus();
  if (playDismissSound) {
    playSoundEffect('droplet');
  }
}

function createLocalAccount() {
  const name = normalizeAccountName(loginName.value);
  if (!name) return;

  storeValue(STORAGE_KEYS.localAccountName, name);
  updateLoginButton();
  closeLoginModal({ playDismissSound: false });
  playSoundEffect('success');
}

function openChartModal(event) {
  chartOpener = event?.currentTarget || miniChartButton;
  hideActivityPopover();
  window.clearTimeout(chartCloseTimer);
  renderModalChart();
  chartModal.hidden = false;
  sessionCountButton?.setAttribute('aria-expanded', 'true');
  window.requestAnimationFrame(() => {
    chartModal.classList.add('is-open');
  });
  chartClose.focus();
  playSoundEffect('bloom');
}

function closeChartModal() {
  if (chartModal.hidden) return;

  setChartRangeOpen(false);
  hideChartSegmentPopover();
  chartModal.classList.remove('is-open');
  sessionCountButton?.setAttribute('aria-expanded', 'false');
  chartCloseTimer = window.setTimeout(() => {
    chartModal.hidden = true;
  }, CHART_PANEL_TRANSITION_MS);
  chartOpener.focus();
  playSoundEffect('droplet');
}

function parseSpotifyInput(value) {
  const input = value.trim();
  if (!input) return null;

  if (input.startsWith('spotify:')) {
    const [, type, id] = input.split(':');
    return spotifyTypes.has(type) && id ? { type, id } : null;
  }

  try {
    const url = new URL(input);
    const host = url.hostname.replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (host !== 'open.spotify.com' || parts.length < 2) return null;

    let offset = parts[0] === 'embed' ? 1 : 0;
    if (parts[offset]?.startsWith('intl-')) {
      offset += 1;
    }

    const type = parts[offset];
    const id = parts[offset + 1];
    return spotifyTypes.has(type) && id ? { type, id } : null;
  } catch {
    return null;
  }
}

function spotifyEmbedSource({ type, id }) {
  return `https://open.spotify.com/embed/${type}/${id}?utm_source=generator`;
}

function loadSpotify(value) {
  const parsed = parseSpotifyInput(value);

  if (!parsed) {
    spotifyForm.classList.add('has-error');
    metroStatus.textContent = 'Invalid';
    playSoundEffect('error');
    return;
  }

  spotifyForm.classList.remove('has-error');
  currentSpotifyEmbedSrc = spotifyEmbedSource(parsed);
  spotifyFrame.src = currentSpotifyEmbedSrc;
  spotifyInput.value = `https://open.spotify.com/${parsed.type}/${parsed.id}`;
  metroStatus.textContent = 'Music';
  storeValue('focusway.spotify', spotifyInput.value);
  playSoundEffect('ready');
}

function stopSpotifyPlayback() {
  if (spotifyFrame.src !== 'about:blank') {
    spotifyFrame.src = 'about:blank';
  }
}

function setSoundMode(mode, { playFeedback = true } = {}) {
  soundMode = mode === 'music' ? 'music' : 'metronome';
  const isMusic = soundMode === 'music';

  soundModeButtons.forEach((button) => {
    const selected = button.dataset.soundMode === soundMode;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-selected', String(selected));
  });

  metronomePanel.hidden = isMusic;
  musicPanel.hidden = !isMusic;
  document.querySelector('#tempo-settings').hidden = isMusic;
  spotifyForm.hidden = !isMusic;
  metroPane.classList.toggle('is-music', isMusic);

  if (isMusic) {
    stopMetronome();
    spotifyFrame.src = currentSpotifyEmbedSrc;
    metroStatus.textContent = 'Music';
  } else {
    stopSpotifyPlayback();
    metroStatus.textContent = metroRunning ? 'Playing' : 'Silent';
  }

  storeValue('focusway.soundMode', soundMode);
  if (playFeedback) {
    playSoundEffect('toggle');
  }
}

function ensureAudioContext() {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}

function playTone(frequency = 960, duration = 0.035, volume = 0.045) {
  const context = ensureAudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;

  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + duration);
}

function renderBeat(index) {
  beatNodes.forEach((node, nodeIndex) => {
    node.classList.toggle('active', nodeIndex === index);
  });
}

function pulseMetronome() {
  renderBeat(currentBeat);
  playTone(
    currentBeat === 0 ? 1080 : 760,
    0.035,
    currentBeat === 0 ? METRONOME_DOWNBEAT_VOLUME : METRONOME_BEAT_VOLUME,
  );
  currentBeat = (currentBeat + 1) % beatNodes.length;
}

function startMetronome() {
  if (metroRunning) return;

  metroRunning = true;
  metroPane.classList.add('is-running');
  metroStatus.textContent = 'Playing';
  setToggleState(metroToggle, true, 'Pause metronome', 'Start metronome');
  pulseMetronome();
  metroTimer = window.setInterval(pulseMetronome, 60000 / parseInt(bpmInput.value, 10));
}

function stopMetronome(updateStatus = true) {
  window.clearInterval(metroTimer);
  metroTimer = null;
  metroRunning = false;
  metronomeStartedByTimer = false;
  metroPane.classList.remove('is-running');
  setToggleState(metroToggle, false, 'Pause metronome', 'Start metronome');

  if (updateStatus) {
    metroStatus.textContent = 'Silent';
  }
}

function toggleMetronome() {
  if (metroRunning) {
    stopMetronome();
    return;
  }

  startMetronome();
}

timerDisplay.addEventListener('focus', () => {
  stopTimer('Editing');
  editingTimer = true;
  timerDisplay.classList.add('is-editing');
  window.setTimeout(selectTimerText, 0);
});

timerDisplay.addEventListener('blur', commitTimerEdit);

timerDisplay.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    timerDisplay.blur();
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    editingTimer = false;
    timerDisplay.classList.remove('is-editing');
    updateTimerDisplay();
    timerDisplay.blur();
  }
});

timerDisplay.addEventListener('input', handleTimerInput);

presetButtons.forEach((button) => {
  button.addEventListener('click', () => {
    exitTimerEditMode();
    timerDisplay.blur();
    stopTimer('Ready');
    setTimerDuration(Number(button.dataset.presetMinutes) * 60);
    playSoundEffect('toggle');
  });
});

timerToggle.addEventListener('click', toggleTimer);
timerReset.addEventListener('click', () => {
  exitTimerEditMode();
  timerDisplay.blur();
  stopTimer('Ready');
  timerRemaining = timerDuration;
  updateTimerDisplay();
  updateTimerProgress();
  playSoundEffect('release');
});
timerMinus.addEventListener('click', () => nudgeTimerMinutes(-1));
timerPlus.addEventListener('click', () => nudgeTimerMinutes(1));

bpmInput.addEventListener('input', () => setBpm(bpmInput.value));
bpmSlider.addEventListener('input', () => setBpm(bpmSlider.value));
bpmMinus.addEventListener('click', () => setBpm(parseInt(bpmInput.value, 10) - 1));
bpmPlus.addEventListener('click', () => setBpm(parseInt(bpmInput.value, 10) + 1));
metroToggle.addEventListener('click', toggleMetronome);
logWorkButton.addEventListener('click', () => addPerformanceMark('work'));
logBreakButton.addEventListener('click', () => addPerformanceMark('break'));
logMeetingButton.addEventListener('click', () => addPerformanceMark('meeting'));
tallyRemove.addEventListener('click', removePerformanceMark);
loginButton.addEventListener('click', openLoginModal);
loginClose.addEventListener('click', closeLoginModal);
loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  createLocalAccount();
});
loginModal.addEventListener('click', (event) => {
  if (event.target === loginModal) {
    closeLoginModal();
  }
});
miniChartButton.addEventListener('click', (event) => {
  if (chartModal.hidden) openChartModal(event);
});
sessionCountButton?.addEventListener('click', openChartModal);
hourGrid.addEventListener('pointerover', (event) => {
  const cell = event.target.closest('.hour-cell');
  if (cell && event.pointerType !== 'touch') showActivityPopover(cell);
});
hourGrid.addEventListener('pointerout', (event) => {
  if (!event.relatedTarget?.closest?.('.hour-cell') && !activityPopover.contains(event.relatedTarget)) scheduleActivityPopoverClose();
});
hourGrid.addEventListener('focusin', (event) => {
  if (event.target.matches('.hour-cell')) showActivityPopover(event.target);
});
hourGrid.addEventListener('focusout', (event) => {
  if (!hourGrid.contains(event.relatedTarget)) hideActivityPopover();
});
activityPopover.addEventListener('pointerenter', () => window.clearTimeout(activityPopoverCloseTimer));
activityPopover.addEventListener('pointerleave', scheduleActivityPopoverClose);
document.addEventListener('scroll', (event) => {
  if (!activityPopover.contains(event.target)) hideActivityPopover();
}, true);
chartClose.addEventListener('click', closeChartModal);
chartModal.addEventListener('click', (event) => {
  if (event.target === chartModal) {
    closeChartModal();
  }
});

chartFilters.forEach((button) => button.addEventListener('click', () => {
  const type = button.dataset.chartType;
  if (visibleChartTypes.has(type)) {
    if (visibleChartTypes.size === 1) return;
    visibleChartTypes.delete(type);
  } else visibleChartTypes.add(type);
  renderModalChart();
}));

chartRangeSelect.addEventListener('change', () => {
  chartRange = chartRangeSelect.value;
  renderModalChart();
  playSoundEffect('page');
});

document.addEventListener('pointerdown', () => { chartRangeInput = 'pointer'; }, true);
document.addEventListener('keydown', () => { chartRangeInput = 'keyboard'; }, true);
chartRangeTrigger?.addEventListener('click', () => setChartRangeOpen(chartRangeOptions.inert));
chartRangeTrigger?.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    setChartRangeOpen(true);
  }
});
chartRangeOptions?.addEventListener('click', (event) => {
  const option = event.target.closest('[data-range]');
  if (!option) return;
  chartRangeSelect.value = option.dataset.range;
  chartRangeSelect.dispatchEvent(new Event('change'));
  setChartRangeOpen(false, true);
});
chartRangeOptions?.addEventListener('keydown', (event) => {
  const options = [...chartRangeOptions.querySelectorAll('[data-range]')];
  const index = options.indexOf(document.activeElement);
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    setChartRangeOpen(false, true);
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[next].focus();
  }
});
document.addEventListener('pointerdown', (event) => {
  if (chartRangeOptions && !event.target.closest('.chart-range-custom')) setChartRangeOpen(false);
});
chartRangeOptions?.addEventListener('focusout', (event) => {
  if (!event.currentTarget.parentElement.contains(event.relatedTarget)) setChartRangeOpen(false);
});

largeChart.addEventListener('pointerover', (event) => {
  if (event.pointerType !== 'touch' && event.target.matches('.chart-bar-segment')) showChartSegmentPopover(event.target);
});
largeChart.addEventListener('pointerout', (event) => {
  if (event.target.matches('.chart-bar-segment') && event.target !== event.relatedTarget) hideChartSegmentPopover();
});
largeChart.addEventListener('focusin', (event) => {
  if (event.target.matches('.chart-bar-segment')) showChartSegmentPopover(event.target);
});
largeChart.addEventListener('focusout', hideChartSegmentPopover);
chartModal.addEventListener('scroll', hideChartSegmentPopover, true);
largeChart.addEventListener('mousemove', (event) => updateChartHover(largeChart, event));
largeChart.addEventListener('mouseleave', () => hideChartHover(largeChart));

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideActivityPopover();
  if (event.key === 'Escape' && !loginModal.hidden) {
    closeLoginModal();
    return;
  }

  if (event.key === 'Escape' && !chartModal.hidden) {
    closeChartModal();
  }
});

function setSoundPopoverOpen(open) {
  soundPopover.hidden = !open;
  soundSticks.setAttribute('aria-expanded', String(open));
  soundSettingsTrigger.setAttribute('aria-expanded', String(open));
  if (open) soundPopover.querySelector('[aria-selected="true"]').focus();
}

soundSticks.addEventListener('click', () => setSoundPopoverOpen(soundPopover.hidden));
soundSettingsTrigger.addEventListener('click', () => setSoundPopoverOpen(soundPopover.hidden));
document.addEventListener('click', (event) => {
  if (!soundPopover.hidden && !metroPane.contains(event.target)) setSoundPopoverOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !soundPopover.hidden) {
    setSoundPopoverOpen(false);
    (soundMode === 'music' ? soundSettingsTrigger : soundSticks).focus();
    event.stopPropagation();
  }
});

soundModeButtons.forEach((button) => {
  button.addEventListener('click', () => setSoundMode(button.dataset.soundMode));
});

spotifyForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loadSpotify(spotifyInput.value);
});

window.addEventListener('resize', () => {
  hideActivityPopover();
  timerProgressWidth = 0;
  timerProgressHeight = 0;
  updateTimerProgress();
});

setTimerDuration(timerDuration);
setBpm(120);
updateLoginButton();

const storedSpotify = readStoredValue('focusway.spotify');
if (storedSpotify) {
  const parsed = parseSpotifyInput(storedSpotify);
  if (parsed) {
    currentSpotifyEmbedSrc = spotifyEmbedSource(parsed);
    spotifyFrame.src = currentSpotifyEmbedSrc;
    spotifyInput.value = storedSpotify;
  }
}

setSoundMode(readStoredValue('focusway.soundMode') || 'metronome', { playFeedback: false });
renderPerformance();

const achievements = createAchievements(() => performanceDays);

if (document.body.dataset.layout === 'timeline') {
  // Keep the existing timer, sound, local account, and logging behavior shared.
  timelineView = createTimelineView({
    onComplete: addPerformanceMark,
    onTypeChange: () => timerReset.click(),
  });
  updateTimeline();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && timerInterval) tickTimer();
  });
}
