import { env } from 'process'
import axios, { type AxiosInstance } from 'axios'
import { match } from 'ts-pattern'
import { z } from 'zod'

export enum EOrgSize {
  TEN = 1, //"2~10人"
  FIFTY, //"11-50人"
  TWO_HUNDRED, //"51-200人"
  FIVE_HUNDRED, //"201-500人"
  ONE_THOUSAND, //"501-1000人"
  MORE_THOUSAND, // "大于1000人"
}

export enum EExpectTime {
  ONE_MONTH = 1,
  THREE_MONTH,
  SIX_MONTH,
  ONE_YEAR,
  NOT_SURE,
}

export enum EIndustry {
  E_COMMERCE = 1,
  CPG,
  BEAUTY,
  FASHION,
  CONSUMER_ELECTRONICS,
  AI_SMART_DEVICES,
  GAMING,
  AUTOMOTIVE,
  FOOD_BEVERAGE,
  HEALTHCARE,
  FINANCIAL,
  MANUFACTURING,
  ARCHITECTURE,
  ENERGY,
  TRAVEL,
  EDUCATION,
  REAL_ESTATE,
  TECH_SAAS,
  MEDIA,
  OTHER,
}

export enum EPurchasingRole {
  RECOMMEND = 1,
  DECIDE,
  BROWSING,
}

export enum EAssetManagement {
  OTHER_DAM = 1,
  IN_HOUSE,
  CLOUD,
  LOCAL,
  NONE,
  OTHER,
}

export enum EInterestedFeature {
  AI_SEARCH = 1,
  AI_TAGGING,
  AI_RECOGNITION,
  AI_GENERATION,
  RBAC,
  COLLABORATION,
  RANKINGS,
  BRAND_LIBRARY,
  PRODUCT_MANAGEMENT,
  APPROVAL,
  COMPLIANCE,
  COPYRIGHT,
  SOCIAL,
  PUBLIC_CDN,
  BULK_EXPORT,
  API,
  GLOBALIZATION,
}

export const emailSchema = z.string().email()

export const annualBudgetOptions = [
  { zh: '6–10 万', en: 'RMB 60k–100k', usd: 'USD 20k–30k' },
  { zh: '10–20 万', en: 'RMB 100k–200k', usd: 'USD 30k–50k' },
  { zh: '20–50 万', en: 'RMB 200k–500k', usd: 'USD 50k–80k' },
  { zh: '50–100 万', en: 'RMB 500k–1M', usd: 'USD 80k–150k' },
  { zh: '100–200 万', en: 'RMB 1M–2M', usd: 'USD 150k–300k' },
  { zh: '200 万+', en: 'RMB 2M+', usd: 'USD 300k+' },
]

export function isValidEmail(value: string): boolean {
  return emailSchema.safeParse(value).success
}

export const bookDemoFormSchema = z.object({
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  name: z.string().max(50).optional().nullable(),
  company: z.string().max(200).optional().nullable(),
  position: z.string().max(200).optional().nullable(),
  wechat: z.string().max(400).optional().nullable(),
  companyEmail: z.string().max(200).optional().nullable(),
  teamSize: z.nativeEnum(EOrgSize),
  expectTime: z.nativeEnum(EExpectTime),
  annualBudget: z.number().int().min(1).max(annualBudgetOptions.length).optional(),
  industry: z.nativeEnum(EIndustry).transform((value) => Number(value)),
  purchasingRole: z.nativeEnum(EPurchasingRole).transform((value) => Number(value)),
  assetManagement: z
    .array(z.nativeEnum(EAssetManagement))
    .min(1)
    .transform((values) => values.map((v) => Number(v))),
  interestedFeatures: z
    .array(z.nativeEnum(EInterestedFeature))
    .min(1)
    .transform((values) => values.map((v) => Number(v))),
  entrance: z.string().optional().nullable(),
  submissionId: z.string().uuid().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i).optional(),
})

type FormData = z.infer<typeof bookDemoFormSchema>

const _industryToZh = (value: EIndustry) =>
  match(value)
    .with(EIndustry.E_COMMERCE, () => '电商与零售')
    .with(EIndustry.CPG, () => '快消品')
    .with(EIndustry.BEAUTY, () => '美妆与个护')
    .with(EIndustry.FASHION, () => '鞋服与时尚')
    .with(EIndustry.CONSUMER_ELECTRONICS, () => '3C 电子与消费科技')
    .with(EIndustry.AI_SMART_DEVICES, () => 'AI 智能硬件')
    .with(EIndustry.GAMING, () => '游戏与互动娱乐')
    .with(EIndustry.AUTOMOTIVE, () => '汽车与出行')
    .with(EIndustry.FOOD_BEVERAGE, () => '食品与饮料')
    .with(EIndustry.HEALTHCARE, () => '医疗与健康')
    .with(EIndustry.FINANCIAL, () => '金融与保险')
    .with(EIndustry.MANUFACTURING, () => '制造业')
    .with(EIndustry.ARCHITECTURE, () => '建筑 / 室内设计')
    .with(EIndustry.ENERGY, () => '能源与化工')
    .with(EIndustry.TRAVEL, () => '旅游与酒店')
    .with(EIndustry.EDUCATION, () => '学校与教育')
    .with(EIndustry.REAL_ESTATE, () => '房地产')
    .with(EIndustry.TECH_SAAS, () => '科技与 SaaS')
    .with(EIndustry.MEDIA, () => '媒体与广告')
    .with(EIndustry.OTHER, () => '其他')
    .otherwise(() => String(value))

const _purchasingRoleToZh = (value: EPurchasingRole) =>
  match(value)
    .with(EPurchasingRole.RECOMMEND, () => '采购建议权')
    .with(EPurchasingRole.DECIDE, () => '采购决定权')
    .with(EPurchasingRole.BROWSING, () => '以上均不是，只是了解一下')
    .otherwise(() => String(value))

const _assetManagementToZh = (value: EAssetManagement) =>
  match(value)
    .with(EAssetManagement.OTHER_DAM, () => '其他 DAM 系统')
    .with(EAssetManagement.IN_HOUSE, () => '企业自建系统')
    .with(EAssetManagement.CLOUD, () => '云盘 / 网盘')
    .with(EAssetManagement.LOCAL, () => '本地文件夹 / NAS / 硬盘')
    .with(EAssetManagement.NONE, () => '暂无统一管理')
    .with(EAssetManagement.OTHER, () => '其他')
    .otherwise(() => String(value))

const _interestedFeatureToZh = (value: EInterestedFeature) =>
  match(value)
    .with(EInterestedFeature.AI_SEARCH, () => 'AI 智能搜索与问答')
    .with(EInterestedFeature.AI_TAGGING, () => 'AI 智能打标与解析')
    .with(EInterestedFeature.AI_RECOGNITION, () => 'AI 智能识别（商品、IP、人物、Logo）')
    .with(EInterestedFeature.AI_GENERATION, () => 'AI 图片/视频生产')
    .with(EInterestedFeature.RBAC, () => '多层级权限管控')
    .with(EInterestedFeature.COLLABORATION, () => '协作、订阅与分享')
    .with(EInterestedFeature.RANKINGS, () => '活跃资产、用户排行榜')
    .with(EInterestedFeature.BRAND_LIBRARY, () => '品牌库管理')
    .with(EInterestedFeature.PRODUCT_MANAGEMENT, () => '商品管理')
    .with(EInterestedFeature.APPROVAL, () => '审批中心')
    .with(EInterestedFeature.COMPLIANCE, () => '品牌合规检测')
    .with(EInterestedFeature.COPYRIGHT, () => '品牌版权管理')
    .with(EInterestedFeature.SOCIAL, () => '社媒平台分发')
    .with(EInterestedFeature.PUBLIC_CDN, () => '公开资产链接与 CDN 加速')
    .with(EInterestedFeature.BULK_EXPORT, () => '批量导出材料规格清单')
    .with(EInterestedFeature.API, () => 'API 与系统集成')
    .with(EInterestedFeature.GLOBALIZATION, () => '全球化与多语言')
    .otherwise(() => String(value))

const _getFeishuAuth = () => {
  return axios.post<{
    code: number
    expire: number
    msg: string
    tenant_access_token: string
  }>('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
    app_id: env.MUSE_FEISHU_APP_ID,
    app_secret: env.MUSE_FEISHU_APP_SECRET,
  }, { timeout: 10_000 })
}

type CrmFields = Record<string, string | number | undefined>

function toCrmFields(data: FormData, companyEmailField: string, fieldNames: Set<string>): CrmFields {
  const result: CrmFields = {}
  const isOverseas = env.DEPLOY_REGION?.toLowerCase() === 'global'
  result['留资市场'] = isOverseas ? '海外' : '国内'
  result['姓名'] = data.name?.trim()
  result['预约邮箱'] = normalizeEmail(data.email)
  result['手机号'] = normalizePhone(data.phone) || data.phone?.trim()
  result['公司全称'] = data.company?.trim()
  result['职位'] = data.position?.trim()
  result['微信号'] = data.wechat?.trim()
  result[companyEmailField] = normalizeEmail(data.companyEmail)
  result['留资入口'] = data.entrance?.trim()

  result['预约团队规模'] = match(data.teamSize)
    .with(EOrgSize.TEN, () => '2-10')
    .with(EOrgSize.FIFTY, () => '11-30')
    .with(EOrgSize.TWO_HUNDRED, () => '31-100')
    .with(EOrgSize.FIVE_HUNDRED, () => '101-300')
    .with(EOrgSize.ONE_THOUSAND, () => '301-1,000')
    .with(EOrgSize.MORE_THOUSAND, () => '1,000+')
    .otherwise(() => undefined)
  result['预约采购时间'] = match(data.expectTime)
    .with(EExpectTime.ONE_MONTH, () => '一个月内')
    .with(EExpectTime.THREE_MONTH, () => '三个月内')
    .with(EExpectTime.SIX_MONTH, () => '半年内')
    .with(EExpectTime.ONE_YEAR, () => '一年内')
    .with(EExpectTime.NOT_SURE, () => '暂不确定，只是期望了解')
    .otherwise(() => undefined)
  if (data.annualBudget !== undefined) {
    const annualBudget = annualBudgetOptions[data.annualBudget - 1]
    result['预算范围'] = isOverseas ? annualBudget.usd : `人民币 ${annualBudget.zh}`
  }
  const teamSize = match(data.teamSize)
    .with(EOrgSize.TEN, () => '≤15')
    .with(EOrgSize.FIVE_HUNDRED, () => '101-300')
    .with(EOrgSize.ONE_THOUSAND, () => '301-1000')
    .with(EOrgSize.MORE_THOUSAND, () => '1000+')
    .otherwise(() => undefined)
  const purchaseTime = match(data.expectTime)
    .with(EExpectTime.ONE_MONTH, () => '1个月内')
    .with(EExpectTime.THREE_MONTH, () => '3个月内')
    .with(EExpectTime.NOT_SURE, () => '暂不确定')
    .otherwise(() => undefined)
  // Keep the full survey answers above even if a CRM mirror column was removed.
  const sizeField = ['团队规模（自建）', '团队规模'].find(name => fieldNames.has(name))
  const timeField = ['预计采购时间（自建）', '预计采购时间'].find(name => fieldNames.has(name))
  if (sizeField) result[sizeField] = teamSize
  if (timeField) result[timeField] = purchaseTime
  result['所属行业'] = _industryToZh(data.industry)
  result['采购权限'] = _purchasingRoleToZh(data.purchasingRole)
  result['目前资产管理方式'] = data.assetManagement.map(_assetManagementToZh).join('、')
  result['感兴趣的功能'] = data.interestedFeatures.map(_interestedFeatureToZh).join('、')
  return result
}

function normalizePhone(input?: string | null): string {
  const digits = (input ?? '').normalize('NFKC').replace(/[\s().-]/g, '').replace(/^00/, '+')
  if (/^(?:\+?86)?1[3-9]\d{9}$/.test(digits)) return `+86${digits.slice(-11)}`
  return /^\+?\d{7,15}$/.test(digits) ? digits : ''
}

function normalizeEmail(input?: string | null): string {
  return (input ?? '').trim().toLowerCase()
}

function contactEmails(...values: string[]): string[] {
  return values.map(normalizeEmail).filter((value) =>
    emailSchema.safeParse(value).success &&
    !/^(sales|info|admin|contact|support|office|hello|marketing|service|hr|business)@/.test(value),
  )
}

function normalizeCompany(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

type CrmRecord = { record_id: string; fields: Record<string, unknown> }
type FeishuResponse<T> = { code: number; msg: string; data: T }
type RecordPage = { items?: CrmRecord[]; has_more?: boolean; page_token?: string }

class FeishuApiError extends Error {
  constructor(readonly code: number) {
    super(`Feishu CRM API failed (${code})`)
  }
}

function requireFeishuSuccess<T>(response: FeishuResponse<T>): T {
  if (response.code !== 0) throw new FeishuApiError(response.code)
  return response.data
}

function readText(record: CrmRecord, field: string): string {
  const value = record.fields[field]
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map((part) => part?.text ?? '').join('')
  return ''
}

export async function saveFormToFeishu(formData: FormData, submissionId: string) {
  const baseToken = env.FEISHU_MUSE_CRM_BASE_TOKEN
  const tableId = env.FEISHU_MUSE_CRM_TABLE_ID
  if (!baseToken || !tableId) throw new Error('Feishu CRM destination is not configured')

  const auth = (await _getFeishuAuth()).data
  if (auth.code !== 0 || !auth.tenant_access_token) {
    throw new Error(`Feishu CRM authentication failed (${auth.code})`)
  }

  const records = (id: string) =>
    axios.create({
      baseURL: `https://open.feishu.cn/open-apis/bitable/v1/apps/${baseToken}/tables/${id}/records`,
      timeout: 10_000,
      headers: { Authorization: `Bearer ${auth.tenant_access_token}` },
    })
  const submissionsTableId = env.FEISHU_MUSE_CRM_SUBMISSIONS_TABLE_ID
  const now = Date.now()
  if (!submissionsTableId) {
    await saveCustomer(records(tableId), formData, submissionId, now)
    return
  }

  const submissions = records(submissionsTableId)
  let receipt: CrmRecord
  try {
    receipt = await getOrCreateSubmission(submissions, formData, submissionId, now)
  } catch (error) {
    // Feishu reports WrongTableId on search and TableIdNotFound on record access.
    if (!(error instanceof FeishuApiError) || ![1254004, 1254041].includes(error.code)) throw error
    console.warn('Feishu submission table unavailable, saving directly to CRM')
    await saveCustomer(records(tableId), formData, submissionId, now)
    return
  }
  const linkedCustomer = receipt.fields['客户记录']
  const linkedIds = Array.isArray(linkedCustomer)
    ? linkedCustomer
    : (linkedCustomer as { link_record_ids?: unknown } | undefined)?.link_record_ids
  if (Array.isArray(linkedIds) && linkedIds.length > 0) return
  const submittedAt = receipt.fields['预约时间']
  if (typeof submittedAt !== 'number') throw new Error('Feishu submission timestamp is unavailable')
  const customerId = await saveCustomer(records(tableId), formData, submissionId, submittedAt)
  const { data } = await submissions.put<FeishuResponse<unknown>>(`/${receipt.record_id}`, {
    fields: { 客户记录: [customerId] },
  })
  requireFeishuSuccess(data)
}

function submissionMonth(timestamp: number) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric',
  }).formatToParts(timestamp)
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  return `${year}年 ${month}月`
}

async function getOrCreateSubmission(
  request: AxiosInstance,
  formData: FormData,
  submissionId: string,
  now: number,
): Promise<CrmRecord> {
  const { data: search } = await request.post<FeishuResponse<RecordPage>>('/search', {
    field_names: ['客户记录', '预约时间'],
    filter: {
      conjunction: 'and',
      conditions: [{ field_name: '预约记录 ID', operator: 'is', value: [submissionId] }],
    },
  }, { params: { page_size: 2 } })
  const matches = requireFeishuSuccess(search).items ?? []
  if (matches.length > 1) throw new Error('Feishu submission ID already has duplicate receipts')
  if (matches[0]) return matches[0]

  // The CRM and submission table each create one record per submission.
  const firstDigit = Number.parseInt(submissionId[0], 16) ^ 8
  const receiptToken = `${firstDigit.toString(16)}${submissionId.slice(1)}`
  const { data } = await request.post<FeishuResponse<{ record: CrmRecord }>>('', {
    fields: {
      '预约记录 ID': submissionId,
      预约时间: now,
      所属月份: submissionMonth(now),
      留资市场: env.DEPLOY_REGION?.toLowerCase() === 'global' ? '海外' : '国内',
      留资入口: formData.entrance?.trim(),
    },
  }, { params: { client_token: receiptToken } })
  return requireFeishuSuccess(data).record
}

async function getCrmFields(request: AxiosInstance) {
  type Field = { field_name: string; property?: { options?: { id?: string; name: string }[] } }
  type FieldPage = { items?: Field[]; has_more?: boolean; page_token?: string }
  const fields = new Map<string, Field>()
  let pageToken: string | undefined
  do {
    const { data } = await request.get<FeishuResponse<FieldPage>>('../fields', {
      params: { page_size: 100, page_token: pageToken },
    })
    const page = requireFeishuSuccess(data)
    for (const field of page.items ?? []) fields.set(field.field_name, field)
    if (page.has_more && (!page.page_token || page.page_token === pageToken)) {
      throw new Error('Feishu field pagination did not advance')
    }
    pageToken = page.has_more ? page.page_token : undefined
  } while (pageToken)

  // Use the live labels during an in-place rename in Feishu.
  const companyEmailField = ['邮箱', '企业邮箱'].find((name) => fields.has(name))
  if (!companyEmailField) throw new Error('Feishu CRM company email field is not configured')
  const statusOptions = fields.get('状态')?.property?.options
  // The production option keeps its ID when business users rename the stage.
  const pendingStatus = statusOptions?.find(({ id }) => id === 'opt5rmRWxl')?.name ??
    ['待致电确认', '待处理留资', '新留资'].find((name) =>
      statusOptions?.some((option) => option.name === name),
    )
  const recentLeadTimeField = ['最近留资时间', '留资时间'].find((name) => fields.has(name))
  if (!recentLeadTimeField) throw new Error('Feishu CRM lead time field is not configured')
  return { fieldNames: new Set(fields.keys()), companyEmailField, pendingStatus, recentLeadTimeField, hasLeadTime: fields.has('留资时间') }
}

async function saveCustomer(
  request: AxiosInstance,
  formData: FormData,
  submissionId: string,
  now: number,
): Promise<string> {
  const { fieldNames, companyEmailField, pendingStatus, recentLeadTimeField, hasLeadTime } = await getCrmFields(request)
  const lookupFields = ['手机号', companyEmailField, '预约邮箱', '公司全称', '预约提交ID']
  const phone = normalizePhone(formData.phone)
  const emails = contactEmails(formData.email ?? '', formData.companyEmail ?? '')
  const company = normalizeCompany(formData.company ?? '')
  const matches: { record: CrmRecord; conflict: boolean }[] = []
  let pageToken: string | undefined

  do {
    const { data: response } = await request.post<FeishuResponse<RecordPage>>(
      '/search',
      { field_names: lookupFields, automatic_fields: false },
      { params: { page_size: 500, page_token: pageToken } },
    )
    const page = requireFeishuSuccess(response)
    for (const record of page.items ?? []) {
      const ids = readText(record, '预约提交ID').split(/\s+/)
      if (ids.includes(submissionId)) return record.record_id
      const rowPhone = normalizePhone(readText(record, '手机号'))
      const rowEmails = contactEmails(readText(record, companyEmailField), readText(record, '预约邮箱'))
      const sameEmail = rowEmails.some((value) => emails.includes(value))
      const samePhone = Boolean(phone && rowPhone === phone)
      if (!sameEmail && !samePhone) continue

      const rowCompany = normalizeCompany(readText(record, '公司全称'))
      const conflict = Boolean(
        (phone && rowPhone && phone !== rowPhone) ||
        (emails.length && rowEmails.length && !sameEmail) ||
        (company && rowCompany && !company.includes(rowCompany) && !rowCompany.includes(company)),
      )
      matches.push({ record, conflict })
    }
    if (page.has_more && (!page.page_token || page.page_token === pageToken)) {
      throw new Error('Feishu CRM pagination did not advance')
    }
    pageToken = page.has_more ? page.page_token : undefined
  } while (pageToken)

  if (matches.length === 1 && !matches[0].conflict) {
    const { record } = matches[0]
    const fields = {
      [recentLeadTimeField]: now,
      预约提交ID: [readText(record, '预约提交ID'), submissionId].filter(Boolean).join('\n'),
    }
    const { data } = await request.put<FeishuResponse<unknown>>(`/${record.record_id}`, { fields })
    requireFeishuSuccess(data)
    return record.record_id
  }

  if (!matches.length && !pendingStatus) {
    throw new Error('Feishu CRM pending lead status is not configured')
  }
  const fields = {
    ...toCrmFields(formData, companyEmailField, fieldNames),
    预约提交ID: submissionId,
    [recentLeadTimeField]: now,
    ...(hasLeadTime && recentLeadTimeField !== '留资时间' ? { 留资时间: now } : {}),
    首联状态: '待联系',
    ...(matches.length ? { 预约匹配核对: '待核对' } : { 状态: pendingStatus }),
  }
  const { data } = await request.post<FeishuResponse<{ record: CrmRecord }>>('', { fields }, {
    params: { client_token: submissionId },
  })
  return requireFeishuSuccess(data).record.record_id
}
