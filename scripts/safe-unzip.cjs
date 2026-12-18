'use strict'

/**
 * Bezpečné rozbalení ZIP: odmítne absolute paths, `..` a symlink escape (zip-slip).
 * Použij při jakémkoli rozbalování archivů v build skriptech.
 */
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

function assertSafeZipEntry(entryName, destRoot) {
  if (!entryName || typeof entryName !== 'string') {
    throw new Error('Prázdný ZIP entry')
  }
  const normalized = entryName.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Absolutní cesta v ZIP: ${entryName}`)
  }
  if (normalized.split('/').includes('..')) {
    throw new Error(`Zip-slip (..) v ZIP: ${entryName}`)
  }
  const dest = path.resolve(destRoot, normalized)
  const root = path.resolve(destRoot) + path.sep
  if (dest !== path.resolve(destRoot) && !dest.startsWith(root)) {
    throw new Error(`Cíová cesta mimo destination: ${entryName}`)
  }
  return dest
}

function listZipEntries(zipPath) {
  // Preferuj Python zipfile (bez shell interpolace, dostupný na macOS/Linux CI).
  const out = execFileSync(
    'python3',
    [
      '-c',
      'import zipfile,sys;\n' +
        'z=zipfile.ZipFile(sys.argv[1]);\n' +
        'print("\\n".join(i.filename for i in z.infolist()))',
      zipPath,
    ],
    { encoding: 'utf8' },
  )
  return out.split(/\n/).map((s) => s.trim()).filter(Boolean)
}

function safeUnzip(zipPath, destDir) {
  if (!fs.existsSync(zipPath)) throw new Error(`ZIP neexistuje: ${zipPath}`)
  fs.mkdirSync(destDir, { recursive: true })
  const entries = listZipEntries(zipPath)
  for (const name of entries) {
    assertSafeZipEntry(name, destDir)
  }
  execFileSync('python3', [
    '-c',
    'import zipfile,sys;\n' +
      'zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])',
    zipPath,
    destDir,
  ])
  return entries
}

module.exports = { assertSafeZipEntry, listZipEntries, safeUnzip }

if (require.main === module) {
  const [,, zipPath, destDir] = process.argv
  if (!zipPath || !destDir) {
    console.error('Usage: node scripts/safe-unzip.cjs <archive.zip> <destDir>')
    process.exit(1)
  }
  const names = safeUnzip(zipPath, destDir)
  console.log(`OK: ${names.length} entries → ${destDir}`)
}
