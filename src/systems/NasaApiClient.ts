/**
 * NasaApiClient.ts
 *
 * Fetches real Mars rover photos using the NASA Image and Video Library API.
 * This API is stable, free, requires no key, and has CORS enabled.
 *
 * Endpoint: https://images-api.nasa.gov/search
 * Docs:     https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf
 *
 * We use several search queries (Curiosity, Perseverance, HiRISE surface shots)
 * and randomise the page number so each mission scan shows a different photo.
 */

const LIBRARY_URL = 'https://images-api.nasa.gov/search'

// Different queries give variety across the 5 mission scans
// Queries target Mars surface imagery specifically
const QUERIES = [
  'mars curiosity rover navcam surface',
  'mars perseverance rover geology',
  'mars surface rock formation curiosity',
  'mars landscape panorama rover',
  'mars HiRISE crater surface',
]

// Title/description must contain one of these to be considered a Mars surface image
const MARS_KEYWORDS = ['mars', 'curiosity', 'perseverance', 'rover', 'jezero', 'gale']

export interface RoverPhoto {
  url:        string
  title:      string
  camera:     string
  sol:        number
  earth_date: string
}

export class NasaApiClient {

  /**
   * Returns a real NASA Mars photo from the Image Library.
   * Picks a random query and random result page for variety.
   * Falls back through several queries before returning null.
   */
  async fetchPhoto(): Promise<RoverPhoto | null> {
    // Shuffle queries so different missions get different photo styles
    const shuffled = [...QUERIES].sort(() => Math.random() - 0.5)

    for (const query of shuffled) {
      const photo = await this.searchLibrary(query)
      if (photo) return photo
    }

    console.warn('[NasaApi] All queries failed — no photo available')
    return null
  }

  private async searchLibrary(query: string): Promise<RoverPhoto | null> {
    try {
      // Randomise page (1–8) to get different photos across game sessions
      const page = Math.floor(Math.random() * 8) + 1
      const url  = `${LIBRARY_URL}?q=${encodeURIComponent(query)}&media_type=image&page_size=20&page=${page}`

      const res = await fetch(url)
      if (!res.ok) {
        console.warn(`[NasaApi] Library HTTP ${res.status} for query="${query}"`)
        return null
      }

      const data  = (await res.json()) as { collection: { items: unknown[] } }
      const items = data.collection?.items as Record<string, unknown>[]
      if (!items?.length) {
        console.log(`[NasaApi] No results for query="${query}" page=${page}`)
        return null
      }

      // Filter to Mars surface images — avoids mission-control or event photos
      const marsItems = items.filter(item => {
        const m     = (item['data'] as Record<string, unknown>[])?.[0]
        const text  = (((m?.['title'] as string) ?? '') + ' ' + ((m?.['description'] as string) ?? '')).toLowerCase()
        return MARS_KEYWORDS.some(kw => text.includes(kw))
      })
      const pool = marsItems.length > 0 ? marsItems : items

      const item  = pool[Math.floor(Math.random() * pool.length)]
      const meta  = (item['data'] as Record<string, unknown>[])?.[0]
      const links = item['links'] as Record<string, string>[] | undefined

      if (!meta || !links?.[0]?.href) return null

      const thumbUrl = links[0].href
      const imgUrl   = thumbUrl.replace('~thumb.jpg', '~orig.jpg')

      const title = (meta['title'] as string | undefined) ?? 'Mars Surface Image'
      console.log(`[NasaApi] Got photo: ${title}`)

      return {
        url:        imgUrl,
        title,
        camera:     (meta['photographer'] as string | undefined) ?? 'NASA/JPL',
        sol:        0,
        earth_date: ((meta['date_created'] as string | undefined) ?? '').slice(0, 10),
      }
    } catch (err) {
      console.warn('[NasaApi] Fetch error:', err)
      return null
    }
  }
}
