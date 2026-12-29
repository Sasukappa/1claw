import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNames, repeatedNames } from '../app/names.js'

test('reads one name per line', () => {
  assert.deepEqual(parseNames('Ana Pop\n\n  Ștefan   Țăranu \r\nJosé da Silva\n'), ['Ana Pop', 'Ștefan Țăranu', 'José da Silva'])
})

test('cleans up lists copied from elsewhere', () => {
  assert.deepEqual(
    parseNames('1. Ana Pop\n2) Dan Marin\n- Ioana Radu\n4\tVlad\tDinu\nMara Ene\tmara@example.org\nO’Neil, Pat'),
    ['Ana Pop', 'Dan Marin', 'Ioana Radu', 'Vlad Dinu', 'Mara Ene', 'O’Neil, Pat'],
  )
})

test('the same letter typed two ways becomes one name', () => {
  assert.deepEqual(parseNames('S\u0326tefan'), ['\u0218tefan'])
})

test('points out names that appear twice', () => {
  assert.deepEqual(repeatedNames(['Ana Pop', 'Dan Marin', 'ana pop', 'ANA POP']), ['Ana Pop'])
  assert.deepEqual(repeatedNames(['Ana Pop', 'Dan Marin']), [])
})
