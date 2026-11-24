'use client'

import { useMemo } from 'react'
import { useCountry } from '@/providers/Country'
import { useLanguage } from '@/providers/Language'
import { useQuotationStore } from '@/providers/QuotationStore'
import { formatWithToLocaleString } from '@/utilities/formatPrice'

import { useTranslation } from '@/app/i18n/client'

import {
  calcPrivateBasicMaintenance,
  calcPrivateLicenseFee,
  EAdvancedModules,
  EPrivateImplProducts,
  IModuleGroup,
  IModules,
  isSaasProductSelected,
  useAdvancedModuleGroups,
  useBasicConfigs,
  useCustomServiceRoleOptions,
  usePricing,
} from './config'
import {
  AI_POINTS_DEFAULT_OPTION,
  AI_POINTS_PER_PACK,
  BillingMode,
  calcAiPointsUnitPrice,
  EGeaBaseModules,
  getPrivateImplPrice,
  PRIVATE_DEFAULT_AI_POINTS,
} from './enums'
import {
  calcMemberSeatsCost,
  calcStorageCost,
  getSeatPricingMode,
  getSeatTier,
} from './seatStorage'
import { getModuleSku } from './skuMap'
import { TabEnum } from './types'

export interface QuoteDetailRow {
  name: React.ReactNode
  quantity: string
  unit?: string
  subtotal?: number | string
  bold?: boolean
  isSection?: boolean
  isModule?: boolean
  des?: string
  previewDes?: string
  key?: string
  /** 刊例 SKU，前端可不展示 */
  sku?: string
  groupId?: string
  billingMode?: BillingMode
  oneTime?: boolean
}

export interface QuoteDetailRowFormatted {
  name: React.ReactNode
  quantity: string
  unit?: string
  subtotal?: string
  /** 该行小计的数值（已乘订阅年限），用于「优惠折扣」列计算 */
  amount?: number
  bold?: boolean
  isSection?: boolean
  isModule?: boolean
  des?: string
  previewDes?: string
  key?: string
  /** 刊例 SKU，前端可不展示 */
  sku?: string
  groupId?: string
  billingMode?: BillingMode
  oneTime?: boolean
  /** 该行「优惠折扣」列的默认系数（实施费恒为 1，定制服务跟随定制折扣） */
  discountFactor?: number
  /** 该行折扣不可编辑 */
  discountLocked?: boolean
  minimumDiscountFactor?: number
}

export interface QuoteDetailData {
  effectiveBillingModes: Partial<Record<string, BillingMode>>
  rows: QuoteDetailRowFormatted[]
  allModules: QuoteDetailRow[]
  subtotal: string
  total: string
  years: number
  totalNumPerYear: number
  basicCostPerYear: number
  discountTotal?: string
  /** 折前总价（未税）数值 */
  noTaxTotalNum: number
  /** 折后总价（未税）数值，已叠加逐行折扣 */
  discountTotalNum: number
  hasSSOType: EAdvancedModules[]
  /** 用于赠送门槛判断：不含赠送模块的 SaaS 年价（再乘整体折扣得折后总价） */
  saasPaidTotalPerYear: number
  /** 拓展模块已勾选（非赠送）年费合计 */
  extensionCostPerYear: number
  /** 私有化授权费基数：模块费 + 席位费（不含存储 / AI 点数） */
  saasLicenseBasePerYear: number
  /** 私有化一次性实施费用合计 */
  privateOneTimeTotal: number
  /** 定制服务一次性费用合计 */
  customOneTimeTotal: number
}

/** 基础配置里支持「合并到主报价」的项（席位见 SEAT_UNMERGE_KEY） */
export const MERGEABLE_BASIC_KEYS = {
  AI_POINTS_PACK: EGeaBaseModules.AI_POINTS_PACK as string,
  STORAGE: 'storageSpace',
  AI_POINTS: 'aiPoints',
} as const

/**
 * 成员席位默认就并入主报价行，所以这里存的是「取消合并」标记：
 * set 中不含该 key = 合并（历史报价的默认行为）。
 */
export const SEAT_UNMERGE_KEY = 'memberSeatsUnmerged'

/** 存储空间在报价单中可能拆出的行 key */
const STORAGE_ROW_KEYS = [
  'storageSpace',
  'coldHotStorageFee',
  'chinaHotStorage',
  'chinaColdStorage',
  'overseasHotStorage',
  'overseasColdStorage',
  'chinaStorage',
  'overseasStorage',
]

/** 私有化部署实施行：一次性实施费不打折 */
const PRIVATE_IMPL_ROW_KEYS: string[] = Object.values(EPrivateImplProducts)

const getBillingMode = (key: string, modes: Partial<Record<string, BillingMode>>): BillingMode =>
  modes[key] ?? 'paid'

const clampModuleDiscount = (val: number) => Math.min(10, Math.max(1, Math.round(val * 10) / 10))

/** 折扣 / 赠送模块在名称后追加橘色标注，如「元数据自定义字段（1 折）」 */
const withBillingSuffix = (name: React.ReactNode, suffix?: string): React.ReactNode => {
  if (!suffix) return name
  return (
    <>
      {name}
      <span className="text-[#FA8C16]">（{suffix}）</span>
    </>
  )
}

const resolveUnitPrice = (
  key: string,
  listPrice: number,
  mode: BillingMode,
  overrides: Partial<Record<string, number>>,
): number => {
  if (mode === 'gift') return 0
  if (mode === 'discount') {
    const rate = overrides[key]
    if (typeof rate === 'number')
      return (
        listPrice *
        (Math.max(key === EGeaBaseModules.AI_POINTS_PACK ? 8 : 1, clampModuleDiscount(rate)) / 10)
      )
    return listPrice
  }
  return listPrice
}

export const useQuoteDetailData = (): QuoteDetailData => {
  const {
    activeTab,
    advancedConfig,
    advancedModules,
    privateConfig,
    privateImplProducts,
    customServices,
    basicConfig,
    subscriptionYears,
    geaPlanType,
    discount,
    customDiscount,
    rowDiscounts,
    moduleBillingModes: storedBillingModes,
    moduleVariants,
    moduleMultiSelections,
    advancedModulePriceOverrides,
    mergedToBasicModules,
    gaTagOption,
    cdnTagOption,
  } = useQuotationStore()
  let moduleBillingModes = advancedConfig.geaContext
    ? { ...storedBillingModes, [EGeaBaseModules.AI_POINTS_PACK]: 'paid' as BillingMode }
    : storedBillingModes
  const { isInChina } = useCountry()
  const { language } = useLanguage()
  const { t } = useTranslation('quotation')
  const basicConfigs = useBasicConfigs()
  const moduleGroups = useAdvancedModuleGroups()

  /** 存储空间在报价单里可能拆成冷/热、境内/境外多行，统一跟随「存储空间」的合并开关 */
  const isMergedToBasic = (rowKey: string): boolean => {
    if ([EGeaBaseModules.AI_POINTS_PACK as string, 'aiPoints'].includes(rowKey)) return false
    if (mergedToBasicModules.has(rowKey as EAdvancedModules)) return true
    return (
      STORAGE_ROW_KEYS.includes(rowKey) &&
      mergedToBasicModules.has(MERGEABLE_BASIC_KEYS.STORAGE as EAdvancedModules)
    )
  }

  /** 折扣 / 赠送模块在报价单名称后的橘色标注文案 */
  const billingSuffix = (row: QuoteDetailRow): string | undefined => {
    if (!row.key) return undefined
    if (row.billingMode === 'gift') return t('billing.gift')
    if (row.billingMode !== 'discount') return undefined
    const rate = advancedModulePriceOverrides[row.key as EAdvancedModules]
    if (typeof rate !== 'number') return t('billing.discount')
    const value = clampModuleDiscount(rate)
    return language === 'zh-CN' || language === 'zh-TW'
      ? `${value}${t('discount.unit')}`
      : `${Math.round((10 - value) * 10)}% off`
  }
  const visibleModuleGroups = useMemo(
    () =>
      moduleGroups.filter((group) => {
        const base = group.baseProduct ?? 'dam'
        if (base === 'dam') return advancedConfig.geaDam
        if (base === 'gea') return advancedConfig.geaContext
        return true
      }),
    [moduleGroups, advancedConfig.geaDam, advancedConfig.geaContext],
  )
  const customRoleOptions = useCustomServiceRoleOptions()
  const {
    pricing,
    moduleNames,
    prefix,
    ssoTypeNames,
    allSSOType,
    giftThreshold: aiGiftThreshold,
  } = usePricing()
  const advancedPricing = pricing.advanced.modules

  const calculate = (): QuoteDetailData => {
    /** GEA 套餐选择 POC 时，Advanced 页签整体按月计价（月价 = 年价 / 12，保留 2 位小数） */
    const isGeaPoc = geaPlanType === 'poc' && activeTab === TabEnum.ADVANCED
    /** 年价 -> 月价：先按 2 位小数取整，再乘选择的月份，保证「单价 × 数量 = 小计」对得上 */
    const monthlyUnitPrice = (annual: number) => Math.round((annual / 12) * 100) / 100
    /** 该行/总价按订阅周期折算：正式套餐乘年数；POC 先算月价（2 位小数）再乘月数 */
    const applyDuration = (annual: number) =>
      isGeaPoc ? monthlyUnitPrice(annual) * subscriptionYears : annual * subscriptionYears

    /** 小项行的数量/单价展示始终按年，不随 POC 变化；仅套餐头行、总价随 POC 折算 */
    const getYear = (years: number) => {
      if (years > 1) return `${years} ${t('years')}`
      return `1 ${t('year')}`
    }

    /** 套餐头行（GEA 企业上下文系统）数量：POC 显示选择的月份，正式套餐显示年份 */
    const getPlanDuration = (count: number) => {
      if (isGeaPoc) return `${count} ${count > 1 ? t('months') : t('month')}`
      return getYear(count)
    }

    const renderCost = (cost: number, oneTime?: boolean) => {
      if (cost === 0) return t('free')
      if (oneTime) return `${prefix}${formatWithToLocaleString(cost)}`
      return `${prefix}${formatWithToLocaleString(cost)}${t('per.year')}`
    }

    const rows: QuoteDetailRow[] = []
    let allModules: QuoteDetailRow[] = []
    let basicCostPerYear = 0
    let privatePerYear = 0
    let privateOneTimeTotal = 0
    let customOneTimeTotal = 0
    let hasSSOType: EAdvancedModules[] = []
    let extensionCostPerYear = 0
    let saasLicenseBasePerYear = 0
    /** 定制服务行：折扣跟随【定制服务】页签的 customDiscount */
    const customServiceRowKeys = new Set<string>()
    /** 「合并到主报价」的模块把价格并入这一行（DAM，未选则 GEA） */
    let mergeTargetRowIndex: number | undefined

    const calcModuleLine = (
      module: IModules,
      opts?: { forceSelected?: boolean },
    ): QuoteDetailRow | null => {
      const {
        key,
        label,
        price,
        noCheckBox,
        variantOptions,
        multiOptions,
        oneTime,
        min,
        unit,
        sku,
      } = module
      if (price === undefined || price === null) return null
      // 纯容器（无自身计价）：展开子项由调用方处理；带 multiOptions / 数量的 noCheckBox 仍需计价
      if (
        noCheckBox &&
        key !== EAdvancedModules.ENTERPRISE_SSO &&
        key !== EAdvancedModules.GA_CONTAINER &&
        !multiOptions?.length &&
        min === undefined
      ) {
        return null
      }

      const mode = getBillingMode(key, moduleBillingModes)
      const selected =
        opts?.forceSelected ||
        (key === EAdvancedModules.ENTERPRISE_SSO
          ? allSSOType.some((s) => !!advancedModules[s])
          : key === EAdvancedModules.GA_CONTAINER
            ? !!advancedModules[EAdvancedModules.CDN_GLOBAL] ||
              !!advancedModules[EAdvancedModules.GA]
            : !!advancedModules[key])

      const resolveLineSku = (fallback?: string) => fallback ?? sku ?? getModuleSku(key)

      // Variant modules
      if (variantOptions?.length) {
        const variantValue = moduleVariants[key] ?? variantOptions[0].value
        const variant = variantOptions.find((v) => v.value === variantValue) ?? variantOptions[0]
        const unitPrice = resolveUnitPrice(key, variant.price, mode, advancedModulePriceOverrides)
        return {
          key,
          sku: resolveLineSku(variant.sku),
          name: `${label}（${variant.label}）`,
          quantity: oneTime ? '1' : getYear(selected ? subscriptionYears : 1),
          unit: mode === 'gift' ? t('free') : renderCost(unitPrice, oneTime),
          subtotal: selected ? (mode === 'gift' ? t('free') : unitPrice) : unitPrice,
          isModule: true,
          billingMode: mode,
          notBuy: !selected,
        } as QuoteDetailRow & { notBuy?: boolean }
      }

      // Multi-select channel / feature priced per selection
      if (
        multiOptions?.length &&
        (key === EAdvancedModules.SOCIAL_CHANNELS ||
          key === EAdvancedModules.ECOM_CHANNELS ||
          key === EAdvancedModules.REGIONAL_COMPLIANCE ||
          key === EAdvancedModules.FEATURE_LIBRARY)
      ) {
        const selectedOpts = moduleMultiSelections[key] ?? []
        const count = selectedOpts.length
        const unitPrice = resolveUnitPrice(key, price, mode, advancedModulePriceOverrides)
        const cost = unitPrice * Math.max(count, 0)
        const names = selectedOpts
          .map((v) => multiOptions.find((o) => o.value === v)?.label)
          .filter(Boolean)
          .join(', ')
        const selectedSkus = selectedOpts
          .map((v) => multiOptions.find((o) => o.value === v)?.sku)
          .filter(Boolean) as string[]
        const isSelected = count > 0 || !!advancedModules[key]
        return {
          key,
          sku: selectedSkus.length ? selectedSkus.join(',') : resolveLineSku(),
          name: names ? `${label}（${names}）` : label,
          quantity: oneTime
            ? String(Math.max(count, 1))
            : getYear(isSelected ? subscriptionYears : 1),
          unit:
            mode === 'gift'
              ? t('free')
              : `${prefix}${formatWithToLocaleString(unitPrice)}${unit ?? t('per.year')}`,
          subtotal: isSelected ? (mode === 'gift' ? t('free') : cost) : cost,
          isModule: true,
          billingMode: mode,
          notBuy: !isSelected,
        } as QuoteDetailRow & { notBuy?: boolean }
      }

      // SSO container
      if (key === EAdvancedModules.ENTERPRISE_SSO) {
        hasSSOType = allSSOType.filter((v) => !!advancedModules[v])
        const unitPrice = resolveUnitPrice(key, price, mode, advancedModulePriceOverrides)
        const cost = hasSSOType.length * unitPrice
        const ssoSkus = (hasSSOType.length > 0 ? hasSSOType : allSSOType)
          .map((v) => getModuleSku(v))
          .filter(Boolean) as string[]
        return {
          key,
          sku: ssoSkus.join(',') || undefined,
          name: `${label}(${(hasSSOType.length > 0 ? hasSSOType : allSSOType).map((v) => ssoTypeNames[v]).join(', ')})`,
          quantity: getYear(hasSSOType.length ? subscriptionYears : 1),
          unit: `${prefix}${formatWithToLocaleString(unitPrice)}${t('sso.unit')}`,
          subtotal: cost,
          isModule: true,
          billingMode: mode,
          notBuy: !hasSSOType.length,
        } as QuoteDetailRow & { notBuy?: boolean }
      }

      // GA container
      if (key === EAdvancedModules.GA_CONTAINER) {
        const parts: string[] = []
        const skus: string[] = []
        let totalCost = 0
        let hasSelected = false
        const cdnNum = Number(advancedModules[EAdvancedModules.CDN_GLOBAL]) || 0
        const gaNum = Number(advancedModules[EAdvancedModules.GA]) || 0
        if (cdnNum > 0) {
          const p = resolveUnitPrice(
            EAdvancedModules.CDN_GLOBAL,
            advancedPricing[EAdvancedModules.CDN_GLOBAL] ?? 30000,
            getBillingMode(EAdvancedModules.CDN_GLOBAL, moduleBillingModes),
            advancedModulePriceOverrides,
          )
          parts.push(`${t('ga.cdnOss')}(${cdnNum * 10}TB)`)
          const s = getModuleSku(EAdvancedModules.CDN_GLOBAL)
          if (s) skus.push(s)
          totalCost += p * cdnNum
          hasSelected = true
        }
        if (gaNum > 0) {
          const p = resolveUnitPrice(
            EAdvancedModules.GA,
            advancedPricing[EAdvancedModules.GA] ?? 90000,
            getBillingMode(EAdvancedModules.GA, moduleBillingModes),
            advancedModulePriceOverrides,
          )
          parts.push(`${t('ga.dedicatedLine')}(${gaNum * 10}TB)`)
          const s = getModuleSku(EAdvancedModules.GA)
          if (s) skus.push(s)
          totalCost += p * gaNum
          hasSelected = true
        }
        return {
          key,
          sku: skus.join(',') || undefined,
          name: parts.length ? `${label}(${parts.join(', ')})` : label,
          quantity: getYear(hasSelected ? subscriptionYears : 1),
          unit: renderCost(totalCost),
          subtotal: totalCost,
          isModule: true,
          notBuy: !hasSelected,
        } as QuoteDetailRow & { notBuy?: boolean }
      }

      // AI auto tag (module + optional feature library already separate)
      if (key === EAdvancedModules.AI_AUTO_TAG) {
        const unitPrice = resolveUnitPrice(
          key,
          advancedPricing[EAdvancedModules.AI_AUTO_TAG_MODULE] ?? price,
          mode,
          advancedModulePriceOverrides,
        )
        return {
          key,
          sku: resolveLineSku(),
          name: label,
          quantity: getYear(selected ? subscriptionYears : 1),
          unit: mode === 'gift' ? t('free') : renderCost(unitPrice),
          subtotal: selected ? (mode === 'gift' ? t('free') : unitPrice) : unitPrice,
          isModule: true,
          billingMode: mode,
          des: module.hint,
          notBuy: !selected,
        } as QuoteDetailRow & { notBuy?: boolean }
      }

      // Quantity modules：未勾选（数值为 0）不计价，min 仅约束勾选后的下限
      const isNumeric = typeof advancedModules[key] === 'number'
      const qty = isNumeric ? Number(advancedModules[key]) : selected ? 1 : 0
      const isSelected = isNumeric ? qty > 0 : selected
      let listPrice = price
      // legacy tag multipliers for GA/CDN if still present
      if (key === EAdvancedModules.CDN_TRAFFIC && cdnTagOption === '5TB') listPrice = price * 0.5
      if (key === EAdvancedModules.GA && gaTagOption === '5TB') listPrice = price * 0.5

      const unitPrice = resolveUnitPrice(key, listPrice, mode, advancedModulePriceOverrides)
      const multiplier = isNumeric ? (qty > 0 ? Math.max(qty, min ?? 0) : 0) : selected ? 1 : 0
      const cost = unitPrice * multiplier

      return {
        key,
        sku: resolveLineSku(),
        name: label,
        quantity: oneTime
          ? String(Math.max(multiplier, 1))
          : isNumeric
            ? `${multiplier} × ${getYear(isSelected ? subscriptionYears : 1)}`
            : getYear(isSelected ? subscriptionYears : 1),
        unit: mode === 'gift' ? t('free') : renderCost(unitPrice, oneTime),
        subtotal: isSelected ? (mode === 'gift' ? t('free') : cost) : unitPrice,
        isModule: true,
        billingMode: mode,
        des: module.hint,
        notBuy: !isSelected,
      } as QuoteDetailRow & { notBuy?: boolean }
    }

    if (activeTab === TabEnum.BASIC) {
      const packageBasic = basicConfig
      const pricingBasic = pricing.basic

      rows.push({
        name: t('basic.edition'),
        quantity: `${subscriptionYears} ${subscriptionYears > 1 ? t('years') : t('year')}`,
        bold: true,
        isSection: true,
      })

      basicConfigs.forEach(({ key, title, hint }) => {
        let quantity = ''
        let cost = 0
        if (key === 'memberSeats') {
          quantity = `${packageBasic.memberSeats} ${t('seats')}`
          cost = packageBasic.memberSeats * pricingBasic.memberSeatPrice
        } else if (key === 'storageSpace') {
          quantity = `${packageBasic.storageSpace}GB`
          cost = packageBasic.storageSpace * pricingBasic.storageSpacePrice
        } else if (key === 'aiPoints') {
          quantity = `${packageBasic.aiPoints} ${t('ai.AutoTagEngine.unit')}${packageBasic.aiPoints > 1 ? t('ai.AutoTagEngine.unit.s') : ''} \n(${formatWithToLocaleString(100000 * packageBasic.aiPoints)}${t('expansion.points')})`
          cost = Math.round(packageBasic.aiPoints * pricingBasic.aiPointsPrice)
        }

        basicCostPerYear += cost
        if (cost > 0) {
          rows.push({
            key,
            name: title,
            quantity,
            des: hint.at(-1),
            unit: renderCost(
              cost /
                (key === 'memberSeats'
                  ? packageBasic.memberSeats
                  : key === 'storageSpace'
                    ? packageBasic.storageSpace
                    : packageBasic.aiPoints),
            ),
            subtotal: cost,
          })
        }
      })
    } else {
      // 企业版 SaaS 明细：无论当前在 SaaS / 私有化 / 定制服务页签，都始终展示
      const packageBasic = advancedConfig
      const pricingBasic = pricing.advanced

      rows.push({
        name: t('gea.plan'),
        quantity: getPlanDuration(subscriptionYears),
        bold: true,
        isSection: true,
      })

      /**
       * 成员席位默认合并进 DAM 数字资产管理；未选 DAM 时合并进 GEA OS + Context System。
       * 两者都未选时（理论上不会发生）仍单独成行。
       */
      const memberSeatsCost = calcMemberSeatsCost(packageBasic, pricingBasic)
      const seatsMerged = !mergedToBasicModules.has(SEAT_UNMERGE_KEY as EAdvancedModules)
      const seatMergeTarget: EGeaBaseModules | undefined = !seatsMerged
        ? undefined
        : advancedConfig.geaDam
          ? EGeaBaseModules.DAM
          : advancedConfig.geaContext
            ? EGeaBaseModules.GEA_CONTEXT
            : undefined

      if (advancedConfig.geaDam) {
        const mode = getBillingMode(EGeaBaseModules.DAM, moduleBillingModes)
        const price = resolveUnitPrice(
          EGeaBaseModules.DAM,
          pricing.advanced.damPrice,
          mode,
          advancedModulePriceOverrides,
        )
        const merged = seatMergeTarget === EGeaBaseModules.DAM ? memberSeatsCost : 0
        const lineTotal = (mode === 'gift' ? 0 : price) + merged
        basicCostPerYear += lineTotal
        // DAM 行即主报价行，其它项「合并到主报价」时并入此行
        mergeTargetRowIndex = rows.length
        rows.push({
          key: EGeaBaseModules.DAM,
          sku: getModuleSku(EGeaBaseModules.DAM),
          name: t('gea.dam'),
          quantity: getYear(subscriptionYears),
          unit: mode === 'gift' && !merged ? t('free') : renderCost(lineTotal),
          subtotal: mode === 'gift' && !merged ? t('free') : lineTotal,
          billingMode: mode,
        })
      }
      if (advancedConfig.geaContext) {
        const mode = getBillingMode(EGeaBaseModules.GEA_CONTEXT, moduleBillingModes)
        const price = resolveUnitPrice(
          EGeaBaseModules.GEA_CONTEXT,
          pricing.advanced.geaContextPrice,
          mode,
          advancedModulePriceOverrides,
        )
        const merged = seatMergeTarget === EGeaBaseModules.GEA_CONTEXT ? memberSeatsCost : 0
        const lineTotal = (mode === 'gift' ? 0 : price) + merged
        basicCostPerYear += lineTotal
        // 未选 DAM 时，GEA 行作为主报价行
        if (mergeTargetRowIndex === undefined) mergeTargetRowIndex = rows.length
        rows.push({
          key: EGeaBaseModules.GEA_CONTEXT,
          sku: getModuleSku(EGeaBaseModules.GEA_CONTEXT),
          name: t('gea.context'),
          quantity: getYear(subscriptionYears),
          unit: mode === 'gift' && !merged ? t('free') : renderCost(lineTotal),
          subtotal: mode === 'gift' && !merged ? t('free') : lineTotal,
          billingMode: mode,
        })
      }
      const aiPackMode = getBillingMode(EGeaBaseModules.AI_POINTS_PACK, moduleBillingModes)
      // 私有化部署单独配置 AI 点数包，SaaS 侧只保留赠送的点数行
      if (advancedConfig.geaAiPointsPack > 0) {
        const mode = aiPackMode
        const unitPrice = resolveUnitPrice(
          EGeaBaseModules.AI_POINTS_PACK,
          pricing.advanced.geaAiPackPrice,
          mode,
          advancedModulePriceOverrides,
        )
        const cost = unitPrice * advancedConfig.geaAiPointsPack
        basicCostPerYear += mode === 'gift' ? 0 : cost
        rows.push({
          key: EGeaBaseModules.AI_POINTS_PACK,
          sku: getModuleSku(EGeaBaseModules.AI_POINTS_PACK),
          name: t('gea.aiPointsPack'),
          quantity: `${advancedConfig.geaAiPointsPack} ${t('ai.AutoTagEngine.unit')}`,
          unit: mode === 'gift' ? t('free') : renderCost(unitPrice),
          subtotal: mode === 'gift' ? t('free') : cost,
          billingMode: mode,
        })
      }

      basicConfigs.forEach(({ key, title, hint }) => {
        if (key === 'memberSeats') {
          // 已合并进 DAM / GEA 行，不再单独成行
          if (seatMergeTarget) return
          const cost = memberSeatsCost
          basicCostPerYear += cost
          if (cost > 0) {
            const isTier = getSeatPricingMode(packageBasic) === 'byTier'
            rows.push({
              key,
              sku: isTier ? getModuleSku(`seat.${getSeatTier(packageBasic)}`) : getModuleSku(key),
              name: title,
              quantity: isTier
                ? t(`seat.tier.${getSeatTier(packageBasic)}`)
                : `${packageBasic.memberSeats} ${t('seats')}`,
              des: hint.at(-1),
              unit: isTier ? renderCost(cost) : renderCost(pricingBasic.memberSeatPrice),
              subtotal: cost,
            })
          }
          return
        }

        if (key === 'storageSpace') {
          // 私有化部署不含存储空间，不计价也不出现在报价单
          if (privateConfig.enabled) return
          if (packageBasic.enableColdHotStorage) {
            const fee = pricingBasic.coldHotStorageFee
            basicCostPerYear += fee
            if (fee > 0) {
              rows.push({
                key: 'coldHotStorageFee',
                sku: getModuleSku('coldHotStorageFee'),
                name: t('storage.coldHot'),
                quantity: '1',
                unit: renderCost(fee),
                subtotal: fee,
              })
            }
            const pushStorageLine = (
              rowKey: string,
              name: string,
              qty: number,
              unitPrice: number,
            ) => {
              if (qty <= 0) return
              const lineCost = qty * unitPrice
              basicCostPerYear += lineCost
              rows.push({
                key: rowKey,
                sku: getModuleSku(rowKey) ?? getModuleSku(key),
                name,
                quantity: `${qty}TB`,
                unit: renderCost(unitPrice),
                subtotal: lineCost,
              })
            }
            pushStorageLine(
              'chinaHotStorage',
              `${t('storage.china')} · ${t('storage.hot.full')}`,
              packageBasic.chinaHotStorage ?? 0,
              pricingBasic.chinaHotStoragePrice,
            )
            pushStorageLine(
              'chinaColdStorage',
              `${t('storage.china')} · ${t('storage.cold.full')}`,
              packageBasic.chinaColdStorage ?? 0,
              pricingBasic.chinaColdStoragePrice,
            )
            if (packageBasic.enableMultiRegionStorage) {
              pushStorageLine(
                'overseasHotStorage',
                `${t('storage.overseas')} · ${t('storage.hot.full')}`,
                packageBasic.overseasHotStorage ?? 0,
                pricingBasic.overseasHotStoragePrice,
              )
              pushStorageLine(
                'overseasColdStorage',
                `${t('storage.overseas')} · ${t('storage.cold.full')}`,
                packageBasic.overseasColdStorage ?? 0,
                pricingBasic.overseasColdStoragePrice,
              )
            }
            return
          }

          if (packageBasic.enableMultiRegionStorage) {
            const pushStorageLine = (
              rowKey: string,
              name: string,
              qty: number,
              unitPrice: number,
            ) => {
              if (qty <= 0) return
              const lineCost = qty * unitPrice
              basicCostPerYear += lineCost
              rows.push({
                key: rowKey,
                sku: getModuleSku(rowKey) ?? getModuleSku(key),
                name,
                quantity: `${qty}TB`,
                unit: renderCost(unitPrice),
                subtotal: lineCost,
              })
            }
            pushStorageLine(
              'chinaStorage',
              `${t('storage.china')} · ${t('storage.space')}`,
              packageBasic.chinaHotStorage ?? packageBasic.storageSpace ?? 0,
              pricingBasic.chinaHotStoragePrice,
            )
            pushStorageLine(
              'overseasStorage',
              `${t('storage.overseas')} · ${t('storage.space')}`,
              packageBasic.overseasHotStorage ?? 0,
              pricingBasic.overseasHotStoragePrice,
            )
            return
          }

          const cost = calcStorageCost(packageBasic, pricingBasic)
          basicCostPerYear += cost
          if (cost > 0) {
            rows.push({
              key,
              sku: getModuleSku(key),
              name: title,
              quantity: `${packageBasic.storageSpace}TB`,
              des: hint.at(-1),
              unit: renderCost(pricingBasic.storageSpacePrice),
              subtotal: cost,
            })
          }
          return
        }

        if (key === 'aiPoints') {
          // 单价随所选规格变化（刊例价对应 10 万点/份）
          const option = advancedConfig.aiPointsOption ?? AI_POINTS_DEFAULT_OPTION
          const unitPrice = calcAiPointsUnitPrice(pricingBasic.aiPointsPrice, option)
          const quantity = `${packageBasic.aiPoints} ${t('ai.AutoTagEngine.unit')}${packageBasic.aiPoints > 1 ? t('ai.AutoTagEngine.unit.s') : ''} \n(${formatWithToLocaleString(option * packageBasic.aiPoints)}${t('expansion.points')})`
          const cost = Math.round(packageBasic.aiPoints * unitPrice)
          basicCostPerYear += cost
          if (cost > 0) {
            rows.push({
              key,
              sku: getModuleSku(key),
              name: title,
              quantity,
              des: hint.at(-1),
              unit: renderCost(unitPrice),
              subtotal: cost,
            })
          }
        }
      })

      const collected: QuoteDetailRow[] = []

      const pushModuleTree = (module: IModules, group: IModuleGroup) => {
        if (module.noCheckBox && module.noPrice && module.subModules?.length) {
          module.subModules.forEach((sub) => pushModuleTree(sub, group))
          return
        }

        const line = calcModuleLine(module)
        if (line) {
          collected.push({ ...line, groupId: group.id })
        }

        if (module.subModules?.length && module.key === EAdvancedModules.AI_AUTO_TAG) {
          module.subModules.forEach((sub) => {
            const subLine = calcModuleLine(sub)
            if (subLine) collected.push({ ...subLine, groupId: group.id })
          })
        }
        if (module.subModules?.length && module.key === EAdvancedModules.AI_FEATURE_RECOGNITION) {
          module.subModules.forEach((sub) => {
            const subLine = calcModuleLine(sub)
            if (subLine) collected.push({ ...subLine, groupId: group.id })
          })
        }
        if (module.subModules?.length && module.key === EAdvancedModules.COMPLIANCE_CHECK) {
          module.subModules.forEach((sub) => {
            const subLine = calcModuleLine(sub)
            if (subLine) collected.push({ ...subLine, groupId: group.id })
          })
        }
      }

      visibleModuleGroups.forEach((group) => {
        group.modules.forEach((m) => pushModuleTree(m, group))
      })

      allModules = collected

      const purchased = collected.filter((v) => !(v as any).notBuy && v.key)

      if (purchased.length > 0) {
        rows.push({
          name: t('extension.modules'),
          quantity: '',
          unit: '',
          subtotal: '',
          isSection: true,
          bold: true,
        })

        // 走查：报价单不再展示 7 大模块分组标题，仅列出已购模块
        purchased.forEach((module) => {
          const cost = typeof module.subtotal === 'number' ? module.subtotal : 0
          rows.push(module)
          if (module.billingMode !== 'gift') {
            extensionCostPerYear += cost
          }
        })
      }

      /**
       * 「合并到主报价」：基础配置项与拓展模块统一处理 —— 行内只列名称，
       * 价格并入主报价行（DAM，未选则 GEA）。总价不变，仅展示位置变化。
       */
      if (mergeTargetRowIndex !== undefined) {
        let mergedCostPerYear = 0
        rows.forEach((row, index) => {
          if (index === mergeTargetRowIndex || !row.key) return
          if (!isMergedToBasic(row.key)) return
          if (row.billingMode !== 'gift' && typeof row.subtotal === 'number') {
            mergedCostPerYear += row.subtotal
          }
          rows[index] = { ...row, unit: undefined, subtotal: undefined }
        })
        if (mergedCostPerYear > 0) {
          const target = rows[mergeTargetRowIndex]
          const base = typeof target.subtotal === 'number' ? target.subtotal : 0
          const nextTotal = base + mergedCostPerYear
          rows[mergeTargetRowIndex] = {
            ...target,
            unit: renderCost(nextTotal),
            subtotal: nextTotal,
          }
        }
      }
    }

    // SaaS 授权费基数：DAM + GEA Context + 席位 + 拓展模块（不含存储 / AI 点数）
    {
      let licenseBase = 0
      if (advancedConfig.geaDam) {
        const mode = getBillingMode(EGeaBaseModules.DAM, moduleBillingModes)
        if (mode !== 'gift') {
          licenseBase += resolveUnitPrice(
            EGeaBaseModules.DAM,
            pricing.advanced.damPrice,
            mode,
            advancedModulePriceOverrides,
          )
        }
      }
      if (advancedConfig.geaContext) {
        const mode = getBillingMode(EGeaBaseModules.GEA_CONTEXT, moduleBillingModes)
        if (mode !== 'gift') {
          licenseBase += resolveUnitPrice(
            EGeaBaseModules.GEA_CONTEXT,
            pricing.advanced.geaContextPrice,
            mode,
            advancedModulePriceOverrides,
          )
        }
      }
      licenseBase += calcMemberSeatsCost(advancedConfig, pricing.advanced)
      licenseBase += extensionCostPerYear
      saasLicenseBasePerYear = licenseBase
    }

    /**
     * 加密部署包的授权费 = SaaS 年费本身，直接由 SaaS 明细行计价，不再单列「软件授权费」；
     * 源码部署包（×3）/ 永久买断另有定价，仍单列授权费行，此时 SaaS 行只展示不计价。
     */
    const saasRowsForGift = rows.slice()
    const licenseBilledBySaasRows =
      privateConfig.enabled &&
      privateConfig.licenseEnabled &&
      privateConfig.licenseType === 'encrypted'
    /** 私有化下不计入小计的 SaaS 行数（授权费单列时才排除） */
    const saasRowCount = licenseBilledBySaasRows ? 0 : rows.length

    // 私有化费用：开关开启即计入报价（不依赖当前页签）
    if (privateConfig.enabled) {
      rows.push({
        name: t('private.cloud.title'),
        quantity: getYear(subscriptionYears),
        bold: true,
        isSection: true,
      })

      if (privateConfig.licenseEnabled && !licenseBilledBySaasRows) {
        const licenseFee = calcPrivateLicenseFee(
          privateConfig.licenseType,
          saasLicenseBasePerYear,
          {
            perpetualBuyout: pricing.private.perpetualBuyout,
            sourceMultiplier: pricing.private.sourceMultiplier,
          },
        )
        const isPerpetual = privateConfig.licenseType === 'perpetual'
        if (!isPerpetual) privatePerYear += licenseFee
        else privateOneTimeTotal += licenseFee

        const licenseLabel =
          privateConfig.licenseType === 'encrypted'
            ? t('private.license.encrypted')
            : privateConfig.licenseType === 'source'
              ? t('private.license.source')
              : t('private.license.perpetual')

        rows.push({
          key: 'privateLicense',
          name: `${t('private.license.fee')}（${licenseLabel}）`,
          quantity: isPerpetual ? '1' : getYear(subscriptionYears),
          unit: renderCost(licenseFee, isPerpetual),
          subtotal: licenseFee,
          oneTime: isPerpetual,
          des: t('private.license.hint'),
        })
      }

      if (privateConfig.opsEnabled) {
        if (privateConfig.basicMaintenance) {
          const price = calcPrivateBasicMaintenance(
            saasLicenseBasePerYear,
            privateConfig.maintenanceStandard === 'custom' ? 0.15 : 0,
          )
          privatePerYear += price
          rows.push({
            key: 'privateBasicMaintenance',
            sku: getModuleSku('private.ops.basic'),
            name: t(
              privateConfig.maintenanceStandard === 'custom'
                ? 'private.ops.customSla'
                : 'private.ops.museSla',
            ),
            quantity: getYear(subscriptionYears),
            unit: renderCost(price),
            subtotal: price,
          })
        }
        if (privateConfig.versionIteration) {
          const price = pricing.private.iterationPrices[privateConfig.iterationFrequency] ?? 0
          const iterationListPrice =
            pricing.private.iterationListPrices[privateConfig.iterationFrequency] ?? price
          // 限时折扣档位（如一年4次 5 折）在名称后标注折扣
          const iterationRate =
            iterationListPrice > price && iterationListPrice > 0
              ? clampModuleDiscount((price / iterationListPrice) * 10)
              : undefined
          const iterationSuffix =
            iterationRate === undefined
              ? undefined
              : language === 'zh-CN' || language === 'zh-TW'
                ? `${iterationRate}${t('discount.unit')}`
                : `${Math.round((10 - iterationRate) * 10)}% off`
          privatePerYear += price
          rows.push({
            key: 'privateVersionIteration',
            sku: getModuleSku(`private.ops.iteration.${privateConfig.iterationFrequency}`),
            name: withBillingSuffix(
              `${t('private.ops.iteration')}（${t('private.ops.iteration.times', { times: privateConfig.iterationFrequency })}）`,
              iterationSuffix,
            ),
            quantity: getYear(subscriptionYears),
            unit: renderCost(price),
            subtotal: price,
          })
        }
      }

      if (
        privateConfig.aiPointsEnabled &&
        !advancedConfig.geaAiPointsPack &&
        !advancedConfig.aiPoints
      ) {
        const points = privateConfig.aiPointsOption ?? PRIVATE_DEFAULT_AI_POINTS
        const qty = privateConfig.aiPointsQty ?? 1
        const packs = points / AI_POINTS_PER_PACK
        // 单价按「份」计：一份即所选规格的点数
        const unitPrice = packs * pricing.advanced.geaAiPackPrice
        const price = unitPrice * qty
        privatePerYear += price
        rows.push({
          key: 'privateAiPoints',
          sku: getModuleSku('privateAiPoints'),
          name: t('private.aiPointsPack'),
          quantity: `${qty} ${t('ai.AutoTagEngine.unit')}${qty > 1 ? t('ai.AutoTagEngine.unit.s') : ''} \n(${t('gea.aiPointsPack.tag', { points: String(points / 10000) })})`,
          unit: renderCost(unitPrice),
          subtotal: price,
          // 概览只展示单价列，规格与份数并入描述，便于核对私有化里的配置
          des: `${t('gea.aiPointsPack.tag', { points: String(points / 10000) })} × ${qty} ${t('ai.AutoTagEngine.unit')}\n${t('gea.aiPointsPack.cycleHint')}`,
        })
      }

      if (privateConfig.implementationEnabled) {
        const implItems: { key: EPrivateImplProducts; label: string }[] = [
          { key: EPrivateImplProducts.DAM, label: t('gea.dam') },
          { key: EPrivateImplProducts.GEA_CONTEXT, label: t('gea.context') },
          { key: EPrivateImplProducts.MUSE_AI, label: t('module.museAI') },
          { key: EPrivateImplProducts.INGEN_OPS, label: t('module.ingenOps') },
          { key: EPrivateImplProducts.CLIPO_REMIX, label: t('module.clipoRemix') },
        ]

        const selectedImpl = implItems.filter(
          ({ key }) =>
            isSaasProductSelected(key, advancedConfig, advancedModules) ||
            !!privateImplProducts[key],
        )

        if (selectedImpl.length > 0) {
          rows.push({
            name: t('private.implementation.once'),
            quantity: '',
            unit: '',
            subtotal: '',
            isSection: true,
            bold: true,
          })
          selectedImpl.forEach(({ key, label }) => {
            const price = getPrivateImplPrice(
              key,
              pricing.private.implProducts,
              privateConfig.cloudProvider,
            )
            privateOneTimeTotal += price
            rows.push({
              key,
              sku: getModuleSku(key),
              name: label,
              quantity: '1',
              unit: renderCost(price, true),
              subtotal: price,
              oneTime: true,
              isModule: true,
            })
          })
        }
      }
    }

    const validCustomServices = customServices.filter((service) => service.name.trim())
    if (validCustomServices.length > 0) {
      rows.push({
        name: t('custom.service.section.pro'),
        quantity: '',
        unit: '',
        subtotal: '',
        isSection: true,
        bold: true,
      })

      const roleMap = new Map(customRoleOptions.map((option) => [option.value, option]))
      validCustomServices.forEach((service) => {
        const lineBlocks: string[] = []
        let serviceCost = 0
        let totalQuantity = 0

        service.roleLines.forEach((line) => {
          const option = roleMap.get(line.role)
          const roleName =
            line.role === 'custom' && line.customRoleName ? line.customRoleName : option?.label
          const price = option?.price ?? 0
          const cost = price * line.quantity
          serviceCost += cost
          totalQuantity += line.quantity

          const descriptions = service.roleByDetail
            ? service.details
                .filter((detail) => detail.id === line.detailId && detail.description.trim())
                .map((detail) => detail.description.trim())
            : service.details
                .filter((detail) => detail.description.trim())
                .map((detail) => detail.description.trim())

          const detailText = descriptions.join('；')
          const titleLine =
            detailText && roleName ? `${detailText}：${roleName}` : detailText || roleName || ''

          lineBlocks.push(
            [
              titleLine,
              `${prefix}${formatWithToLocaleString(price)}${t('custom.perPersonDay')} × ${line.quantity}${t('custom.personDay')}`,
            ]
              .filter(Boolean)
              .join('\n'),
          )
        })

        // 小计按刊例价计，定制折扣由「优惠折扣」列按 customDiscount 应用
        customOneTimeTotal += serviceCost
        customServiceRowKeys.add(service.id)
        rows.push({
          key: service.id,
          name: service.name,
          quantity: totalQuantity ? `${totalQuantity}${t('custom.personDay')}` : '',
          unit: undefined,
          subtotal: serviceCost,
          oneTime: true,
          des: lineBlocks.join('\n\n'),
        })
      })
    }

    const saasAnnual = basicCostPerYear + extensionCostPerYear
    // 私有化开启时 SaaS 年费已体现在「软件授权费」里，不再重复计入总价
    const pointKeys = [EGeaBaseModules.AI_POINTS_PACK as string, 'aiPoints', 'privateAiPoints']
    const isPointsRow = (v: QuoteDetailRow) => !!v.key && pointKeys.includes(v.key)
    const separatePointsAnnual = rows
      .slice(0, saasRowCount)
      .reduce(
        (sum, v) => sum + (isPointsRow(v) && typeof v.subtotal === 'number' ? v.subtotal : 0),
        0,
      )
    const annualTotal =
      (privateConfig.enabled && !licenseBilledBySaasRows ? separatePointsAnnual : saasAnnual) +
      privatePerYear
    const noTaxTotal = applyDuration(annualTotal) + privateOneTimeTotal + customOneTimeTotal

    /** 该行小计的数值（已乘订阅年限 / POC 下已按月折算） */
    const rowAmount = (v: QuoteDetailRow): number | undefined => {
      if (typeof v.subtotal !== 'number') return undefined
      if (v.oneTime || v.key === EAdvancedModules.PORTAL_THEME) return v.subtotal
      return applyDuration(v.subtotal)
    }

    /**
     * 折后小计：默认整体折扣；「优惠折扣」列被编辑过的行按其系数叠加差额。
     * 小计（未税）不受影响，仅折后小计变化。
     */
    const defaultFactor = (discount || 10) / 10
    /**
     * 每行的默认折扣系数：
     * 私有化部署实施费不参与打折（锁定 1）；定制服务跟随【定制服务】页签的折扣；其余跟随【优惠设置】。
     */
    const pointMinimumFactor = (v: QuoteDetailRow) => {
      const moduleRate =
        v.key === EGeaBaseModules.AI_POINTS_PACK && v.billingMode === 'discount'
          ? Math.max(
              8,
              clampModuleDiscount(
                advancedModulePriceOverrides[EGeaBaseModules.AI_POINTS_PACK] ?? 10,
              ),
            ) / 10
          : 1
      return Math.min(1, 0.8 / moduleRate)
    }
    const rowDefaultFactor = (v: QuoteDetailRow): number => {
      if (!v.key) return defaultFactor
      if (PRIVATE_IMPL_ROW_KEYS.includes(v.key) || (isPointsRow(v) && advancedConfig.geaContext))
        return 1
      if (isPointsRow(v)) return Math.max(defaultFactor, pointMinimumFactor(v))
      if (customServiceRowKeys.has(v.key)) return (customDiscount ?? 10) / 10
      return defaultFactor
    }
    /** 实施费固定 1 折扣系数，不允许在「优惠折扣」列改 */
    const isDiscountLocked = (v: QuoteDetailRow): boolean =>
      !!v.key &&
      (PRIVATE_IMPL_ROW_KEYS.includes(v.key) || (isPointsRow(v) && advancedConfig.geaContext))
    /** 私有化下不计入小计的 SaaS 行：也不参与「优惠折扣」列 */
    const isExcludedFromTotal = (index: number) =>
      privateConfig.enabled &&
      !licenseBilledBySaasRows &&
      index < saasRowCount &&
      !isPointsRow(rows[index])
    const rowDiscountDelta = rows.reduce((sum, v, index) => {
      if (!v.key || isExcludedFromTotal(index)) return sum
      const rowDefault = rowDefaultFactor(v)
      const override = isDiscountLocked(v) ? undefined : rowDiscounts[v.key]
      const factor =
        typeof override === 'number'
          ? Math.min(1, Math.max(isPointsRow(v) ? pointMinimumFactor(v) : 0, override))
          : rowDefault
      if (factor === defaultFactor) return sum
      const amount = rowAmount(v)
      if (amount === undefined) return sum
      return sum + amount * (factor - defaultFactor)
    }, 0)
    const discountTotal = noTaxTotal * defaultFactor + rowDiscountDelta

    // silence unused
    void moduleNames
    void basicConfig

    return {
      effectiveBillingModes: moduleBillingModes,
      rows: rows.map((v, index) => ({
        ...v,
        name: withBillingSuffix(v.name, billingSuffix(v)),
        // 不计入小计的 SaaS 行不显示「优惠折扣」输入
        amount: isExcludedFromTotal(index) ? undefined : rowAmount(v),
        discountFactor: rowDefaultFactor(v),
        discountLocked: isDiscountLocked(v),
        minimumDiscountFactor: isPointsRow(v) ? pointMinimumFactor(v) : 0,
        // POC 下小项行仍按年价展示（参考价），不随所选月份折算；仅总价按 POC 折算
        subtotal:
          typeof v.subtotal === 'string'
            ? v.subtotal
            : v.subtotal
              ? prefix +
                formatWithToLocaleString(
                  isGeaPoc && !v.oneTime && v.key !== EAdvancedModules.PORTAL_THEME
                    ? v.subtotal
                    : (rowAmount(v) ?? 0),
                )
              : undefined,
      })),
      allModules,
      subtotal: prefix + formatWithToLocaleString(noTaxTotal, isGeaPoc ? 2 : 0),
      total:
        prefix + formatWithToLocaleString(discountTotal * (isInChina ? 1.06 : 1), isGeaPoc ? 2 : 0),
      discountTotal: discount
        ? prefix + formatWithToLocaleString(discountTotal, isGeaPoc ? 2 : 0)
        : undefined,
      noTaxTotalNum: noTaxTotal,
      discountTotalNum: discountTotal,
      years: subscriptionYears,
      basicCostPerYear,
      extensionCostPerYear,
      totalNumPerYear: annualTotal + (privateOneTimeTotal + customOneTimeTotal) / subscriptionYears,
      hasSSOType,
      /** 赠送门槛仅看 SaaS 付费年价，不含私有化 */
      saasPaidTotalPerYear: saasRowsForGift.reduce((sum, v) => {
        if (!v.key || v.oneTime || v.billingMode === 'gift' || typeof v.subtotal !== 'number')
          return sum
        const factor = isDiscountLocked(v)
          ? rowDefaultFactor(v)
          : Math.min(
              1,
              Math.max(
                isPointsRow(v) ? pointMinimumFactor(v) : 0,
                rowDiscounts[v.key] ?? rowDefaultFactor(v),
              ),
            )
        return sum + v.subtotal * factor
      }, 0),
      saasLicenseBasePerYear,
      privateOneTimeTotal,
      customOneTimeTotal,
    }
  }
  const quote = calculate()
  // Validate stored gift selections during calculation as well as in the editor.
  // Shared/history/export pages do not mount the editor's reset effect.
  const thresholds = new Map<string, number>([[EGeaBaseModules.AI_POINTS_PACK, aiGiftThreshold]])
  const collect = (modules: IModules[]) =>
    modules.forEach((module) => {
      if (module.giftEligible && module.giftThreshold)
        thresholds.set(module.key, module.giftThreshold)
      if (module.subModules) collect(module.subModules)
    })
  moduleGroups.forEach((group) => collect(group.modules))
  const invalid = [...thresholds].filter(
    ([key, threshold]) =>
      moduleBillingModes[key as EGeaBaseModules] === 'gift' &&
      quote.saasPaidTotalPerYear < threshold,
  )
  if (!invalid.length) return quote
  moduleBillingModes = { ...moduleBillingModes }
  invalid.forEach(([key]) => {
    moduleBillingModes[key as EGeaBaseModules] = 'paid'
  })
  return calculate()
}

/**
 * 「未选模块报价」候选行：未购买、未合并到基础报价、且不在正式报价行里的模块。
 * 供报价单表格与左侧的模块勾选弹窗共用，保证两边列表一致。
 */
export const useNotBuyRows = (rows: QuoteDetailData['rows']): QuoteDetailRow[] => {
  const { allModules, hasSSOType } = useQuoteDetailData()
  const { allSSOType } = usePricing()
  const { mergedToBasicModules, advancedModules } = useQuotationStore()
  const moduleGroups = useAdvancedModuleGroups()

  /** 子模块（版本档位）→ 父模块名称，用于「视频混剪 (Clipo Remix)-蜜蜂版」这类展示 */
  const parentLabelByKey = useMemo(() => {
    const map = new Map<string, string>()
    const walk = (modules: IModules[], parentLabel?: string) => {
      modules.forEach((m) => {
        if (parentLabel) map.set(m.key, parentLabel)
        if (m.subModules?.length) walk(m.subModules, m.label)
      })
    }
    moduleGroups.forEach((g) => walk(g.modules))
    return map
  }, [moduleGroups])

  const withParentName = (row: QuoteDetailRow): QuoteDetailRow => {
    const parent = row.key ? parentLabelByKey.get(row.key) : undefined
    if (!parent || typeof row.name !== 'string') return row
    // 子模块名已含父模块名（如「创意生产·批量套版」）时不再重复拼接
    const parentBase = parent.split(' (')[0]
    if (row.name.startsWith(parent) || row.name.startsWith(parentBase)) return row
    return { ...row, name: `${parent}-${row.name}` }
  }

  return allModules
    .filter((v) => {
      if (!v.key) return false
      // 排除合并到基础报价的模块（它们已购买，只是合并了）
      if (mergedToBasicModules.has(v.key as EAdvancedModules)) return false

      const notBuy = (v as QuoteDetailRow & { notBuy?: boolean }).notBuy
      if (!notBuy && advancedModules[v.key as EAdvancedModules]) return false

      if (v.key === EAdvancedModules.ENTERPRISE_SSO) {
        return hasSSOType.length < allSSOType.length
      }
      return !rows.find((item) => item.key === v.key)
    })
    .map(withParentName)
}

export const useExpandServices = () => {
  const { t } = useTranslation('quotation')
  const { isInChina } = useCountry()
  const { language } = useLanguage()

  const expansions = useMemo(
    () => [
      {
        name: t('expansion.memberSeats'),
        description: t('expansion.memberSeats.desc'),
        value: (isInChina ? '¥1,000' : '$300') + t('memberSeats.perYear'),
        unit: (isInChina ? '¥1,000' : '$300') + t('memberSeats.perYear'),
        quantity: `1 ${t('year')}`,
      },
      {
        name: t('expansion.storageSpace'),
        description: t('expansion.storageSpace.desc'),
        value: (isInChina ? '¥5,000/TB' : '$1,000/TB') + t('per.year'),
        unit: (isInChina ? '¥5,000/TB' : '$1,000/TB') + t('per.year'),
        quantity: `1 ${t('year')}`,
      },
      {
        name: t('expansion.aiPoints'),
        description: t('expansion.aiPoints.desc'),
        value:
          `${isInChina ? '¥20,000' : '$4,000'}${t('per.year')}\n /100,000` + t('expansion.points'),
        unit: (isInChina ? '¥20,000' : '$4,000') + '/' + t('ai.AutoTagEngine.unit'),
        quantity: `1 ${t('year')}${t('ai.AutoTagEngine.quantity', { value: language === 'zh-CN' ? 10 : (100000).toLocaleString() })}`,
      },
      {
        name: t('expansion.downloadData'),
        description: t('expansion.downloadData.desc'),
        value: isInChina ? '¥600/TB' : '$120/TB',
        unit: (isInChina ? '¥600' : '$120') + '/TB',
        quantity: `1 ${t('ai.AutoTagEngine.unit')}${t('expand.download.quantity', { value: '1TB' })}`,
      },
      {
        name: t('expansion.CDN'),
        description: t('expansion.CDN.desc'),
        value: isInChina ? '¥600/TB' : '$120/TB',
        unit: (isInChina ? '¥600' : '$120') + '/TB',
        quantity: `1 ${t('ai.AutoTagEngine.unit')}${t('expand.download.quantity', { value: '1TB' })}`,
      },
      ...(!isInChina
        ? []
        : [
            {
              name: t('expansion.baiduDrive'),
              description: t('expansion.baiduDrive.desc'),
              value: '¥600/TB',
              unit: '¥600/TB',
              quantity: `1 ${t('ai.AutoTagEngine.unit')}${t('expand.download.quantity', { value: '1TB' })}`,
            },
            {
              name: t('expansion.GA'),
              description: `${t('expansion.GA.cdnOss.desc')}\n${t('expansion.GA.dedicatedLine.desc')}`,
              // 数量 / 单价按 CDN、GA 两行分行展示
              value: '¥3,000/TB\n¥9,000/TB',
              unit: '¥3,000/TB\n¥9,000/TB',
              quantity: `1 ${t('ai.AutoTagEngine.unit')}${t('expand.download.quantity', { value: '1TB' })}\n1 ${t('ai.AutoTagEngine.unit')}${t('expand.download.quantity', { value: '1TB' })}`,
            },
          ]),
    ],
    [t, isInChina, language],
  )

  return expansions
}
