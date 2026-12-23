/** A knowledge file as a form: `#` is the title, `##` a topic and `###` an item (a question, a branch...). */
export type Item = { id: number; title: string; text: string }
export type Topic = Item & { items: Item[] }
export type Page = { title: string; intro: string; topics: Topic[] }

let lastId = 0
export const newItem = (title = '', text = ''): Item => ({ id: ++lastId, title, text })
export const newTopic = (title = '', text = ''): Topic => ({ ...newItem(title, text), items: [] })

export function parsePage(markdown: string): Page {
  const page: Page = { title: '', intro: '', topics: [] }
  const lines = markdown.replace(/\r\n?/g, '\n').trim().split('\n')
  page.title = lines[0]!.match(/^# (.*\S)/)?.[1] ?? ''
  if (page.title) lines.shift()

  let topic: Topic | undefined
  let target: { text: string } = { get text() { return page.intro }, set text(s) { page.intro = s } }
  for (const line of lines) {
    const heading = line.match(/^(###?) (.*\S)/)
    if (heading?.[1] === '##') page.topics.push(target = topic = newTopic(heading[2]))
    else if (heading && topic) topic.items.push(target = newItem(heading[2]))
    else target.text += `${line}\n`
  }
  page.intro = page.intro.trim()
  for (const t of page.topics) for (const part of [t, ...t.items]) part.text = part.text.trim()
  return page
}

export function formatPage(page: Page) {
  const blocks = [page.title && `# ${page.title.trim()}`, page.intro.trim()]
  for (const t of page.topics) {
    blocks.push(`## ${t.title.trim()}`, t.text.trim())
    for (const i of t.items) blocks.push(`### ${i.title.trim()}\n${i.text.trim()}`.trim())
  }
  return `${blocks.filter(Boolean).join('\n\n')}\n`
}

/** File name for a page the user named freely: "Preços e prazos" becomes "precos-e-prazos.md". */
export function fileNameFor(title: string, taken: string[]) {
  const base = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 50) || 'page'
  let name = `${base}.md`
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}.md`
  return name
}
