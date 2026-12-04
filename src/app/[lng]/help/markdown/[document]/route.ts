import {
  formatHelpDocumentMarkdown,
  getHelpLlmBundle,
  isSupportedHelpLlmLng,
} from '@/utilities/helpLlms'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ lng: string; document: string }> },
) {
  const { lng, document } = await params
  if (!isSupportedHelpLlmLng(lng) || !document.endsWith('.md')) {
    return new Response('Not found', { status: 404 })
  }

  const slug = document.slice(0, -3)
  const origin = new URL(request.url).origin
  const bundle = await getHelpLlmBundle(lng, origin)
  const doc = bundle.docs.find((item) => item.slug === slug)
  if (!doc) {
    return new Response('Not found', { status: 404 })
  }

  const body = formatHelpDocumentMarkdown(doc, bundle.locale)
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ETag: bundle.etag,
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=900',
    },
  })
}
