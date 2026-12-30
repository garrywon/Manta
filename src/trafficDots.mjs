const historyWindow = 600000

// Only rate samples survive a stopped core. No connections or live counters
// are retained, and a new session never interpolates over a pause.
export function advanceChart(previous, snapshot, time) {
  const history = snapshot?.history || []
  const first = history[0]?.time ?? Infinity
  // Live snapshots already contain the entire current session.
  const past = !snapshot || previous?.paused ? previous?.history : previous?.past
  const earlier = past?.filter(p=>p.time < first && time-p.time <= historyWindow) || []
  if (!snapshot) return earlier.length ? {paused:true,time,history:earlier} : null
  if (!earlier.length) return snapshot
  return {...snapshot, past:earlier, history:earlier.concat(history.length
    ? [{...history[0],breakBefore:true},...history.slice(1)] : [])}
}

// Anchor columns to time, so a new sample never shifts the grid relative to older peaks.
export function trafficColumns(stats, duration, count) {
  const step = duration / count
  const samples = stats?.history?.filter(p => stats.time - p.time <= duration) || []
  const columns = new Map()
  let peak = 0
  let previous
  for (const p of samples) {
    peak = Math.max(peak, p.down, p.up)
    const index = Math.floor(p.time / step)
    const column = columns.get(index)
    if (column) {
      // Preserve short bursts even when several seconds share one dot.
      column.down = Math.max(column.down, p.down)
      column.up = Math.max(column.up, p.up)
    } else {
      columns.set(index, {down:p.down, up:p.up})
    }
    // Interpolate sparse columns, but leave outages longer than a lightweight poll blank.
    if (previous && !p.breakBefore && p.time - previous.time <= 5500) {
      const start = Math.floor(previous.time / step)
      for (let i = start + 1; i < index; i++) {
        const t = (i - start) / (index - start)
        columns.set(i, {
          down:previous.down + (p.down - previous.down) * t,
          up:previous.up + (p.up - previous.up) * t
        })
      }
    }
    previous = p
  }
  return {columns, samples, peak, step}
}

// Interpolate rendered heights, including old columns rescaled by a new peak.
export function trafficLevels({columns, peak}, previous, progress = 1) {
  const levels = new Map()
  for (const [index, column] of columns) {
    const from = previous?.get(index)
    const level = key => {
      const target = peak ? (column[key] / peak) ** .75 : 0
      return (from?.[key] || 0) * (1-progress) + target * progress
    }
    levels.set(index, {up:level('up'), down:level('down')})
  }
  return levels
}

export function nearestSample(samples, time, step) {
  let nearest = null
  let distance = Math.max(2750, step)
  for (const sample of samples) {
    const delta = Math.abs(time - sample.time)
    if (delta <= distance) {
      distance = delta
      nearest = sample
    }
  }
  return nearest
}
