import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateTimelineSessions } from '../scripts/timeline-chart.js';

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const now = new Date(2026, 11, 3, 15);

test('splits session time across hourly bins and stacks activities', () => {
  const sessions = [
    { type: 'work', startedAt: at(3, 9, 30), completedAt: at(3, 10, 30), duration: 3600 },
    { type: 'meeting', startedAt: at(3, 10, 30), completedAt: at(3, 11), duration: 1800 },
    { type: 'break', startedAt: at(3, 10, 45), completedAt: at(3, 11), duration: 900 },
  ];
  const { bins, hourly, sample } = aggregateTimelineSessions(sessions, 'today', now);
  assert.equal(hourly, true);
  assert.equal(sample, false);
  assert.deepEqual(bins[9], { work: 1800, meeting: 0, break: 0 });
  assert.deepEqual(bins[10], { work: 1800, meeting: 1800, break: 900 });
});

test('prorates paused sessions and splits across days for multi-day ranges', () => {
  const session = { type: 'work', startedAt: at(2, 23), completedAt: at(3, 1), duration: 3600 };
  const { bins } = aggregateTimelineSessions([session], 'last5', now);
  assert.equal(bins[3].work, 1800);
  assert.equal(bins[4].work, 1800);
});

test('shows samples only when the selected range has no real sessions', () => {
  const sample = { type: 'meeting', startedAt: at(3, 9), completedAt: at(3, 10), duration: 3600, sample: true };
  const real = { type: 'break', startedAt: at(3, 10), completedAt: at(3, 10, 10), duration: 600 };
  assert.equal(aggregateTimelineSessions([sample], 'today', now).sample, true);
  const actual = aggregateTimelineSessions([sample, real], 'today', now);
  assert.equal(actual.sample, false);
  assert.equal(actual.bins[9].meeting, 0);
  assert.equal(actual.bins[10].break, 600);
  assert.equal(aggregateTimelineSessions([sample, real], 'previous', now).sample, false);
});

test('estimates older sessions without recorded starts from their duration', () => {
  const session = { type: 'work', completedAt: at(3, 12), duration: 1800 };
  assert.equal(aggregateTimelineSessions([session], 'today', now).bins[11].work, 1800);
});
