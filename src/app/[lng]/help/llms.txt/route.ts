import {
  formatHelpLlmsTxt,
  getHelpLlmBundle,
  isSupportedHelpLlmLng,
} from '@/utilities/helpLlms'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ lng: string }> },
) {
  const { lng } = await params
  if (!isSupportedHelpLlmLng(lng)) {
    return new Response('Not found', { status: 404 })
  }

  const origin = new URL(request.url).origin
  const bundle = await getHelpLlmBundle(lng, origin)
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

  const body = formatHelpLlmsTxt(bundle)
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ETag: bundle.etag,
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=900',
    },
  })
}
