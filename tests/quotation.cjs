/* Isolated pricing regression tests. Uses real quotation hooks; no accounts/database/writes. */
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const assert = require('node:assert/strict')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const i18next = require('i18next')
const root = path.resolve(__dirname, '..')
let state
const originalLoad = Module._load
Module._load = function (request, parent, ...rest) {
  if (request === '@/providers/QuotationStore') return { useQuotationStore: () => state }
  if (request === '@/providers/Country') return { useCountry: () => ({ isInChina: true }) }
  if (request === '@/providers/Language') return { useLanguage: () => ({ language: 'zh-CN' }) }
  if (request === '@/app/i18n/client')
    return { useTranslation: () => ({ t: i18next.t.bind(i18next) }) }
  if (request.startsWith('@/')) request = path.join(root, 'src', request.slice(2))
  return originalLoad.call(this, request, parent, ...rest)
}
for (const ext of ['.ts', '.tsx'])
  require.extensions[ext] = (module, filename) => {
    module._compile(
      ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
      filename,
    )
  }
const { useQuoteDetailData } = require('../src/components/EnterpriseQuotation/QuoteDetailData.tsx')
const { useAdvancedModuleGroups, usePricing } = require('../src/components/EnterpriseQuotation/config.ts')
function reset() {
  state = {
    activeTab: 'advanced',
    businessRole: 'pod',
    advancedConfig: {
      memberSeats: 0,
      seatPricingMode: 'bySeat',
      storageSpace: 1,
      aiPoints: 0,
      geaDam: true,
      geaContext: false,
      geaAiPointsPack: 0,
    },
    advancedModules: {},
    privateConfig: {
      enabled: false,
      licenseEnabled: true,
      licenseType: 'encrypted',
      opsEnabled: true,
      basicMaintenance: true,
    },
    privateImplProducts: {},
    customServices: [],
    basicConfig: {},
    subscriptionYears: 1,
    geaPlanType: 'formal',
    rowDiscounts: {},
    moduleBillingModes: {},
    moduleVariants: {},
    moduleMultiSelections: {},
    advancedModulePriceOverrides: {},
    mergedToBasicModules: new Set(),
  }
}
function quote() {
  let data
  function Probe() {
    data = useQuoteDetailData()
    return null
  }
  renderToStaticMarkup(React.createElement(Probe))
  return data
}
const row = (q, key) => q.rows.find((r) => r.key === key)
function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.01, `${actual} != ${expected}`)
}
async function run() {
  await i18next.init({
    lng: 'zh-CN',
    resources: {
      'zh-CN': {
        translation: JSON.parse(
          fs.readFileSync(path.join(root, 'src/app/i18n/locales/zh-CN/quotation.json')),
        ),
      },
    },
  })
  reset()
  state.advancedConfig.storageSpace = 3
  assert.equal(row(quote(), 'storageSpace').subtotal, '¥15,000')
  state.advancedConfig.enableColdHotStorage = true
  state.advancedConfig.chinaHotStorage = 3
  assert.equal(row(quote(), 'chinaHotStorage').subtotal, '¥15,000')
  reset()
  state.businessRole = 'muse'
  state.advancedConfig.damPrice = 123456
  assert.equal(row(quote(), 'geaDam').amount, 123456)
  state.advancedConfig.damPrice = 1
  assert.equal(row(quote(), 'geaDam').amount, 50000)
  state.advancedConfig.damPrice = 999999
  assert.equal(row(quote(), 'geaDam').amount, 200000)
  reset()
  state.advancedConfig.geaAiPointsPack = 5
  state.discount = 5
  state.rowDiscounts.geaAiPointsPack = 0.1
  near(quote().discountTotalNum, 200000 * 0.5 + 5000 * 0.5 + 8000)
  state.moduleBillingModes.geaAiPointsPack = 'discount'
  state.advancedModulePriceOverrides.geaAiPointsPack = 8
  assert.equal(row(quote(), 'geaAiPointsPack').minimumDiscountFactor, 1)
  state.advancedConfig.geaContext = true
  state.moduleBillingModes.geaAiPointsPack = 'gift'
  assert.equal(row(quote(), 'geaAiPointsPack').amount, 10000)
  assert.equal(row(quote(), 'geaAiPointsPack').discountFactor, 1)
  reset()
  state.advancedConfig.geaAiPointsPack = 5
  state.moduleBillingModes = {
    geaAiPointsPack: 'gift',
    customSystemHomepage: 'gift',
    smartFolders: 'gift',
    customMetadataFields: 'gift',
  }
  state.advancedModules = {
    customSystemHomepage: true,
    smartFolders: true,
    customMetadataFields: true,
  }
  assert.equal(row(quote(), 'geaAiPointsPack').billingMode, 'gift')
  state.discount = 8
  const below = quote()
  for (const key of Object.keys(state.moduleBillingModes))
    assert.equal(row(below, key).billingMode, 'paid', key)
  state.discount = undefined
  state.rowDiscounts.geaDam = 0.5
  assert.equal(row(quote(), 'geaAiPointsPack').billingMode, 'paid')
  reset()
  state.advancedConfig.aiPoints = 1
  state.advancedConfig.aiPointsOption = 260000
  assert.equal(row(quote(), 'aiPoints').amount, 52000)
  state.privateConfig.enabled = true
  state.privateConfig.maintenanceStandard = 'custom'
  state.privateConfig.aiPointsEnabled = true
  const privateQuote = quote()
  assert.equal(row(privateQuote, 'privateBasicMaintenance').amount, 30000)
  assert.ok(!row(privateQuote, 'privateAiPoints'))
  near(privateQuote.noTaxTotalNum, 282000)
  state.privateConfig.maintenanceStandard = 'muse'
  assert.equal(row(quote(), 'privateBasicMaintenance').amount, 0)
  state.privateConfig.licenseType = 'source'
  near(quote().noTaxTotalNum, 652000)
  reset()
  state.advancedModules.clipoRemixBee = true
  assert.equal(row(quote(), 'clipoRemixBee').amount, 50000)
  assert.ok(row(quote(), 'clipoRemixBee').name.includes('Clipo'))
  state.advancedModules = { marketingStandard: true }
  state.moduleVariants.marketingStandard = 'advanced'
  assert.equal(row(quote(), 'marketingStandard').amount, 350000)
  assert.equal(row(quote(), 'marketingStandard').sku, '3K-PRO')
  state.advancedModules = { socialChannels: true }
  state.moduleMultiSelections.socialChannels = ['kuaishou']
  assert.equal(row(quote(), 'socialChannels').sku, 'SOCIAL-KS')
  reset()
  let groups
  function Groups() {
    groups = useAdvancedModuleGroups()
    return null
  }
  renderToStaticMarkup(React.createElement(Groups))
  const modules = groups.flatMap((g) => g.modules.flatMap((m) => [m, ...(m.subModules ?? [])]))
  assert.ok(!modules.some((m) => m.key === 'htmlExport'))
  assert.ok(!modules.find((m) => m.key === 'assetAnalytics').launchTag)
  assert.equal(modules.find((m) => m.key === 'aiFeatureRecognition').launchTag, '路线规划中')
  state.advancedModules = { cdnGlobal: 0.1 }
  assert.equal(row(quote(), 'cdnGlobal').amount, 3000)
  reset()
  state.advancedModules = { htmlExport: true, clipoRemixLion: true }
  assert.equal(row(quote(), 'htmlExport').amount, 55000)
  assert.equal(row(quote(), 'clipoRemixLion').amount, 398000)
  reset()
  let pricing
  function Pricing() { pricing = usePricing().currentPricing; return null }
  renderToStaticMarkup(React.createElement(Pricing))
  state.pricingSnapshot = JSON.parse(JSON.stringify(pricing))
  state.pricingSnapshot.advanced.modules.clipoRemixBee = 98000
  delete state.pricingSnapshot.advanced.modules.marketingStandard
  delete state.pricingSnapshot.advanced.modules.marketingAdvanced
  state.advancedModules = { clipoRemixBee: true, marketingStandard: true }
  state.moduleVariants.marketingStandard = 'advanced'
  assert.equal(row(quote(), 'clipoRemixBee').amount, 98000)
  assert.equal(row(quote(), 'marketingStandard').amount, 350000)
  console.log(
    'Quotation regression checks passed: storage, DAM price, point discounts/GEA, gift rollback, custom points, private SLA/no duplicate points, SKU, module status and fractional traffic.',
  )
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
