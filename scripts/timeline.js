import { readStoredValue, storeValue, todayKey } from './performance-store.js';

const STORAGE_KEY = 'focusway.timelineSessions';
const TYPES = { work: 'Work', break: 'Rest', meeting: 'Meeting' };
export const TIMELINE_UNIT_SECONDS = 150;
export const TIMELINE_UNIT_WIDTH = 46; // A 42 px pair plus 4 px of spacing.
// Bound off-screen geometry even for unusually long custom durations.
export const timelineSegmentWidth = (duration) => Math.max(0, Math.min(duration, 86400))
  / TIMELINE_UNIT_SECONDS * TIMELINE_UNIT_WIDTH;

// Use the deadline, rather than timer ticks, so throttled tabs catch up correctly.
export function timelineProgress(state, now = Date.now()) {
  if (state.duration <= 0) return 1;
  const remaining = state.running ? (state.endsAt - now) / 1000 : state.remaining;
  return Math.min(1, Math.max(0, 1 - remaining / state.duration));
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
  const note = document.querySelector('#timeline-note');
  const historyList = document.querySelector('#timeline-history');
  const typeButtons = [...document.querySelectorAll('[data-session-type]')];
  track.style.setProperty('--timeline-unit-width', `${TIMELINE_UNIT_WIDTH}px`);
  track.style.setProperty('--timeline-unit-gap', '4px');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let sessions = readTimelineSessions(readStoredValue(STORAGE_KEY));
  let selectedType = 'work';
  let active = null;
  let animation = null;
  let animationKey = '';
  let latestState;
  let day = todayKey();

  function segment(type, width) {
    const element = document.createElement('div');
    element.className = 'timeline-segment';
    element.dataset.type = type;
    element.style.width = `${width}px`;
    if (type === 'meeting') {
      for (let i = 0; i < Math.ceil(width / TIMELINE_UNIT_WIDTH); i += 1) {
        const image = document.createElement('img');
        image.src = './assets/timeline/meeting.svg';
        image.alt = '';
        element.append(image);
      }
    } else if (type === 'break') {
      for (let i = 0; i < Math.ceil(width / TIMELINE_UNIT_WIDTH); i += 1) {
        const column = document.createElement('span');
        column.className = 'timeline-rest-column';
        element.append(column);
      }
    }
    return element;
  }

  function todaySessions() {
    return sessions.filter((session) => todayKey(new Date(session.completedAt)) === day);
  }

  function render() {
    animation?.cancel();
    animation = null;
    animationKey = '';
    track.replaceChildren();
    historyList.replaceChildren();
    const history = todaySessions();
    if (!history.length && !active) {
      note.textContent = '';
      track.style.transform = 'translateX(0px)';
      return;
    }
    for (const session of history.slice(-50)) {
      track.append(segment(session.type, timelineSegmentWidth(session.duration)));
      const item = document.createElement('li');
      item.textContent = `${TYPES[session.type]}, ${Math.round(session.duration / 60 * 10) / 10} minutes, completed at ${new Date(session.completedAt).toLocaleTimeString()}`;
      historyList.append(item);
    }
    if (active) track.append(segment(active.type, timelineSegmentWidth(active.duration)));
    track.style.transform = 'translateX(0px)';
  }

  function update(state) {
    latestState = state;
    if (day !== todayKey()) {
      day = todayKey();
      render();
    }
    if (state.status === 'Ready' && active) {
      active = null;
      render();
    }
    if (state.running && !active) {
      active = { type: selectedType, duration: state.duration };
      render();
    }
    if (state.status === 'Done' && active) {
      const completed = { ...active, completedAt: state.endsAt };
      sessions = [...sessions, completed].slice(-1000);
      storeValue(STORAGE_KEY, JSON.stringify(sessions));
      active = null;
      render();
      onComplete(completed.type, completed.completedAt);
    }
    typeButtons.forEach((button) => { button.disabled = state.running; });
    if (active) {
      const width = timelineSegmentWidth(active.duration);
      const progress = timelineProgress(state);
      const offset = width * (1 - progress);
      const key = `${state.running}:${state.endsAt}:${state.duration}:${reduceMotion.matches}`;
      if (!state.running || reduceMotion.matches || key !== animationKey) {
        animation?.cancel();
        animation = null;
        track.style.transform = `translateX(${offset}px)`;
        if (state.running && !reduceMotion.matches && progress < 1) {
          // Constant-speed progress runs on the compositor, without per-frame JS.
          animation = track.animate([
            { transform: `translateX(${offset}px)` },
            { transform: 'translateX(0px)' },
          ], { duration: Math.max(0, state.endsAt - Date.now()), easing: 'linear', fill: 'forwards' });
        }
        animationKey = key;
      }
      note.textContent = `${TYPES[active.type]} · ${state.running ? 'recording' : 'paused'}`;
    } else if (todaySessions().length) {
      note.textContent = state.status === 'Done' ? 'Session complete. Choose your next activity.' : 'Choose a duration and activity, then press Play.';
    }
  }

  for (const button of typeButtons) {
    button.addEventListener('click', () => {
      if (latestState?.running) return;
      if (selectedType === button.dataset.sessionType) return;
      if (active) onTypeChange();
      selectedType = button.dataset.sessionType;
      typeButtons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    });
  }
  reduceMotion.addEventListener('change', () => { if (latestState) update(latestState); });
  render();
  function removeSession(type, completedAt) {
    const index = sessions.findLastIndex((session) => session.type === type && session.completedAt === completedAt);
    if (index < 0) return;
    sessions.splice(index, 1);
    storeValue(STORAGE_KEY, JSON.stringify(sessions));
    render();
    if (latestState) update(latestState);
  }
  return { update, removeSession };
}
