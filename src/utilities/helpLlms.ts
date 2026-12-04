import crypto from 'node:crypto'
import { unstable_cache } from 'next/cache'
import configPromise from '@payload-config'
import { getPayload } from 'payload'

import type { HelpCategory, HelpDocument, HelpTopic, Media } from '@/payload-types'
import { isEnterpriseOnlyHelpTopic } from '@/utilities/helpEnterpriseTopic'
import { convertLngToPayloadLocale } from '@/utilities/localeMapping'

export const HELP_LLMS_CACHE_TAG = 'help-llms'
export const SUPPORTED_HELP_LLM_LNGS = ['zh-CN', 'zh-TW', 'en-US'] as const
export type SupportedHelpLlmLng = (typeof SUPPORTED_HELP_LLM_LNGS)[number]

export interface HelpLlmTopicRef {
  slug: string
  title: string
  index: number
}

export interface HelpLlmCategoryRef {
  slug: string
  title: string
  index: number
}

export interface HelpLlmDocument {
  id: number
  slug: string
  title: string
  excerpt: string
  url: string
  markdownUrl: string
  topic: HelpLlmTopicRef | null
  category: HelpLlmCategoryRef | null
  index: number
  enterpriseOnly: boolean
  updatedAt: string
  markdown: string
}

export interface HelpLlmBundle {
  lng: SupportedHelpLlmLng
  locale: 'zh' | 'en'
  generatedAt: string
  totalDocs: number
  etag: string
  docs: HelpLlmDocument[]
}

interface LexicalNode {
  type?: string
  tag?: string
  text?: string
  format?: number | string
  listType?: string
  start?: number
  checked?: boolean
  children?: LexicalNode[]
  fields?: Record<string, unknown>
  value?: unknown
  relationTo?: string
}

interface SerializeContext {
  lng: SupportedHelpLlmLng
  origin: string
}

const TEXT_FORMAT_BOLD = 1
const TEXT_FORMAT_ITALIC = 2
const TEXT_FORMAT_STRIKETHROUGH = 4
const TEXT_FORMAT_CODE = 16

export function normalizeHelpLlmLng(input: string | null | undefined): SupportedHelpLlmLng {
  if (!input) return 'zh-CN'
  if (input === 'zh-TW') return 'zh-TW'
  if (input === 'en-US' || input === 'en') return 'en-US'
  return 'zh-CN'
}

export function isSupportedHelpLlmLng(lng: string): lng is SupportedHelpLlmLng {
  return (SUPPORTED_HELP_LLM_LNGS as readonly string[]).includes(lng)
}

function resolveLinkUrl(fields: Record<string, unknown> | undefined, ctx: SerializeContext): string {
  if (!fields) return ''
  if (fields.linkType === 'internal' && fields.doc && typeof fields.doc === 'object') {
    const doc = fields.doc as { relationTo?: string; value?: { slug?: string } | string | number }
    const slug =
      doc.value && typeof doc.value === 'object' && typeof doc.value.slug === 'string'
        ? doc.value.slug
        : ''
    if (!slug) return ''
    if (doc.relationTo === 'help-documents') {
      return `${ctx.origin}/${ctx.lng}/help/article/${slug}`
    }
    if (doc.relationTo === 'posts') {
      return `${ctx.origin}/${ctx.lng}/blog/${slug}`
    }
    return `${ctx.origin}/${ctx.lng}/${slug}`
  }
  return typeof fields.url === 'string' ? fields.url.trim() : ''
}

function formatTextNode(node: LexicalNode): string {
  const raw = node.text ?? ''
  if (!raw) return ''
  const fmt = typeof node.format === 'number' ? node.format : 0
  if (!fmt) return raw

  const leading = raw.match(/^\s*/)?.[0] ?? ''
  const trailing = raw.match(/\s*$/)?.[0] ?? ''
  const core = raw.trim()
  if (!core) return raw

  let out = core
  if (fmt & TEXT_FORMAT_CODE) {
    out = `\`${out.replace(/`/g, '\\`')}\``
  } else {
    if (fmt & TEXT_FORMAT_BOLD) out = `**${out}**`
    if (fmt & TEXT_FORMAT_ITALIC) out = `*${out}*`
    if (fmt & TEXT_FORMAT_STRIKETHROUGH) out = `~~${out}~~`
  }
  return `${leading}${out}${trailing}`
}

function serializeInline(nodes: LexicalNode[] | undefined, ctx: SerializeContext): string {
  if (!nodes?.length) return ''
  const parts: string[] = []
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
        parts.push(formatTextNode(node))
        break
      case 'linebreak':
        parts.push('  \n')
        break
      case 'tab':
        parts.push('\t')
        break
      case 'link':
      case 'autolink': {
        const label = serializeInline(node.children, ctx).trim()
        const href = resolveLinkUrl(node.fields, ctx)
        if (href && label && href !== label) {
          parts.push(`[${label}](${href})`)
        } else {
          parts.push(label || href)
        }
        break
      }
      default:
        if (node.children?.length) {
          parts.push(serializeInline(node.children, ctx))
        }
        break
    }
  }
  return parts.join('')
}

function serializeList(node: LexicalNode, ctx: SerializeContext, depth: number): string {
  if (!node.children?.length) return ''
  const isOrdered = node.listType === 'number'
  const isCheck = node.listType === 'check'
  const start = typeof node.start === 'number' ? node.start : 1
  const indent = '  '.repeat(depth)
  const lines: string[] = []
  let itemNumber = start

  for (const item of node.children) {
    if (item.type !== 'listitem') continue
    const nestedLists: LexicalNode[] = []
    const inlineChildren: LexicalNode[] = []

    for (const child of item.children ?? []) {
      if (child.type === 'list') {
        nestedLists.push(child)
      } else {
        inlineChildren.push(child)
      }
    }

    const content = serializeInline(inlineChildren, ctx).replace(/\n+/g, ' ').trim()
    if (content) {
      const marker = isOrdered
        ? `${itemNumber}. `
        : isCheck
          ? item.checked
            ? '- [x] '
            : '- [ ] '
          : '- '
      lines.push(`${indent}${marker}${content}`)
      if (isOrdered) itemNumber += 1
    }

    for (const nested of nestedLists) {
      const nestedMd = serializeList(nested, ctx, depth + 1)
      if (nestedMd) lines.push(nestedMd)
    }
  }

  return lines.join('\n')
}

function serializeTable(node: LexicalNode, ctx: SerializeContext): string {
  const rows: string[][] = []
  for (const rowNode of node.children ?? []) {
    if (rowNode.type !== 'tablerow') continue
    const cells: string[] = []
    for (const cellNode of rowNode.children ?? []) {
      if (cellNode.type !== 'tablecell') continue
      const cellText = serializeBlocks(cellNode.children, ctx)
        .replace(/\n+/g, ' ')
        .replace(/\|/g, '\\|')
        .trim()
      cells.push(cellText)
    }
    if (cells.length > 0) rows.push(cells)
  }

  if (rows.length === 0) return ''
  const columnCount = Math.max(...rows.map((r) => r.length))
  const padRow = (row: string[]) => {
    const padded = [...row]
    while (padded.length < columnCount) padded.push('')
    return `| ${padded.join(' | ')} |`
  }

  const header = rows[0] ?? []
  const separator = `| ${Array.from({ length: columnCount }, () => '---').join(' | ')} |`
  const body = rows.slice(1).map(padRow)
  return [padRow(header), separator, ...body].join('\n')
}

function serializeCustomBlock(node: LexicalNode, ctx: SerializeContext): string {
  const fields = node.fields
  if (!fields) return ''
  const blockType = typeof fields.blockType === 'string' ? fields.blockType : ''

  if (blockType === 'code') {
    const code = typeof fields.code === 'string' ? fields.code.trimEnd() : ''
    if (!code) return ''
    const language = typeof fields.language === 'string' ? fields.language : ''
    return `\`\`\`${language}\n${code}\n\`\`\``
  }

  if (blockType === 'banner') {
    const style = typeof fields.style === 'string' ? fields.style.toUpperCase() : 'NOTE'
    const innerRoot = (fields.content as { root?: LexicalNode } | undefined)?.root
    const innerMd = serializeBlocks(innerRoot?.children, ctx).trim()
    if (!innerMd) return ''
    const quoted = innerMd
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')
    return `> **${style}**\n${quoted}`
  }

  if (blockType === 'mediaBlock') {
    const media = fields.media as Media | number | null | undefined
    if (media && typeof media === 'object') {
      const captionRoot = (media.caption as { root?: LexicalNode } | null | undefined)?.root
      const captionText = captionRoot ? serializeBlocks(captionRoot.children, ctx).trim() : ''
      const alt = typeof media.alt === 'string' ? media.alt.trim() : ''
      const label = captionText || alt
      if (label) return `*[Image: ${label}]*`
    }
    return ''
  }

  return ''
}

function serializeBlocks(nodes: LexicalNode[] | undefined, ctx: SerializeContext): string {
  if (!nodes?.length) return ''
  const blocks: string[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const levelMatch = typeof node.tag === 'string' ? node.tag.match(/^h([1-6])$/i) : null
        const level = levelMatch ? Number(levelMatch[1]) : 2
        const text = serializeInline(node.children, ctx).replace(/\s+/g, ' ').trim()
        if (text) blocks.push(`${'#'.repeat(level)} ${text}`)
        break
      }
      case 'paragraph': {
        const text = serializeInline(node.children, ctx).trim()
        if (text) blocks.push(text)
        break
      }
      case 'quote': {
        const text = serializeBlocks(node.children, ctx).trim()
        if (text) {
          blocks.push(
            text
              .split('\n')
              .map((line) => `> ${line}`)
              .join('\n'),
          )
        }
        break
      }
      case 'list': {
        const md = serializeList(node, ctx, 0)
        if (md) blocks.push(md)
        break
      }
      case 'table': {
        const md = serializeTable(node, ctx)
        if (md) blocks.push(md)
        break
      }
      case 'horizontalrule':
        blocks.push('---')
        break
      case 'block': {
        const md = serializeCustomBlock(node, ctx)
        if (md) blocks.push(md)
        break
      }
      case 'upload': {
        const value = node.value as Media | undefined
        const alt = value && typeof value === 'object' && typeof value.alt === 'string' ? value.alt.trim() : ''
        if (alt) blocks.push(`*[Image: ${alt}]*`)
        break
      }
      default: {
        if (node.children?.length) {
          const nested = serializeBlocks(node.children, ctx)
          if (nested) blocks.push(nested)
        }
        break
      }
    }
  }

  return blocks.join('\n\n')
}

export function lexicalToMarkdown(
  content: unknown,
  ctx: SerializeContext,
): string {
  if (!content || typeof content !== 'object') return ''
  const root = (content as { root?: LexicalNode }).root
  if (!root?.children?.length) return ''
  return serializeBlocks(root.children, ctx)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '')
}

export function resolveHelpPublicOrigin(requestOrigin: string): string {
  const configured = process.env.SITE_SERVER_URL?.trim()
  if (configured && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured)) {
    return normalizeOrigin(configured)
  }
  return normalizeOrigin(requestOrigin)
}

async function buildHelpLlmBundle(
  lng: SupportedHelpLlmLng,
  origin: string,
): Promise<HelpLlmBundle> {
  const payload = await getPayload({ config: configPromise })
  const locale = convertLngToPayloadLocale(lng)
  const cleanOrigin = normalizeOrigin(origin)
  const rawDocs: HelpDocument[] = []

  let page = 1
  while (true) {
    const result = await payload.find({
      collection: 'help-documents',
      depth: 2,
      limit: 100,
      page,
      overrideAccess: false,
      where: {
        _status: { equals: 'published' },
      },
      locale,
      sort: 'index',
    })

    rawDocs.push(...result.docs)
    if (!result.hasNextPage || page >= 20) break
    page += 1
  }

  const docs: HelpLlmDocument[] = rawDocs.map((doc) => {
    const rawCategory =
      doc.category && typeof doc.category === 'object' ? (doc.category as HelpCategory) : null
    const rawTopic =
      rawCategory?.topic && typeof rawCategory.topic === 'object'
        ? (rawCategory.topic as HelpTopic)
        : null

    const topic: HelpLlmTopicRef | null = rawTopic
      ? {
          slug: rawTopic.slug,
          title: rawTopic.title,
          index: typeof rawTopic.index === 'number' ? rawTopic.index : 999,
        }
      : null

    const category: HelpLlmCategoryRef | null = rawCategory
      ? {
          slug: rawCategory.slug,
          title: rawCategory.title,
          index: typeof rawCategory.index === 'number' ? rawCategory.index : 999,
        }
      : null

    const markdown = lexicalToMarkdown(doc.content, { lng, origin: cleanOrigin })
    return {
      id: doc.id,
      slug: doc.slug,
      title: doc.title,
      excerpt: (doc.excerpt ?? '').trim(),
      url: `${cleanOrigin}/${lng}/help/article/${doc.slug}`,
      markdownUrl: `${cleanOrigin}/${lng}/help/markdown/${doc.slug}.md`,
      topic,
      category,
      index: typeof doc.index === 'number' ? doc.index : 999,
      enterpriseOnly: isEnterpriseOnlyHelpTopic(topic?.slug),
      updatedAt: doc.updatedAt,
      markdown,
    }
  })

  docs.sort((a, b) => {
    const topicDiff = (a.topic?.index ?? 999) - (b.topic?.index ?? 999)
    if (topicDiff !== 0) return topicDiff
    const catDiff = (a.category?.index ?? 999) - (b.category?.index ?? 999)
    if (catDiff !== 0) return catDiff
    const docDiff = a.index - b.index
    if (docDiff !== 0) return docDiff
    return a.slug.localeCompare(b.slug)
  })

  const hash = crypto.createHash('sha256')
  hash.update(`${lng}:${locale}:${docs.length}`)
  for (const doc of docs) {
    hash.update(`\n${doc.id}:${doc.slug}:${doc.updatedAt}:${doc.markdown.length}`)
  }
  const etag = `"${hash.digest('hex').slice(0, 24)}"`

  return {
    lng,
    locale,
    generatedAt: new Date().toISOString(),
    totalDocs: docs.length,
    etag,
    docs,
  }
}

const getCachedHelpLlmBundle = unstable_cache(
  async (lng: SupportedHelpLlmLng, origin: string) => buildHelpLlmBundle(lng, origin),
  [HELP_LLMS_CACHE_TAG],
  {
    tags: [HELP_LLMS_CACHE_TAG],
    revalidate: 900,
  },
)

export async function getHelpLlmBundle(
  lng: SupportedHelpLlmLng,
  origin: string,
): Promise<HelpLlmBundle> {
  return getCachedHelpLlmBundle(lng, resolveHelpPublicOrigin(origin))
}

export function formatHelpLlmsTxt(bundle: HelpLlmBundle): string {
  const isEn = bundle.locale === 'en'
  const lines: string[] = [
    '# MuseDAM Help Center',
    '',
    isEn
      ? '> Official MuseDAM Help Center documentation index. Fetch the Markdown URL for full instructions.'
      : '> MuseDAM 官方帮助中心文档目录。访问对应 Markdown 链接可获取完整操作指南。',
    '',
  ]

  const topics = new Map<
    string,
    {
      title: string
      index: number
      categories: Map<string, { title: string; index: number; docs: HelpLlmDocument[] }>
    }
  >()

  for (const doc of bundle.docs) {
    const topicKey = doc.topic?.slug ?? '_other'
    const topicTitle = doc.topic?.title ?? (isEn ? 'Other' : '其他')
    const topicIndex = doc.topic?.index ?? 999

    let topicGroup = topics.get(topicKey)
    if (!topicGroup) {
      topicGroup = { title: topicTitle, index: topicIndex, categories: new Map() }
      topics.set(topicKey, topicGroup)
    }

    const catKey = doc.category?.slug ?? '_general'
    const catTitle = doc.category?.title ?? (isEn ? 'General' : '通用')
    const catIndex = doc.category?.index ?? 999

    let catGroup = topicGroup.categories.get(catKey)
    if (!catGroup) {
      catGroup = { title: catTitle, index: catIndex, docs: [] }
      topicGroup.categories.set(catKey, catGroup)
    }
    catGroup.docs.push(doc)
  }

  for (const topicGroup of [...topics.values()].sort((a, b) => a.index - b.index)) {
    lines.push(`## ${topicGroup.title}`, '')
    for (const catGroup of [...topicGroup.categories.values()].sort((a, b) => a.index - b.index)) {
      lines.push(`### ${catGroup.title}`, '')
      for (const doc of catGroup.docs) {
        const suffix = doc.excerpt ? `: ${doc.excerpt.replace(/\s+/g, ' ')}` : ''
        lines.push(`- [${doc.title}](${doc.markdownUrl})${suffix}`)
      }
      lines.push('')
    }
  }

  return `${lines.join('\n').trim()}\n`
}

export function formatHelpDocumentMarkdown(doc: HelpLlmDocument, locale: 'zh' | 'en'): string {
  const isEn = locale === 'en'
  const metaParts: string[] = []
  if (doc.topic?.title) {
    metaParts.push(`${isEn ? 'Topic' : '专题'}: ${doc.topic.title}`)
  }
  if (doc.category?.title) {
    metaParts.push(`${isEn ? 'Category' : '分类'}: ${doc.category.title}`)
  }
  metaParts.push(`${isEn ? 'URL' : '原文链接'}: ${doc.url}`)

  const sections: string[] = [`# ${doc.title}`, `> ${metaParts.join(' | ')}`]
  if (doc.excerpt) {
    sections.push(doc.excerpt)
  }
  if (doc.markdown) {
    sections.push(doc.markdown)
  }
  return `${sections.join('\n\n').trim()}\n`
}
