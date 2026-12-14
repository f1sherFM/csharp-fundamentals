import { z } from 'zod'

// Keep validation compatible with a self-only CSP, including Zod's feature detection.
z.config({ jitless: true, ...z.locales.ru() })
export { z }
