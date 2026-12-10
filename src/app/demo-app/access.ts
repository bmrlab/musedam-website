import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from '@/utilities/auth'

import type { SessionUser } from '@/types/user'

export const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

/** 当前 MuseDAM 登录用户；未登录或会话校验失败时返回 null */
export async function getDemoViewer() {
  try {
    return await getServerSession()
  } catch (error) {
    console.error('demo-app session error:', error)
    return null
  }
}

/** 【Muse】销售：可编辑原型目录。 */
export function isMuseSale(user: SessionUser | null) {
  return Boolean(user?.isSale && user.businessRoles?.includes('muse'))
}

/** 【Muse】销售及【POD】销售：可查看原型目录。 */
export function canViewDemoCatalog(user: SessionUser | null) {
  return Boolean(
    user?.isSale && user.businessRoles?.some((role) => role === 'muse' || role === 'pod'),
  )
}

/** 对外访问的完整地址；服务在反向代理后，request.url 可能是内部地址 */
function publicUrl(request: NextRequest) {
  const path = request.nextUrl.pathname + request.nextUrl.search
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0].trim()
  if (!host) return new URL(path, request.url)
  return new URL(path, `${proto || request.nextUrl.protocol.replace(':', '')}://${host}`)
}

/** 未登录：跳转登录，登录后回到当前页面 */
export function loginRedirect(request: NextRequest) {
  const current = publicUrl(request)
  const login = new URL('/auth', current)
  login.searchParams.set('redirect', current.href)
  return NextResponse.redirect(login, 302)
}

/**
 * 带标题查看器与独立原型：已登录，且为企业版成员。
 * 与帮助文档企业专属专题一致，看会话 isEnterpriseUser（任一团队 orgFeeType 为企业版）。
 * 未登录跳转登录；已登录但不是企业版成员返回 403。通过时返回 null。
 */
export async function requireEnterpriseMember(request: NextRequest) {
  const user = await getDemoViewer()
  if (!user) return loginRedirect(request)
  if (!user.isEnterpriseUser) return forbiddenResponse('当前页面仅限企业版成员访问。')
  return null
}

/** 已登录但没有所需权限。 */
export function forbiddenResponse(message = '仅【Muse】销售或【POD】销售可访问 Demo 列表。') {
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>MuseDAM Demo Page</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 24px; padding: 0 16px; background: #000; color: #fff; text-align: center; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
  a { padding: 12px 32px; border-radius: 12px; background: #fff; color: #000; font-size: 14px; text-decoration: none; }
</style>
</head>
<body>
  <img src="/assets/logo-dark.svg" width="100" alt="Muse">
  <p>${escapeHtml(message)}</p>
  <a href="/">返回首页</a>
</body>
</html>`
  return new NextResponse(html, { status: 403, headers: PAGE_HEADERS })
}
