import { getHelpLlmBundle, normalizeHelpLlmLng } from '@/utilities/helpLlms'

export async function GET(request: Request) {
  const expectedSecret = process.env.HELP_LLMS_API_KEY?.trim()
  if (expectedSecret) {
    const authHeader = request.headers.get('authorization')?.trim()
    if (authHeader !== `Bearer ${expectedSecret}`) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    }
  }

  const url = new URL(request.url)
  const lng = normalizeHelpLlmLng(url.searchParams.get('lng') ?? url.searchParams.get('locale'))
  const bundle = await getHelpLlmBundle(lng, url.origin)

  const ifNoneMatch = request.headers.get('if-none-match')
  if (ifNoneMatch && ifNoneMatch === bundle.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: bundle.etag,
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=900',
      },
    })
  }

  return new Response(JSON.stringify(bundle), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ETag: bundle.etag,
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=900',
    },
  })
}
