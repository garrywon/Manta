import { identify } from '../src/regions.mjs'

export const currentIntervals = [1,2,3,5,10,15,30,60,120,180,300]
export const defaults = {region:[], excludedSubscriptions:[], interval:180, currentInterval:10, tolerance:30, target:'http'}
// Store opt-outs by stable subscription ID so refreshes preserve the selection
// and newly added subscriptions participate by default.
export function validExclusions(ids) {
  return Array.isArray(ids) && new Set(ids).size===ids.length &&
    ids.every(id=>typeof id==='string' && id.length>0 && id.length<=64)
}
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
  return (value?.excludedSubscriptions===undefined || validExclusions(value.excludedSubscriptions)) &&
    codes.length <= 300 && new Set(codes).size === codes.length &&
    codes.every(code => typeof code === 'string' && /^[a-z]{2}$/.test(code)) &&
    [30,60,180,300,600,900].includes(value.interval) &&
    (value.currentInterval === undefined || currentIntervals.includes(value.currentInterval)) &&
    toleranceOptions.includes(value.tolerance) &&
    ['http','https','google','cloudflare'].includes(value.target)
}
export function usable(plan, now = Date.now()) {
  const usage = plan.usage || {}
  return !(usage.expiresAt && usage.expiresAt <= now) && !(usage.total > 0 && usage.used >= usage.total)
}
export function includedPlans(plans, excludedSubscriptions = [], now = Date.now()) {
  const excluded = new Set(excludedSubscriptions)
  return plans.filter(p=>!excluded.has(p.id) && usable(p,now) && p.nodes.some(n=>n.key))
}
export function aggregate(plans, region = '', now = Date.now(), excludedSubscriptions = []) {
  const codes = new Set(regionCodes(region))
  return includedPlans(plans,excludedSubscriptions,now).flatMap(p =>
    p.nodes.filter(n => n.key && (!codes.size || codes.has(identify(n.name)?.code)))
      .map(n => ({ ...n, source:p.name, subscriptionId:p.id })))
}
