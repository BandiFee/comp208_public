import { promises as fs } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const rootDir = path.resolve(process.cwd(), 'src')
const allowlistedLocalStoragePath = path.normalize(
  path.join(rootDir, 'features/route-planner/services/storage/jsonStorage.js')
)

const sourceExtensions = new Set(['.js', '.vue'])
const violations = []

const walk = async (dir) => {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const files = []

  for (const entry of entries) {
    const nextPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await walk(nextPath)))
      continue
    }

    if (sourceExtensions.has(path.extname(entry.name))) {
      files.push(nextPath)
    }
  }

  return files
}

const reportMatch = (filePath, content, matcher, message) => {
  for (const match of content.matchAll(matcher)) {
    const index = match.index ?? 0
    const line = content.slice(0, index).split('\n').length
    violations.push(`${path.relative(process.cwd(), filePath)}:${line} ${message}`)
  }
}

const run = async () => {
  const files = await walk(rootDir)

  for (const filePath of files) {
    const content = await fs.readFile(filePath, 'utf8')

    reportMatch(filePath, content, /console\.log\(/g, 'Avoid console.log in committed frontend code.')
    reportMatch(filePath, content, /\b(TODO|FIXME|HACK)\b/g, 'Resolve placeholder markers before release.')

    if (path.normalize(filePath) !== allowlistedLocalStoragePath) {
      reportMatch(
        filePath,
        content,
        /\b(?:window\.)?localStorage\.(?:getItem|setItem|removeItem)\(/g,
        'Use the shared storage helpers instead of direct localStorage access.'
      )
    }
  }

  if (violations.length > 0) {
    console.error('Frontend lint failed:\n')
    for (const violation of violations) {
      console.error(`- ${violation}`)
    }
    process.exit(1)
  }

  console.log(`Frontend lint passed for ${files.length} files.`)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})

