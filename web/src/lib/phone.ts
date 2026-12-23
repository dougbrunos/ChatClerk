import parsePhone from 'libphonenumber-js'

// Brazil's area codes (DDD) by state, each with its best-known city. An area covers many cities: the number doesn't tell which.
const STATES: [string, string, Record<string, string>][] = [
  ['AC', 'Acre', { 68: 'Rio Branco' }],
  ['AL', 'Alagoas', { 82: 'Maceió' }],
  ['AP', 'Amapá', { 96: 'Macapá' }],
  ['AM', 'Amazonas', { 92: 'Manaus', 97: 'Tefé' }],
  ['BA', 'Bahia', { 71: 'Salvador', 73: 'Itabuna', 74: 'Juazeiro', 75: 'Feira de Santana', 77: 'Vitória da Conquista' }],
  ['CE', 'Ceará', { 85: 'Fortaleza', 88: 'Juazeiro do Norte' }],
  ['DF', 'Distrito Federal', { 61: 'Brasília' }],
  ['ES', 'Espírito Santo', { 27: 'Vitória', 28: 'Cachoeiro de Itapemirim' }],
  ['GO', 'Goiás', { 62: 'Goiânia', 64: 'Rio Verde' }],
  ['MA', 'Maranhão', { 98: 'São Luís', 99: 'Imperatriz' }],
  ['MT', 'Mato Grosso', { 65: 'Cuiabá', 66: 'Rondonópolis' }],
  ['MS', 'Mato Grosso do Sul', { 67: 'Campo Grande' }],
  ['MG', 'Minas Gerais', { 31: 'Belo Horizonte', 32: 'Juiz de Fora', 33: 'Governador Valadares', 34: 'Uberlândia', 35: 'Poços de Caldas', 37: 'Divinópolis', 38: 'Montes Claros' }],
  ['PA', 'Pará', { 91: 'Belém', 93: 'Santarém', 94: 'Marabá' }],
  ['PB', 'Paraíba', { 83: 'João Pessoa' }],
  ['PR', 'Paraná', { 41: 'Curitiba', 42: 'Ponta Grossa', 43: 'Londrina', 44: 'Maringá', 45: 'Cascavel', 46: 'Francisco Beltrão' }],
  ['PE', 'Pernambuco', { 81: 'Recife', 87: 'Petrolina' }],
  ['PI', 'Piauí', { 86: 'Teresina', 89: 'Picos' }],
  ['RJ', 'Rio de Janeiro', { 21: 'Rio de Janeiro', 22: 'Campos dos Goytacazes', 24: 'Volta Redonda' }],
  ['RN', 'Rio Grande do Norte', { 84: 'Natal' }],
  ['RS', 'Rio Grande do Sul', { 51: 'Porto Alegre', 53: 'Pelotas', 54: 'Caxias do Sul', 55: 'Santa Maria' }],
  ['RO', 'Rondônia', { 69: 'Porto Velho' }],
  ['RR', 'Roraima', { 95: 'Boa Vista' }],
  ['SC', 'Santa Catarina', { 47: 'Joinville', 48: 'Florianópolis', 49: 'Chapecó' }],
  ['SP', 'São Paulo', { 11: 'São Paulo', 12: 'São José dos Campos', 13: 'Santos', 14: 'Bauru', 15: 'Sorocaba', 16: 'Ribeirão Preto', 17: 'São José do Rio Preto', 18: 'Presidente Prudente', 19: 'Campinas' }],
  ['SE', 'Sergipe', { 79: 'Aracaju' }],
  ['TO', 'Tocantins', { 63: 'Palmas' }],
]
const areaOf = (ddd: string) => STATES.find(([, , cities]) => ddd in cities)

export const digits = (s: string) => s.replace(/\D/g, '')

/** Brazilian parts of a number. WhatsApp often drops the ninth digit of mobiles, so it is put back. */
function brazilian(number: string) {
  const [, ddd, local] = number.match(/^55(\d{2})(\d{8,9})$/) ?? []
  if (!ddd || !local || !areaOf(ddd)) return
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

/** In Brazil, the area, state and country, or only "area, UF" when `short`; elsewhere, the country. Empty when unknown. */
export function placeOf(number: string, locale: string, short = false) {
  const br = brazilian(number)
  const phone = parse(number)
  const code = br ? 'BR' : phone?.isValid() ? phone.country : undefined
  if (!code) return ''
  const country = new Intl.DisplayNames(locale, { type: 'region' }).of(code)!
  if (!br) return country
  const [uf, state, cities] = areaOf(br.ddd)!
  const area = locale.startsWith('pt') ? `${cities[br.ddd]} e região` : `${cities[br.ddd]} area`
  return short ? `${area}, ${uf}` : `${area}, ${state}, ${country}`
}
