import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'

// The entire offline bundle is versioned together, including fonts, icons and the worker itself.
const template = await readFile('scripts/worker.js.txt', 'utf8')
// Vite copies every file in public/. Fail closed before publishing a stray export or local file.
const publicFiles = new Set([
  'index.html',
  'LICENSES.txt',
  'manifest.webmanifest',
  'brand.svg',
  'course.svg',
  'icon-192.png',
  'icon-512.png',
])
const generated = /^assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8}\.(js|css|woff2)$/
const syllabus =
  /^assets\/(ACADEMIC_INTEGRITY|AI_PROTOCOL|ASSESSMENT|CHAT_WORKFLOW|COURSE_RULES|SCHEDULE|SYLLABUS)-[A-Za-z0-9_-]{8}\.md$/
const catalog = /^assets\/curriculum-[A-Za-z0-9_-]{8}\.json$/
const digests = {}
const files = await readdir('dist', { recursive: true, withFileTypes: true })
const paths = files
  .filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name))
  .sort()
for (const path of paths) {
  const name = relative('dist', path).split(sep).join('/')
  if (name === 'sw.js') continue
  if (!publicFiles.has(name) && !generated.test(name) && !syllabus.test(name) && !catalog.test(name)) {
    throw new Error('В сборке обнаружен посторонний файл. Проверьте public/ и dist/ перед публикацией.')
  }
  if (name === 'LICENSES.txt') {
    // Vite collects JS package licenses. Include non-JS assets and notices too.
    let notices = await readFile(path, 'utf8')
    for (const resource of [
      '@fontsource-variable/golos-text/LICENSE',
      'tailwindcss/LICENSE',
      'dexie/NOTICE',
      'rolldown/LICENSE',
    ]) {
      const license = (await readFile(join('node_modules', resource), 'utf8')).trim()
      if (!notices.includes(license)) notices += '\n\n' + resource + '\n\n' + license + '\n'
    }
    await writeFile(path, notices)
  }
  digests[name] =
    'sha256-' +
    createHash('sha256')
      .update(await readFile(path))
      .digest('base64')
}
const manifest = JSON.stringify(digests)
const version = createHash('sha256')
  .update(manifest + template)
  .digest('hex')
  .slice(0, 20)
await writeFile('dist/sw.js', template.replace('__FILES__', manifest).replace('__VERSION__', version))
