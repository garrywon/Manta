import countries from 'flag-icons/country.json' with { type: 'json' }

const display = new Intl.DisplayNames(['zh-CN'], { type: 'region', style: 'short' })
const regions = new Map()
const aliases = {
  hk: '香港|港岛|港島|Hong Kong|HKG', tw: '台湾|臺灣|台灣|台北|臺北|高雄|Taipei|TPE',
  mo: '澳门|澳門|Macao', jp: '东京|東京|大阪|名古屋|Osaka|NRT|HND|JPN',
  kr: '韩国|韓國|首尔|首爾|Seoul|Korea|ICN', sg: '新加坡|狮城|獅城|SIN|SGP',
  us: '美国|美國|洛杉矶|洛杉磯|纽约|紐約|硅谷|西雅图|旧金山|芝加哥|圣何塞|United States|USA|Los Angeles|Seattle|San Jose|San Francisco|New York|LAX|SJC|SFO',
  gb: '英国|英國|伦敦|倫敦|曼彻斯特|Britain|UK|LHR', de: '德国|德國|法兰克福|Frankfurt|FRA',
  fr:'法国|法國|巴黎', ca:'加拿大|多伦多|温哥华|Toronto|Vancouver', au:'悉尼|雪梨|墨尔本|Sydney|Melbourne',
  nl:'荷兰|荷蘭|阿姆斯特丹|Amsterdam', ru:'俄罗斯|俄羅斯|莫斯科', tr:'土耳其|伊斯坦布尔|Turkey|Istanbul',
  my:'马来西亚|馬來西亞|吉隆坡', vn:'越南|胡志明', th:'泰国|泰國|曼谷', ph:'菲律宾|菲律賓|马尼拉',
  in:'印度|孟买|Mumbai', id:'印尼|雅加达', br:'巴西|圣保罗', ae:'阿联酋|迪拜|Dubai', ch:'瑞士|苏黎世|Zurich',
  cn:'中国大陆|中國大陸|北京|上海|广州|深圳', nz:'新西兰|紐西蘭|奥克兰', za:'南非|约翰内斯堡'
}
const names = new Map()
for (const { code, name, capital, iso } of countries) {
  if (!iso) continue
  const label = ({hk:'香港', mo:'澳门', tw:'中国台湾'})[code] || display.of(code.toUpperCase())
  regions.set(code, { code, label })
  for (const alias of [label, name, capital, ...(aliases[code] || '').split('|')]) {
    if (alias && alias.length > 1) names.set(alias.toLowerCase(), code)
  }
}
const escaped = Array.from(names.keys()).sort((a,b) => b.length-a.length)
  .map(s => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
const chinese = new RegExp('(' + escaped.filter(s => /\p{Script=Han}/u.test(s)).join('|') + ')', 'u')
const named = new RegExp('(?<![a-z])(' + escaped.filter(s => !/\p{Script=Han}/u.test(s)).join('|') + ')(?![a-z])', 'iu')
const flag = /[\u{1F1E6}-\u{1F1FF}]{2}/u
export function identify(name) {
  const pair = name.match(flag)?.[0]
  if (pair) {
    const code = Array.from(pair, c => String.fromCharCode(c.codePointAt(0) - 0x1f1e6 + 97)).join('')
    if (regions.has(code)) return regions.get(code)
  }
  const match = name.match(chinese) || name.match(named)
  if (match) return regions.get(names.get(match[1].toLowerCase()))
  const code = name.match(/(?:^|[^a-z])([a-z]{2})(?![a-z])/i)?.[1].toLowerCase()
  if (code) return regions.get(code)
}

// Format only the displayed text, keeping subscription names and node keys intact.
export function nodeLabel(name = '') {
  return name.replaceAll('🇹🇼', '🇨🇳').replace(/(?:中[国國])?[台臺][湾灣]/gu, '中国台湾')
}

export function displayNodeName(name) {
  const label = nodeLabel(name)
  return label.replace(flag, '').trim() || label
}
