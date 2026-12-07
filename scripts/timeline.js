import { readStoredValue, storeValue, todayKey } from './performance-store.js';

const STORAGE_KEY = 'focusway.timelineSessions';
const TYPES = { work: 'Work', break: 'Rest', meeting: 'Meeting' };
export const TIMELINE_UNIT_SECONDS = 120;
export const TIMELINE_UNIT_WIDTH = 34; // A 30 px column plus 4 px of spacing.
// Bound off-screen geometry even for unusually long custom durations.
export const timelineSegmentWidth = (duration) => Math.max(0, Math.min(duration, 86400))
  / TIMELINE_UNIT_SECONDS * TIMELINE_UNIT_WIDTH;

// Use the deadline, rather than timer ticks, so throttled tabs catch up correctly.
export function timelineProgress(state, now = Date.now()) {
  if (state.duration <= 0) return 1;
  const remaining = state.running ? (state.endsAt - now) / 1000 : state.remaining;
  return Math.min(1, Math.max(0, 1 - remaining / state.duration));
}

export function finishPartialSession(active, state, completedAt = Date.now()) {
  const duration = active.duration * timelineProgress(state, completedAt);
  return duration > 0 ? { ...active, duration, completedAt } : null;
}

export function readTimelineSessions(value) {
  try {
    const sessions = JSON.parse(value);
    return Array.isArray(sessions) ? sessions.filter((session) => (
      session && Object.hasOwn(TYPES, session.type)
      && Number.isFinite(session.duration) && session.duration > 0
      && Number.isFinite(session.completedAt)
    )).slice(-1000) : [];
  } catch {
    return [];
  }
}

export function createTimelineView({ onComplete, onTypeChange }) {
  const track = document.querySelector('#timeline-track');
  const viewport = track.parentElement;
  const marker = document.querySelector('.timeline-marker');
  const markerLabel = document.querySelector('#timeline-marker-label');
  const tooltip = document.querySelector('#timeline-tooltip');
  const note = document.querySelector('#timeline-note');
  const historyList = document.querySelector('#timeline-history');
  const typeButtons = [...document.querySelectorAll('[data-session-type]')];
  track.style.setProperty('--timeline-unit-width', `${TIMELINE_UNIT_WIDTH}px`);
  track.style.setProperty('--timeline-unit-gap', '4px');
  let sessions = readTimelineSessions(readStoredValue(STORAGE_KEY));
  let selectedType = 'work';
  let active = null;
  let pausedAt = null;
  let activeElement = null;
  let latestState;
  let day = todayKey();
  let following = true;
  let keyboardScrolling = false;

  const time = (timestamp) => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  function description(session, ongoing = false) {
    // Older saved sessions predate startedAt; their duration provides an estimate.
    const start = Number.isFinite(session.startedAt) ? session.startedAt : session.completedAt - session.duration * 1000;
    return `${TYPES[session.type]}${session.sample ? ' · Sample' : ''}\nStarted: ${time(start)}\nEnded: ${ongoing ? (latestState?.running ? 'In progress' : 'Paused') : time(session.completedAt)}`;
  }

  function segment(session, width, ongoing = false) {
    const element = document.createElement('div');
    element.className = 'timeline-segment';
    element.dataset.type = session.type;
    element.style.width = `${width}px`;
    element.tabIndex = 0;
    element.setAttribute('aria-describedby', 'timeline-tooltip');
    element.setAttribute('aria-label', description(session, ongoing).replaceAll('\n', ', '));
    element._timelineSession = session;
    element._timelineOngoing = ongoing;
    const content = document.createElement('div');
    content.className = 'timeline-segment-content';
    element.append(content);
    if (session.type === 'meeting' || session.type === 'break') {
      const count = Math.ceil(timelineSegmentWidth(session.duration) / TIMELINE_UNIT_WIDTH);
      for (let i = 0; i < count; i += 1) {
        const column = document.createElement('span');
        column.className = session.type === 'meeting' ? 'timeline-meeting-column' : 'timeline-rest-column';
        if (session.type === 'meeting') {
          for (let j = 0; j < 3; j += 1) column.append(document.createElement('span'));
        }
        content.append(column);
      }
    }
    return element;
  }

  function todaySessions() {
    return sessions.filter((session) => todayKey(new Date(session.completedAt)) === day);
  }

  function setMarkerLabel(label) {
    if (markerLabel.textContent === label) return;
    markerLabel.textContent = label;
    if (!keyboardScrolling && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      markerLabel.getAnimations().forEach((animation) => animation.cancel());
      markerLabel.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 150, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    }
  }

  function updateMarker() {
    if (following) {
      setMarkerLabel('Now');
      return;
    }
    const x = marker.getBoundingClientRect().left;
    const segments = [...track.children];
    const underMarker = segments.find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.left <= x && rect.right > x;
    });
    setMarkerLabel(underMarker ? TYPES[underMarker.dataset.type] : 'Timeline');
  }

  function scrollToPresent() {
    viewport.scrollLeft = viewport.scrollWidth;
    updateMarker();
  }

  function render() {
    tooltip.hidden = true;
    track.replaceChildren();
    historyList.replaceChildren();
    activeElement = null;
    const history = todaySessions();
    for (const session of history) {
      track.append(segment(session, timelineSegmentWidth(session.duration)));
      const item = document.createElement('li');
      item.textContent = description(session).replaceAll('\n', ', ');
      historyList.append(item);
    }
    if (active) {
      activeElement = segment(active, timelineSegmentWidth(active.duration) * timelineProgress(latestState), true);
      track.append(activeElement);
    }
    if (following) scrollToPresent();
    else updateMarker();
    if (!history.length && !active) note.textContent = '';
  }

  function update(state) {
    latestState = state;
    if (day !== todayKey()) {
      day = todayKey();
      render();
    }
    if (state.status === 'Ready' && active) {
      const completed = finishPartialSession(active, state, pausedAt ?? Date.now());
      if (completed) {
        sessions = [...sessions, completed].slice(-1000);
        storeValue(STORAGE_KEY, JSON.stringify(sessions));
        onComplete(completed.type, completed.completedAt);
      }
      active = null;
      pausedAt = null;
      render();
    }
    if (state.running && !active) {
      active = { type: selectedType, duration: state.duration, startedAt: Date.now() };
      render();
    }
    if (active && state.running) pausedAt = null;
    else if (active && state.status !== 'Done' && pausedAt === null) pausedAt = Date.now();
    if (state.status === 'Done' && active) {
      const completed = { ...active, completedAt: state.endsAt };
      sessions = [...sessions, completed].slice(-1000);
      storeValue(STORAGE_KEY, JSON.stringify(sessions));
      active = null;
      pausedAt = null;
      render();
      onComplete(completed.type, completed.completedAt);
    }
    typeButtons.forEach((button) => { button.disabled = state.running; });
    if (active && activeElement) {
      activeElement.style.width = `${timelineSegmentWidth(active.duration) * timelineProgress(state)}px`;
      activeElement.setAttribute('aria-label', description(active, true).replaceAll('\n', ', '));
      if (following) scrollToPresent();
      else updateMarker();
      note.textContent = `${TYPES[active.type]} · ${state.running ? 'recording' : 'paused'}`;
    } else if (todaySessions().length) {
      note.textContent = state.status === 'Done' ? 'Session complete. Choose your next activity.' : 'Choose a duration and activity, then press Play.';
    }
  }

  function showTooltip(element) {
    if (!element?._timelineSession) return;
    tooltip.textContent = description(element._timelineSession, element._timelineOngoing);
    tooltip.hidden = false;
    const rect = element.getBoundingClientRect();
    const tip = tooltip.getBoundingClientRect();
    tooltip.style.left = `${Math.max(8, Math.min(window.innerWidth - tip.width - 8, rect.left + rect.width / 2 - tip.width / 2))}px`;
    tooltip.style.top = `${Math.max(8, rect.top - tip.height - 8)}px`;
  }
  track.addEventListener('pointerover', (event) => showTooltip(event.target.closest('.timeline-segment')));
  track.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget?.closest?.('.timeline-segment') || event.target.closest('.timeline-segment') !== event.relatedTarget.closest('.timeline-segment')) tooltip.hidden = true;
  });
  track.addEventListener('focusin', (event) => showTooltip(event.target.closest('.timeline-segment')));
  track.addEventListener('focusout', () => { tooltip.hidden = true; });
  viewport.addEventListener('keydown', (event) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) keyboardScrolling = true;
  });
  document.addEventListener('keyup', () => { keyboardScrolling = false; });
  viewport.addEventListener('scroll', () => {
    following = viewport.scrollWidth - viewport.clientWidth - viewport.scrollLeft <= 2;
    const focused = document.activeElement;
    if (focused?.classList.contains('timeline-segment')) showTooltip(focused);
    else tooltip.hidden = true;
    updateMarker();
  });
  viewport.addEventListener('wheel', (event) => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const before = viewport.scrollLeft;
    viewport.scrollLeft += event.deltaY;
    if (viewport.scrollLeft !== before) event.preventDefault();
  }, { passive: false });
  window.addEventListener('resize', () => { if (following) scrollToPresent(); else updateMarker(); });

  for (const button of typeButtons) {
    button.addEventListener('click', () => {
      if (latestState?.running || selectedType === button.dataset.sessionType) return;
      if (active) onTypeChange();
      selectedType = button.dataset.sessionType;
      typeButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    });
  }
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], dialog')) return;
    if (document.querySelector('.login-modal:not([hidden]), .chart-modal:not([hidden]), dialog[open]')) return;
    const index = Number(event.key) - 1;
    if (!['1', '2', '3'].includes(event.key) || !typeButtons[index] || typeButtons[index].disabled) return;
    event.preventDefault();
    typeButtons[index].click();
  });
  render();
  function removeSession(type, completedAt) {
    const index = sessions.findLastIndex((session) => session.type === type && session.completedAt === completedAt);
    if (index < 0) return;
    sessions.splice(index, 1);
    storeValue(STORAGE_KEY, JSON.stringify(sessions));
    render();
    if (latestState) update(latestState);
  }
  return { update, removeSession, getSelectedType: () => selectedType };
}
