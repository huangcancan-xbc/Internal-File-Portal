function pad(value) {
  return String(value).padStart(2, '0')
}

function localDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function presetRange(days, today = new Date()) {
  const start = new Date(today)
  const end = new Date(today)
  if (days === 'month') {
    start.setDate(1)
    end.setMonth(end.getMonth() + 1, 0)
  } else {
    start.setDate(start.getDate() - days + 1)
  }
  return { start: localDay(start) + ' 00:00', end: localDay(end) + ' 23:59' }
}

function utcMinute(value, fallback) {
  if (!value) return ''
  const local = value.length === 10 ? value + ' ' + fallback : value
  const date = new Date(local.replace(' ', 'T'))
  if (!Number.isFinite(date.getTime())) return null
  const normalized = localDay(date) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  if (local !== normalized) return null
  // Minute precision tells the API to include the entire final minute.
  return date.toISOString().slice(0, 16) + 'Z'
}

export function dateRange({ startTime, endTime }) {
  const start_date = utcMinute(startTime, '00:00')
  const end_date = utcMinute(endTime, '23:59')
  if (start_date === null || end_date === null) return { error: '请输入完整有效的日期或日期时间' }
  if (end_date && start_date > end_date) return { error: '起始时间不能晚于结束时间' }
  return { params: { start_date, end_date } }
}
