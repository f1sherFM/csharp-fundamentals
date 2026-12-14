import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'

// The entire offline bundle is versioned together, including fonts, icons and the worker itself.
const template = await readFile('scripts/worker.js.txt', 'utf8')
const digests = {}
for (const name of (await readdir('dist', { recursive: true, withFileTypes: true })).filter((f) =>
  f.isFile(),
)) {
  const path = name.parentPath + '/' + name.name
  if (path === 'dist/sw.js') continue
  digests[path.slice(5)] =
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
