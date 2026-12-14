// Exercise a project subdirectory with no SPA fallback, like GitHub Pages.
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { readFile } from 'node:fs/promises'

const types: Record<string, string> = {
  '.html': 'text/html;charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.md': 'text/markdown;charset=utf-8',
  '.txt': 'text/plain;charset=utf-8',
  '.json': 'application/json',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}
export function pagesServer(revision = () => 0) {
  return createServer(async (req, res) => {
    const path = (req.url ?? '').split('?')[0]
    const relative = /^\/csharp-fundamentals\/((?:assets\/)?[a-zA-Z0-9._-]+)?$/.exec(path)
    if (!relative) {
      res.writeHead(404).end()
      return
    }
    const name = relative[1] || 'index.html'
    try {
      const bytes = await readFile('dist/' + name)
      res.setHeader('content-type', types[extname(name)] ?? 'application/octet-stream')
      if (name === 'sw.js' && revision() > 0)
        res.end(
          bytes
            .toString()
            .replace(
              "const current = prefix + '",
              "const current = prefix + 'update" + revision() + '-',
            ),
        )
      else res.end(bytes)
    } catch {
      res.writeHead(404).end()
    }
  })
}
if (import.meta.main) pagesServer().listen(4189, '127.0.0.1')
