import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalize } from '../src/assistant.ts'
import { formatPhone, placeOf } from '../web/src/lib/phone.ts'

test('phone numbers are shown by country, state and area', () => {
  assert.equal(formatPhone('554988887777'), '+55 (49) 98888-7777') // ninth digit put back
  assert.equal(formatPhone('5511999998888'), '+55 (11) 99999-8888')
  assert.equal(formatPhone('554933334444'), '+55 (49) 3333-4444') // landline
  assert.equal(formatPhone('12133734253'), '+1 213 373 4253')
  assert.equal(formatPhone('123456@lid'), '123456@lid')
  assert.equal(placeOf('554988887777', 'pt-BR'), 'Chapecó e região, Santa Catarina, Brasil')
  assert.equal(placeOf('554988887777', 'pt-BR', true), 'Chapecó e região, SC')
  assert.equal(placeOf('5511999998888', 'en', true), 'São Paulo area, SP')
  assert.equal(placeOf('5520999998888', 'en', true), 'Brazil') // no such area code
  assert.equal(placeOf('351912345678', 'en'), 'Portugal')
  assert.equal(placeOf('123456@lid', 'en'), '')
  // What the settings form saves back still matches the same conversation.
  assert.equal(normalize(formatPhone('554988887777')), normalize('554988887777'))
})
