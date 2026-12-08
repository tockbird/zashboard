import { ruleProviderList, rules } from '@/assembly/rules'
import { RULE_TAB_TYPE } from '@/constant'
import { toSearchRegex } from '@/helper/search'
import { computed, ref, watch } from 'vue'
import { activeBackend } from './setup'

export const rulesFilter = ref('')
export const rulesTabShow = ref(RULE_TAB_TYPE.RULES)

watch(activeBackend, (backend) => {
  if (backend) rulesTabShow.value = RULE_TAB_TYPE.RULES
})

const filterBySearch = (list: typeof rules.value) => {
  const searchRegex = toSearchRegex(rulesFilter.value)
  if (!searchRegex) return list
  return list.filter((rule) => searchRegex.testAny([rule.type, rule.payload, rule.proxy]))
}

// 地址规则 = 内核 /rules 里的全部条目。
// DNS 分流策略（nameserver-policy）不在这个列表里，它走 store/dns-rules。
export const addressRules = computed(() => rules.value)

export const renderRules = computed(() => filterBySearch(addressRules.value))

export const renderRulesProvider = computed(() => {
  const searchRegex = toSearchRegex(rulesFilter.value)

  if (!searchRegex) {
    return ruleProviderList.value
  }

  return ruleProviderList.value.filter((ruleProvider) => {
    return searchRegex.testAny([ruleProvider.name, ruleProvider.behavior, ruleProvider.vehicleType])
  })
})
