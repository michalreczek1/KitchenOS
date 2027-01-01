import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/?login=1' },
    sitemap: 'https://kitchen.familyos.pl/sitemap.xml',
    host: 'https://kitchen.familyos.pl',
  }
}
