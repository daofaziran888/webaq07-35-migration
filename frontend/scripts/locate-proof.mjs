#!/usr/bin/env node
import { locatePosition, ProofLocateError } from './lib/locate.mjs'

const [releaseDirectory, file, lineText, columnText] = process.argv.slice(2)
const line = Number(lineText)
const column = Number(columnText)

try {
  const result = await locatePosition(releaseDirectory, file, line, column)
  console.log(JSON.stringify(result))
} catch (error) {
  if (error instanceof ProofLocateError) {
    console.error(JSON.stringify({ ok: false, code: error.code, message: error.message }))
    process.exitCode = 1
  } else {
    throw error
  }
}
