export function formatBytes(value) {
  if (value == null) return '未提供'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const unit = Math.min(units.length - 1, Math.floor(Math.log2(Math.max(value, 1)) / 10))
  return Number((value / 1024 ** unit).toFixed(2)) + ' ' + units[unit]
}
