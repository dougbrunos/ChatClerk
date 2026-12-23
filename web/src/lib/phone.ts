import parsePhone from 'libphonenumber-js'

// Brazil's area codes (DDD) by state.
const STATES: [string, number[]][] = [
  ['Acre', [68]], ['Alagoas', [82]], ['Amapá', [96]], ['Amazonas', [92, 97]], ['Bahia', [71, 73, 74, 75, 77]], ['Ceará', [85, 88]],
  ['Distrito Federal', [61]], ['Espírito Santo', [27, 28]], ['Goiás', [62, 64]], ['Maranhão', [98, 99]], ['Mato Grosso', [65, 66]],
  ['Mato Grosso do Sul', [67]], ['Minas Gerais', [31, 32, 33, 34, 35, 37, 38]], ['Pará', [91, 93, 94]], ['Paraíba', [83]],
  ['Paraná', [41, 42, 43, 44, 45, 46]], ['Pernambuco', [81, 87]], ['Piauí', [86, 89]], ['Rio de Janeiro', [21, 22, 24]],
  ['Rio Grande do Norte', [84]], ['Rio Grande do Sul', [51, 53, 54, 55]], ['Rondônia', [69]], ['Roraima', [95]],
  ['Santa Catarina', [47, 48, 49]], ['São Paulo', [11, 12, 13, 14, 15, 16, 17, 18, 19]], ['Sergipe', [79]], ['Tocantins', [63]],
]
const stateOf = (ddd: string) => STATES.find(([, codes]) => codes.includes(Number(ddd)))?.[0]

export const digits = (s: string) => s.replace(/\D/g, '')

/** Brazilian parts of a number. WhatsApp often drops the ninth digit of mobiles, so it is put back. */
function brazilian(number: string) {
  const [, ddd, local] = number.match(/^55(\d{2})(\d{8,9})$/) ?? []
  if (!ddd || !local || !stateOf(ddd)) return
  return { ddd, local: local.length === 8 && local >= '6' ? `9${local}` : local }
}

// Anything but digits (such as a WhatsApp internal id) is left as it is.
const parse = (number: string) => /^\d{8,15}$/.test(number) ? parsePhone(`+${number}`) : undefined

export function formatPhone(number: string) {
  const br = brazilian(number)
  if (br) return `+55 (${br.ddd}) ${br.local.slice(0, -4)}-${br.local.slice(-4)}`
  const phone = parse(number)
  return phone?.isValid() ? phone.formatInternational() : number
}

/** State and country in Brazil, only the country elsewhere. Empty when unknown. */
export function placeOf(number: string, locale: string) {
  const br = brazilian(number)
  const phone = parse(number)
  const code = br ? 'BR' : phone?.isValid() ? phone.country : undefined
  if (!code) return ''
  const country = new Intl.DisplayNames(locale, { type: 'region' }).of(code)!
  return br ? `${stateOf(br.ddd)}, ${country}` : country
}
