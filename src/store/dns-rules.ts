import { listDnsRulesAPI, type DnsRule } from '@/api/writer'
import { toSearchRegex } from '@/helper/search'
import { computed, ref } from 'vue'
import { rulesFilter } from './rules'

/**
 * DNS 分流策略（dns.nameserver-policy）。
 * 内核的 /rules 接口不返回这类条目，所以数据来自 writer 服务，
 * 而不是 assembly/rules 里的 rules 列表。
 */
export const dnsRuleList = ref<DnsRule[]>([])
export const dnsNameservers = ref<string[]>([])
export const dnsLoading = ref(false)
export const dnsError = ref('')

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const fetchDnsRules = async () => {
  dnsLoading.value = true
  try {
    const data = await listDnsRulesAPI()
    dnsRuleList.value = data.rules || []
    dnsNameservers.value = data.nameservers || []
    dnsError.value = ''
  } catch (error) {
    dnsError.value = describe(error)
  } finally {
    dnsLoading.value = false
  }
}

export const renderDnsRules = computed(() => {
  const searchRegex = toSearchRegex(rulesFilter.value)
  if (!searchRegex) return dnsRuleList.value
  return dnsRuleList.value.filter((rule) => searchRegex.testAny([rule.match, ...rule.servers]))
})
