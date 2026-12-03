import { addDays, todayKey } from './performance-store.js';

const TYPES = ['work', 'meeting', 'break'];

// Allocate recorded duration across the wall-clock span. Paused sessions retain
// their total duration; their distribution across hours is necessarily estimated.
export function aggregateTimelineSessions(sessions, range, now = new Date()) {
  const dayCount = range === 'last30' ? 30 : range === 'last5' ? 5 : 1;
  const endDay = range === 'previous' ? addDays(now, -1) : now;
  const days = Array.from({ length: dayCount }, (_, index) => addDays(endDay, index - dayCount + 1));
  const keys = days.map(todayKey);
  const hourly = dayCount === 1;
  const empty = () => ({ work: 0, meeting: 0, break: 0 });
  const build = (sample) => {
    const bins = Array.from({ length: hourly ? 24 : dayCount }, empty);
    for (const session of sessions) {
      if (Boolean(session.sample) !== sample || !TYPES.includes(session.type)) continue;
      const end = session.completedAt;
      const start = Number.isFinite(session.startedAt) ? session.startedAt : end - session.duration * 1000;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !Number.isFinite(session.duration) || session.duration <= 0) continue;
      const first = new Date(days[0].getFullYear(), days[0].getMonth(), days[0].getDate()).getTime();
      const last = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() + 1).getTime();
      let cursor = Math.max(start, first);
      const limit = Math.min(end, last);
      const rate = session.duration / ((end - start) / 1000);
      while (cursor < limit) {
        const date = new Date(cursor);
        // Advancing to the next absolute hour preserves repeated daylight-saving hours.
        const next = Math.min(limit, cursor + (60 - date.getMinutes()) * 60000 - date.getSeconds() * 1000 - date.getMilliseconds());
        const index = hourly ? date.getHours() : keys.indexOf(todayKey(date));
        if (index >= 0) bins[index][session.type] += (next - cursor) / 1000 * rate;
        cursor = next;
      }
    }
    return bins;
  };
  let bins = build(false);
  const hasData = (values) => values.some((bin) => TYPES.some((type) => bin[type] > 0));
  const sample = !hasData(bins) && hasData(build(true));
  if (sample) bins = build(true);
  return { bins, days, hourly, sample };
}
