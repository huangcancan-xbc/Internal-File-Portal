import test from 'node:test'
import assert from 'node:assert/strict'
import { dateRange, presetRange } from '../src/utils/dateRange.js'

test('presets cover complete local days, month boundaries and leap years', () => {
  const today = new Date(2024, 1, 29, 16, 23)
  assert.deepEqual(presetRange(1, today), { start: '2024-02-29 00:00', end: '2024-02-29 23:59' })
  assert.deepEqual(presetRange('month', today), { start: '2024-02-01 00:00', end: '2024-02-29 23:59' })
  assert.equal(presetRange(7, today).start, '2024-02-23 00:00')
  assert.equal(presetRange(30, today).start, '2024-01-31 00:00')
})

test('local inputs are sent as UTC, retaining minute precision', () => {
  const range = dateRange({ startTime: '2026-09-15 16:23', endTime: '2026-09-15' })
  assert.equal(Date.parse(range.params.start_date), new Date(2026, 8, 15, 16, 23).getTime())
  assert.equal(Date.parse(range.params.end_date), new Date(2026, 8, 15, 23, 59).getTime())
  assert.match(range.params.end_date, /T\d\d:\d\dZ$/)
  assert.deepEqual(dateRange({}).params, { start_date: '', end_date: '' })
})

test('invalid, partial and inverted inputs suppress queries', () => {
  for (const startTime of ['2026-02-29', '2026-09', '2026-09-15 00-00', '2026-09-16']) {
    assert.ok(dateRange({ startTime, endTime: '2026-09-15' }).error)
  }
})
