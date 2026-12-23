import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { addAnswer, fileNameFor, formatPage, moved, parsePage } from '../web/src/lib/knowledge.ts'

const lines = (s: string) => s.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean)

test('the form keeps every line of a file, in order', () => {
  const samples = [
    '# About\n\nIntro\n- a\n\n## Hours\n\n8 to 18\n\n## FAQ\n\n### Do you deliver?\nYes.\n\n1. one\n2. two\n\n### Empty\n\n#### deeper\n',
    'no title\r\n\r\n### item before any topic\r\ntext', '', '# Only a title', '## Topic\n#not a heading\n# second title',
    ...['en', 'pt'].flatMap((l) => readdirSync(new URL(`../templates/${l}/`, import.meta.url))
      .map((f) => readFileSync(new URL(`../templates/${l}/${f}`, import.meta.url), 'utf8'))),
  ]
  for (const s of samples) {
    const once = formatPage(parsePage(s))
    assert.deepEqual(lines(once), lines(s))
    assert.equal(formatPage(parsePage(once)), once)
  }
  const page = parsePage(samples[0]!)
  assert.deepEqual(page.topics.map((t) => [t.title, t.text, t.items.map((i) => i.title)]), [['Hours', '8 to 18', []], ['FAQ', '', ['Do you deliver?', 'Empty']]])
  assert.equal(page.topics[1]!.items[0]!.text, 'Yes.\n\n1. one\n2. two')
})

test('names the file after the page title', () => {
  assert.equal(fileNameFor('Preços e prazos!', []), 'precos-e-prazos.md')
  assert.equal(fileNameFor('Company', ['company.md']), 'company-2.md')
  assert.equal(fileNameFor('???', []), 'page.md')
})

test('an answer joins the existing list of questions, or creates one', () => {
  const page = parsePage('# A\n\n## Perguntas frequentes\n\n### Old?\nYes.\n\n## Hours\n8 to 18')
  addAnswer(page, 'New?', 'No.', 'FAQ')
  assert.match(formatPage(page), /### Old\?\nYes\.\n\n### New\?\nNo\.\n\n## Hours/)
  const empty = parsePage('# B')
  addAnswer(empty, 'New?', 'No.', 'FAQ')
  assert.equal(formatPage(empty), '# B\n\n## FAQ\n\n### New?\nNo.\n')
})

test('moves a part, but never past the ends', () => {
  const list = [1, 2, 3].map((id) => ({ id, title: '', text: '' }))
  const ids = (id: number, by: -1 | 1) => moved(list, id, by).map((p) => p.id)
  assert.deepEqual([ids(2, -1), ids(3, 1), ids(1, -1)], [[2, 1, 3], [1, 2, 3], [1, 2, 3]])
})
