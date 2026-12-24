import { identify } from '../src/regions.mjs'

export const defaults = {region:[], interval:180, tolerance:30, target:'http'}
// Earlier releases stored one code, or an empty string for all regions.
export const regionCodes = value => Array.isArray(value) ? value : value === '' ? [] : [value]
export function regionLabel(codes, nodes) {
  if (!codes.length) return '全部地区'
  const labels = codes.slice(0,2).map(code => nodes.find(n=>n.region?.code===code)?.region.label || code.toUpperCase())
  return labels.join('、') + (codes.length > 2 ? '等 ' + codes.length + ' 个地区' : '')
}
export const toleranceOptions = [0,10,20,30,50,75,100,150,200,250,300,400,500,750,1000,1500,2000,3000,5000]
export function validStrategy(value) {
  const codes = regionCodes(value?.region)
  return codes.length <= 300 && new Set(codes).size === codes.length &&
    codes.every(code => typeof code === 'string' && /^[a-z]{2}$/.test(code)) &&
    [30,60,180,300,600,900].includes(value.interval) &&
    toleranceOptions.includes(value.tolerance) &&
    ['http','https','google','cloudflare'].includes(value.target)
}
export function usable(plan, now = Date.now()) {
  const usage = plan.usage || {}
  return !(usage.expiresAt && usage.expiresAt <= now) && !(usage.total > 0 && usage.used >= usage.total)
}
export function aggregate(plans, region = '', now = Date.now()) {
  const codes = new Set(regionCodes(region))
  return plans.filter(p => usable(p,now)).flatMap(p =>
    p.nodes.filter(n => n.key && (!codes.size || codes.has(identify(n.name)?.code)))
      .map(n => ({ ...n, source:p.name, subscriptionId:p.id })))
}
