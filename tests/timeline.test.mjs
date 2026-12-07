import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIMELINE_UNIT_SECONDS,
  TIMELINE_UNIT_WIDTH,
  timelineSegmentWidth,
  timelineProgress,
  readTimelineSessions,
  finishPartialSession,
} from '../scripts/timeline.js';

test('each column represents two minutes', () => {
  assert.equal(TIMELINE_UNIT_SECONDS, 2 * 60);
  assert.equal(timelineSegmentWidth(120), TIMELINE_UNIT_WIDTH);
  assert.equal(timelineSegmentWidth(15 * 60), 7.5 * TIMELINE_UNIT_WIDTH);
  assert.equal(timelineSegmentWidth(30 * 60), 15 * TIMELINE_UNIT_WIDTH);
});

test('ending an unfinished session preserves only elapsed time', () => {
  const active = { type: 'work', duration: 1800, startedAt: 1000 };
  const paused = { duration: 1800, remaining: 180, running: false };
  assert.deepEqual(finishPartialSession(active, paused, 1621000), {
    ...active, duration: 1620, completedAt: 1621000,
  });
  assert.equal(finishPartialSession(active, { ...paused, remaining: 1800 }, 1000), null);
});

test('custom durations and elapsed progress use the same proportional time scale', () => {
  assert.equal(timelineSegmentWidth(60), TIMELINE_UNIT_WIDTH / 2);
  assert.equal(timelineSegmentWidth(0), 0);
  const duration = 30 * 60;
  const progress = timelineProgress({ duration, remaining: 15 * 60, running: false });
  assert.equal(timelineSegmentWidth(duration) * progress, timelineSegmentWidth(15 * 60));
});

test('timeline follows the deadline even when timer ticks are delayed', () => {
  const state = { duration: 1800, remaining: 1800, endsAt: 1800000, running: true };
  assert.equal(timelineProgress(state, 0), 0);
  assert.equal(timelineProgress(state, 900000), 0.5);
  assert.equal(timelineProgress(state, 1800000), 1);
  assert.equal(timelineProgress(state, 2400000), 1);
});

test('paused timeline stays fixed regardless of wall-clock time', () => {
  const state = { duration: 10, remaining: 7.5, endsAt: 10000, running: false };
  assert.equal(timelineProgress(state, 2500), 0.25);
  assert.equal(timelineProgress(state, 1000000), 0.25);
  assert.equal(timelineProgress({ ...state, running: true, endsAt: 1007500 }, 1000000), 0.25);
});

test('zero duration and overdue deadlines cannot overshoot the timeline', () => {
  assert.equal(timelineProgress({ duration: 0, remaining: 0, running: false }), 1);
  assert.equal(timelineProgress({ duration: 10, remaining: 12, running: false }), 0);
  assert.equal(timelineProgress({ duration: 10, remaining: -2, running: false }), 1);
});

test('saved sessions restore all activity types and reject corrupt records', () => {
  const valid = ['work', 'break', 'meeting'].map(type => ({ type, duration: 300, completedAt: 1800000 }));
  assert.deepEqual(readTimelineSessions(JSON.stringify([...valid, null, {}, { type: 'work', duration: -1, completedAt: 1 }, { type: 'toString', duration: 1, completedAt: 1 } ])), valid);
  for (const value of ['broken', '{}', 'null', null]) assert.deepEqual(readTimelineSessions(value), []);
});
