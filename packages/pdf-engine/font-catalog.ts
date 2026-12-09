export type FontVariant = { weight: number; italic: boolean; url: string; local?: string }
export type FontFamily = { id: string; family: string; category: string; license: string; variants: FontVariant[] }
export type FontCatalogue = { version: number; families: FontFamily[] }
export type FontMatch = { font: FontFamily; variant: FontVariant; kind: 'family' | 'substitute' }

const normalized = (value: string) => value.replace(/^[A-Z]{6}\+/, '').replace(/[-_]\d{6,}$/, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const styleSuffix = /^(?:(?:ps|mt|std|pro|regular|roman|normal|book|medium|thin|hairline|extralight|ultralight|light|semibold|demibold|demi|bold|extrabold|ultrabold|black|heavy|italic|oblique|it|bd|bi|lt|bdit|boldit|w[1-9]00|[1-9]00))*$/
const substitutes: Record<string, string> = {
  arial: 'arimo', arialmt: 'arimo', helvetica: 'arimo', helveticaneue: 'arimo',
  timesnewroman: 'tinos', timesnewromanps: 'tinos', times: 'tinos', timesroman: 'tinos',
  courier: 'cousine', couriernew: 'cousine', calibri: 'carlito', cambria: 'caladea',
  segoeui: 'noto-sans', verdana: 'noto-sans', tahoma: 'noto-sans', georgia: 'noto-serif',
  aptos: 'carlito', aptosdisplay: 'carlito',
  arialnarrow: 'roboto-condensed', garamond: 'eb-garamond', myriadpro: 'source-sans-3', minionpro: 'source-serif-4',
}
export function fontWeight(name: string, bold = false) {
  const value = normalized(name)
  if (/thin|hairline/.test(value)) return 100
  if (/extralight|ultralight/.test(value)) return 200
  if (/light/.test(value)) return 300
  if (/medium/.test(value)) return 500
  if (/semibold|demibold|demi/.test(value)) return 600
  if (/extrabold|ultrabold/.test(value)) return 800
  if (/black|heavy/.test(value)) return 900
  const numeric = /([1-9]00)(?:italic|oblique)?$/.exec(value)
  return numeric ? Number(numeric[1]) : bold || /bold|bdit|bd$/.test(value) ? 700 : 400
}
export function matchFont(catalogue: FontCatalogue, name: string, weight = fontWeight(name), italic = /italic|oblique/i.test(name)): FontMatch | undefined {
  const target = normalized(name)
  let family = catalogue.families.filter(font => {
    const base = normalized(font.family)
    return target.startsWith(base) && styleSuffix.test(target.slice(base.length))
  }).sort((a, b) => b.family.length - a.family.length)[0]
  let kind: FontMatch['kind'] = 'family'
  if (!family) {
    const alias = Object.keys(substitutes).sort((a, b) => b.length - a.length)
      .find(base => target.startsWith(base) && styleSuffix.test(target.slice(base.length)))
    family = catalogue.families.find(font => font.id === substitutes[alias ?? ''])!
    kind = 'substitute'
  }
  if (!family) return undefined
  const variant = [...family.variants].sort((a, b) =>
    (Number(a.italic !== italic) * 2000 + Math.abs(a.weight - weight)) -
    (Number(b.italic !== italic) * 2000 + Math.abs(b.weight - weight)))[0]
  return variant ? { font: family, variant, kind } : undefined
}
