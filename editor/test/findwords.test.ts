// Finding words in the transcript (src/findWords.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findWords, indexWords, stepTo } from '../src/findWords.ts'

const say = (s: string) => s.split(' ').map((text) => ({ text }))
const hits = (s: string, q: string) => {
  const items = say(s)
  return findWords(indexWords(items), q).map((h) => items.slice(h.from, h.to + 1).map((i) => i.text).join(' '))
}

test('capitals, punctuation, accents and apostrophes do not matter', () => {
  assert.deepEqual(hits('Um, so um. The café, don’t', 'UM'), ['Um,', 'um.'])
  assert.deepEqual(hits('The café opens', 'cafe'), ['café'])
  assert.deepEqual(hits('I don’t know', "don't"), ['don’t'])
  assert.deepEqual(hits('I don’t know', 'dont'), ['don’t'])
})

test('a match starts at the start of a word', () => {
  assert.deepEqual(hits('album umbrella drum', 'um'), ['umbrella'])
})

test('a space after it means the whole word', () => {
  assert.deepEqual(hits('um umbrella Um, umm', 'um '), ['um', 'Um,'])
  assert.deepEqual(hits('um umbrella', 'um'), ['um', 'umbrella'])
})

test('a phrase runs across words, and across a hyphen', () => {
  assert.deepEqual(hits('First, we sand the legs. First we paint', 'first we'), ['First, we', 'First we'])
  assert.deepEqual(hits('about twenty-five plants', 'twenty five'), ['twenty-five'])
  assert.deepEqual(hits('we sand the legs', 'sand the l'), ['sand the legs'])
})

test('words that are only punctuation are passed over', () => {
  assert.deepEqual(hits('so — we go', 'so we'), ['so — we'])
  assert.deepEqual(hits('… …', '…'), [])
})

test('matches never overlap, and nothing typed finds nothing', () => {
  assert.deepEqual(hits('no no no no', 'no no'), ['no no', 'no no'])
  for (const q of ['', '  ', '?!', 'zebra']) assert.deepEqual(hits('no no', q), [])
  assert.deepEqual(findWords(indexWords([]), 'no'), [])
})

test('other alphabets work', () => {
  assert.deepEqual(hits('Привет мир 世界 你好', 'мир'), ['мир'])
  assert.deepEqual(hits('Привет мир 世界 你好', '世'), ['世界'])
})

test('next and previous go round, from wherever the picked words are', () => {
  const found = [{ from: 2, to: 2 }, { from: 5, to: 6 }, { from: 9, to: 9 }]
  assert.equal(stepTo(found, 1, -1, -1), 0)
  assert.equal(stepTo(found, 1, 2, 2), 1)
  assert.equal(stepTo(found, 1, 7, 7), 2)
  assert.equal(stepTo(found, 1, 9, 9), 0)
  assert.equal(stepTo(found, -1, 5, 6), 0)
  assert.equal(stepTo(found, -1, 2, 2), 2)
  assert.equal(stepTo(found, -1, -1, -1), 2)
  assert.equal(stepTo([], 1, 3, 3), -1)
})

test('7,000 words are searched in under 20 ms', () => {
  const many = Array.from({ length: 7000 }, (_, i) => ({ text: i % 9 ? `word${i}` : 'um,' }))
  const index = indexWords(many)
  findWords(index, 'um')
  const t = performance.now()
  assert.equal(findWords(index, 'um').length, 778)
  assert.ok(performance.now() - t < 20)
})
