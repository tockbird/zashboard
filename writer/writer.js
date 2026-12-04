'use strict'

/**
 * zashboard-writer
 * 只做一件事：改 mihomo 配置里的 proxy-groups，然后热重载内核。
 *
 * 设计取舍：
 *  - 不引入 YAML 库：配置结构固定（由 ShellCrash 生成），用行级编辑更可控，
 *    也避免库把整份文件重新序列化导致格式漂移。
 *  - 每次写入先备份，写后立刻热重载并校验；失败自动回滚。
 *  - 只监听局域网，不开公网；CORS 仅放行面板来源。
 */

const http = require('node:http')
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')

const PORT = Number(process.env.PORT || 8099)
const TEMPLATE = process.env.TEMPLATE || '/data/ShellCrash/yamls/config.yaml'
const LIVE = process.env.LIVE || '/tmp/ShellCrash/config.yaml'
const BACKUP_DIR = process.env.BACKUP_DIR || '/data/zashboard-writer/backups'
const CORE = process.env.CORE || 'http://127.0.0.1:9999'
const SUBSTORE = (process.env.SUBSTORE_URL || '').replace(/\/$/, '')
const NODES_SUB = process.env.NODES_SUB || 'my-nodes'
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const GROUP_TYPES = ['select', 'url-test', 'fallback', 'load-balance', 'relay']
const KEEP_BACKUPS = 20

// 设备路由：只保留三种模式，场景暂不做
const ROUTING_FILE = process.env.ROUTING_FILE || '/app/routing.json'
const GLOBAL_GROUP = process.env.GLOBAL_GROUP || '🔒 固定'
const DEVICE_BLOCK_BEGIN = '# BEGIN DEVICE-ROUTES'
const DEVICE_BLOCK_END = '# END DEVICE-ROUTES'
const DEVICE_MODES = ['direct', 'rules', 'global']
const PRIVATE_DIRECT_RULES = [
  'IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
  'IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
  'IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
]

const log = (...args) => console.log(new Date().toISOString(), ...args)

const cors = (req, res) => {
  const origin = req.headers.origin
  if (origin && (ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(origin))) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'origin')
  }
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
  res.setHeader('access-control-allow-headers', 'content-type')
}

const json = (res, status, payload) => {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 64 * 1024) {
        reject(new Error('payload too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })

const sectionBounds = (lines, key) => {
  const start = lines.findIndex((line) => line.trimEnd() === `${key}:`)
  if (start === -1) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '') continue
    if (line.trim().startsWith('#')) continue
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      end = i
      break
    }
  }
  return { start, end }
}

const groupNames = (lines) => {
  const { start, end } = sectionBounds(lines, 'proxy-groups') || {}
  if (start === undefined) return []
  const names = []
  for (let i = start + 1; i < end; i++) {
    const match = lines[i].match(/^\s{2}- name:\s*"?([^"\n]+)"?\s*$/)
    if (match) names.push(match[1].trim())
  }
  return names
}

const removeGroup = (lines, name) => {
  const { start, end } = sectionBounds(lines, 'proxy-groups') || {}
  if (start === undefined) throw new Error('找不到 proxy-groups 段')

  const items = []
  for (let i = start + 1; i < end; i++) {
    if (/^\s{2}- name:\s*/.test(lines[i])) items.push(i)
  }

  for (let idx = 0; idx < items.length; idx++) {
    const from = items[idx]
    const to = idx + 1 < items.length ? items[idx + 1] : end
    const raw = lines[from]
      .replace(/^\s{2}- name:\s*/, '')
      .trim()
      .replace(/^"|"$/g, '')
    if (raw !== name) continue
    lines.splice(from, to - from)
    return lines
  }
  throw new Error(`找不到策略组 ${name}`)
}

const renderGroup = ({
  name,
  type,
  providers = [],
  proxies = [],
  url,
  interval = 300,
  tolerance = 50,
}) => {
  const lines = [`  - name: "${name}"`, `    type: ${type}`]
  if (proxies.length) {
    lines.push('    proxies:')
    proxies.forEach((item) => lines.push(`      - "${item}"`))
  }
  if (providers.length) {
    lines.push('    use:')
    providers.forEach((item) => lines.push(`      - ${item}`))
  }
  if (['url-test', 'fallback', 'load-balance'].includes(type)) {
    lines.push(`    url: ${url || 'http://www.gstatic.com/generate_204'}`)
    lines.push(`    interval: ${interval}`)
    lines.push(`    tolerance: ${tolerance}`)
  }
  return lines
}

const insertGroup = (lines, group) => {
  const { start } = sectionBounds(lines, 'proxy-groups') || {}
  if (start === undefined) throw new Error('找不到 proxy-groups 段')
  const block = renderGroup(group)
  // 跳过 # BEGIN 这类紧跟其后的注释行，插在注释之前
  lines.splice(start + 1, 0, ...block)
  return lines
}

// ---------- 组定义的解析与改写 ----------

const groupBlocks = (lines) => {
  const { start, end } = sectionBounds(lines, 'proxy-groups') || {}
  if (start === undefined) throw new Error('找不到 proxy-groups 段')
  const starts = []
  for (let i = start + 1; i < end; i++) {
    if (/^\s{2}- name:\s*/.test(lines[i])) starts.push(i)
  }
  return starts.map((from, idx) => ({
    from,
    to: idx + 1 < starts.length ? starts[idx + 1] : end,
    name: lines[from]
      .replace(/^\s{2}- name:\s*/, '')
      .trim()
      .replace(/^"|"$/g, ''),
  }))
}

const parseGroup = (lines, block) => {
  const body = lines.slice(block.from, block.to)
  const spec = { name: block.name, type: 'select', proxies: [], use: [], rest: [] }
  let i = 1
  while (i < body.length) {
    const line = body[i]
    const match = line.match(/^\s{4}([a-z-]+):\s*(.*)$/)
    if (!match) {
      i++
      continue
    }
    const [, key, rawValue] = match
    if (key === 'type') {
      spec.type = rawValue.trim()
      i++
      continue
    }
    if (key === 'proxies' || key === 'use') {
      const list = []
      let j = i + 1
      while (j < body.length && /^\s{6}-\s/.test(body[j])) {
        list.push(
          body[j]
            .replace(/^\s{6}-\s*/, '')
            .trim()
            .replace(/^"|"$/g, ''),
        )
        j++
      }
      spec[key] = list
      i = j
      continue
    }
    if (['url', 'interval', 'tolerance'].includes(key)) {
      spec[key] = rawValue.trim().replace(/^"|"$/g, '')
      i++
      continue
    }
    spec.rest.push(line)
    if (key === 'filter' || key === 'exclude-filter')
      spec[key] = rawValue.trim().replace(/^"|"$/g, '')
    i++
  }
  return spec
}

const renderBlock = (spec) => {
  const lines = [`  - name: "${spec.name}"`, `    type: ${spec.type}`]
  if (spec.proxies?.length) {
    lines.push('    proxies:')
    spec.proxies.forEach((item) => lines.push(`      - "${item}"`))
  }
  if (spec.use?.length) {
    lines.push('    use:')
    spec.use.forEach((item) => lines.push(`      - ${item}`))
  }
  ;(spec.rest || []).forEach((line) => lines.push(line))
  if (['url-test', 'fallback', 'load-balance'].includes(spec.type)) {
    lines.push(`    url: ${spec.url || 'http://www.gstatic.com/generate_204'}`)
    lines.push(`    interval: ${spec.interval || 300}`)
    if (spec.tolerance) lines.push(`    tolerance: ${spec.tolerance}`)
  }
  return lines
}

// ---------- 规则（SRC-IP-CIDR 设备绑定） ----------

const rulesBounds = (lines) => {
  const start = lines.findIndex((l) => l.trimEnd() === 'rules:')
  if (start === -1) throw new Error('找不到 rules 段')
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    if (!line.startsWith(' ') && !line.startsWith('\t')) {
      end = i
      break
    }
  }
  return { start, end }
}

const ruleIndent = (lines, bounds) => {
  for (let i = bounds.start + 1; i < bounds.end; i++) {
    if (lines[i].trim().startsWith('- ')) return lines[i].match(/^\s*/)[0]
  }
  return ' '
}

const parseBindings = (lines) => {
  const bounds = rulesBounds(lines)
  const out = []
  for (let i = bounds.start + 1; i < bounds.end; i++) {
    const raw = lines[i].trim()
    if (!raw.startsWith('- ')) continue
    const parts = raw
      .slice(2)
      .split(',')
      .map((x) => x.trim())
    if (parts[0].toUpperCase() !== 'SRC-IP-CIDR') continue
    out.push({
      lineIndex: i,
      ip: parts[1] || '',
      group: parts[2] || '',
      noResolve: parts[3] === 'no-resolve',
    })
  }
  return out
}

// ---------- 设备模式（直连 / 按规则代理 / 全局代理） ----------

const normalizeIp = (ip) => {
  const value = String(ip || '').trim()
  return value.includes('/') ? value : `${value}/32`
}

const emptyRouting = () => ({ version: 1, devices: {} })

const readRouting = async () => {
  try {
    const data = JSON.parse(await fsp.readFile(ROUTING_FILE, 'utf8'))
    if (!data || typeof data !== 'object') return emptyRouting()
    return {
      version: 1,
      devices: data.devices && typeof data.devices === 'object' ? data.devices : {},
    }
  } catch (error) {
    if (error.code === 'ENOENT') return emptyRouting()
    throw error
  }
}

const writeRouting = async (data) => {
  await fsp.mkdir(path.dirname(ROUTING_FILE), { recursive: true })
  const temp = `${ROUTING_FILE}.tmp`
  await fsp.writeFile(temp, `${JSON.stringify(data, null, 2)}\n`)
  await fsp.rename(temp, ROUTING_FILE)
}

const deviceBlockBounds = (lines) => {
  const begin = lines.findIndex((line) => line.trim() === DEVICE_BLOCK_BEGIN)
  if (begin === -1) return null
  const end = lines.findIndex((line, i) => i > begin && line.trim() === DEVICE_BLOCK_END)
  return { begin, end: end === -1 ? begin : end }
}

// 首次上线时把旧版 SRC-IP-CIDR 绑定迁到 JSON 里，避免规则重复
const migrateLegacyBindings = async (lines, routing) => {
  const block = deviceBlockBounds(lines)
  const legacy = parseBindings(lines).filter(
    (item) => !block || item.lineIndex < block.begin || item.lineIndex > block.end,
  )
  let changed = false
  for (const item of legacy) {
    const ip = normalizeIp(item.ip)
    if (routing.devices[ip]) continue
    if (item.group === 'DIRECT') {
      routing.devices[ip] = { mode: 'direct' }
    } else if (item.group === GLOBAL_GROUP) {
      routing.devices[ip] = { mode: 'global' }
    } else {
      // 旧绑定指向自定义组：暂时按全局代理处理，避免静默丢规则
      routing.devices[ip] = { mode: 'global' }
    }
    changed = true
  }
  if (changed) await writeRouting(routing)
  return routing
}

const resolveModeGroup = (mode) => {
  if (mode === 'direct') return 'DIRECT'
  if (mode === 'global') return GLOBAL_GROUP
  return null // rules: 不写规则，沿用全局规则
}

// 域名规则只有两种取值：直连 / 代理（代理统一走全局组）
const domainTargetOf = (group) => (String(group).trim() === 'DIRECT' ? 'direct' : 'proxy')
const groupOfTarget = (target) => (target === 'direct' ? 'DIRECT' : GLOBAL_GROUP)

const applyDeviceRoutes = async (routing) => {
  const initial = (await fsp.readFile(TEMPLATE, 'utf8')).split('\n')
  await migrateLegacyBindings(initial, routing)

  const result = await applyRules(
    (lines) => {
      const bounds = rulesBounds(lines)
      const indent = ruleIndent(lines, bounds)

      // 清掉旧的受管块和散落的 SRC-IP-CIDR（由本服务接管）
      const block = deviceBlockBounds(lines)
      if (block) lines.splice(block.begin, block.end - block.begin + 1)
      for (let i = lines.length - 1; i >= 0; i--) {
        const raw = lines[i].trim()
        if (!raw.startsWith('- ')) continue
        if (raw.slice(2).toUpperCase().startsWith('SRC-IP-CIDR,')) lines.splice(i, 1)
      }

      // 私网直连必须先于设备规则，否则全局代理会把局域网也代理掉
      const privateRules = PRIVATE_DIRECT_RULES.map((rule) => `${indent}- ${rule}`)
      const rulesStart = rulesBounds(lines).start + 1
      lines.splice(rulesStart, 0, ...privateRules)
      for (let i = lines.length - 1; i >= rulesStart + privateRules.length; i--) {
        if (!PRIVATE_DIRECT_RULES.some((rule) => lines[i].trim() === `- ${rule}`)) continue
        lines.splice(i, 1)
      }

      const entries = []
      for (const [rawIp, spec] of Object.entries(routing.devices || {})) {
        const mode = DEVICE_MODES.includes(spec?.mode) ? spec.mode : 'rules'
        const ip = normalizeIp(rawIp)
        const group = resolveModeGroup(mode)
        if (group) {
          entries.push(`${indent}- SRC-IP-CIDR,${ip},${group},no-resolve`)
        } else {
          entries.push(`${indent}# ${ip} -> ${mode}`)
        }
      }

      const insertAt = rulesBounds(lines).start + 1 + privateRules.length
      lines.splice(insertAt, 0, DEVICE_BLOCK_BEGIN, ...entries, DEVICE_BLOCK_END)
      return lines
    },
    (rules) =>
      Object.entries(routing.devices || {}).every(([rawIp, spec]) => {
        const mode = DEVICE_MODES.includes(spec?.mode) ? spec.mode : 'rules'
        const group = resolveModeGroup(mode)
        const ip = normalizeIp(rawIp)
        if (!group) {
          return !rules.some(
            (r) =>
              String(r.type).toLowerCase() === 'srcipcidr' &&
              String(r.payload || '').includes(ip.split('/')[0]),
          )
        }
        return coreRuleExists(rules, ip, group)
      }),
  )
  return result
}

const setDeviceMode = async (res, payload, mode) => {
  const ip = normalizeIp(payload.ip)
  if (!ip || !/^[0-9.]+\/\d{1,2}$/.test(ip)) {
    return json(res, 400, { error: 'ip 格式不对' })
  }
  if (!DEVICE_MODES.includes(mode)) return json(res, 400, { error: 'mode 不支持' })

  if (mode === 'global') {
    const names = await coreGroups()
    if (!names.includes(GLOBAL_GROUP)) {
      return json(res, 400, { error: `全局代理组 ${GLOBAL_GROUP} 不存在` })
    }
  }

  const routing = await readRouting()
  routing.devices[ip] = { mode }
  const stamp = await backup()
  try {
    const result = await applyDeviceRoutes(routing)
    if (!result.ok) {
      await restore(stamp)
      return json(res, 500, { error: result.reason, detail: result.detail })
    }
    await writeRouting(routing)
    log('已设置设备模式', ip, '->', mode)
    json(res, 200, { ok: true, ip, mode })
  } catch (error) {
    await restore(stamp)
    json(res, 500, { error: error.message })
  }
}

const listDeviceModes = async () => {
  const lines = (await fsp.readFile(TEMPLATE, 'utf8')).split('\n')
  const routing = await readRouting()
  await migrateLegacyBindings(lines, routing)
  return Object.entries(routing.devices || {}).map(([rawIp, spec]) => ({
    ip: normalizeIp(rawIp),
    mode: DEVICE_MODES.includes(spec?.mode) ? spec.mode : 'rules',
  }))
}

// ---------- 代理域名（可维护的域名白名单） ----------

const BLOCK_BEGIN = '# BEGIN PROXY-DOMAINS'
const BLOCK_END = '# END PROXY-DOMAINS'

const parseDomains = (lines) => {
  const bounds = rulesBounds(lines)
  const begin = lines.findIndex(
    (l, i) => i > bounds.start && i < bounds.end && l.trim() === BLOCK_BEGIN,
  )
  if (begin === -1) return []
  const out = []
  for (let i = begin + 1; i < bounds.end; i++) {
    if (lines[i].trim() === BLOCK_END) break
    const raw = lines[i].trim()
    if (!raw.startsWith('- ')) continue
    const parts = raw
      .slice(2)
      .split(',')
      .map((x) => x.trim())
    const [type, domain, group] = parts
    if (!/^DOMAIN-(SUFFIX|KEYWORD|$)/i.test(type) && type.toUpperCase() !== 'DOMAIN') continue
    out.push({ type: type.toUpperCase(), domain, group, lineIndex: i })
  }
  return out
}

const ensureBlock = (lines) => {
  const bounds = rulesBounds(lines)
  const begin = lines.findIndex(
    (l, i) => i > bounds.start && i < bounds.end && l.trim() === BLOCK_BEGIN,
  )
  if (begin !== -1) {
    const end = lines.findIndex((l, i) => i > begin && i < bounds.end && l.trim() === BLOCK_END)
    return { begin, end: end === -1 ? begin : end }
  }
  // 没有就插在 rules: 后
  lines.splice(bounds.start + 1, 0, BLOCK_BEGIN, BLOCK_END)
  return { begin: bounds.start + 1, end: bounds.start + 2 }
}

const applyRules = async (mutate, verify) => {
  for (const file of [TEMPLATE, LIVE]) {
    const raw = await fsp.readFile(file, 'utf8')
    const lines = mutate(raw.split('\n'))
    await fsp.writeFile(file, lines.join('\n'))
  }
  const reload = await reloadCore()
  if (!reload.ok) {
    log('规则写入后热重载失败', reload.status, reload.text.slice(0, 200))
    return { ok: false, reason: 'reload-failed', detail: reload.text.slice(0, 300) }
  }
  if (verify) {
    const res = await coreRequest('GET', '/rules')
    const body = res.ok ? await res.json() : { rules: [] }
    const ok = verify(body.rules || [])
    if (!ok) return { ok: false, reason: 'rule-verify-failed' }
  }
  return { ok: true }
}

const coreRuleExists = (rules, ip, group) =>
  rules.some(
    (r) =>
      String(r.type).toLowerCase() === 'srcipcidr' &&
      String(r.payload || '').includes(ip.split('/')[0]) &&
      r.proxy === group,
  )

const coreRequest = async (method, path, body) => {
  const res = await fetch(`${CORE}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  return res
}

const reloadCore = async () => {
  const res = await coreRequest('PUT', '/configs?force=true', { path: '', payload: '' })
  return { ok: res.status === 204, status: res.status, text: await res.text().catch(() => '') }
}

const coreGroups = async () => {
  const res = await coreRequest('GET', '/proxies')
  if (!res.ok) return []
  const data = await res.json()
  return Object.entries(data.proxies || {})
    .filter(([, value]) => Array.isArray(value.all))
    .map(([name]) => name)
}

const backup = async () => {
  await fsp.mkdir(BACKUP_DIR, { recursive: true })
  const stamp = Date.now()
  for (const [src, tag] of [
    [TEMPLATE, 'template'],
    [LIVE, 'live'],
  ]) {
    try {
      await fsp.copyFile(src, path.join(BACKUP_DIR, `${tag}-${stamp}.yaml`))
    } catch (error) {
      log('备份失败', src, error.message)
    }
  }
  const files = (await fsp.readdir(BACKUP_DIR)).sort()
  while (files.length > KEEP_BACKUPS * 2) {
    const old = files.shift()
    await fsp.unlink(path.join(BACKUP_DIR, old)).catch(() => {})
  }
  return stamp
}

const restore = async (stamp) => {
  for (const [dst, tag] of [
    [TEMPLATE, 'template'],
    [LIVE, 'live'],
  ]) {
    await fsp
      .copyFile(path.join(BACKUP_DIR, `${tag}-${stamp}.yaml`), dst)
      .catch((error) => log('回滚失败', dst, error.message))
  }
  await reloadCore()
  log('已回滚到备份', stamp)
}

const applyGroups = async (mutate, expectName, removed) => {
  for (const file of [TEMPLATE, LIVE]) {
    const raw = await fsp.readFile(file, 'utf8')
    const lines = mutate(raw.split('\n'))
    await fsp.writeFile(file, lines.join('\n'))
  }

  const reload = await reloadCore()
  if (!reload.ok) {
    log('热重载失败', reload.status, reload.text.slice(0, 200))
    return { ok: false, reason: 'reload-failed', detail: reload.text.slice(0, 300) }
  }

  const names = await coreGroups()
  if (expectName && !names.includes(expectName)) {
    return { ok: false, reason: 'group-missing', detail: names.slice(0, 10) }
  }
  if (removed && names.includes(removed)) {
    return { ok: false, reason: 'group-still-there', detail: removed }
  }
  return { ok: true, groups: names }
}

const handle = async (req, res) => {
  cors(req, res)

  if (req.method === 'OPTIONS') {
    res.writeHead(204).end()
    return
  }

  const url = new URL(req.url, 'http://localhost')

  if (url.pathname.startsWith('/api/nodes')) {
    const handled = await handleNodes(req, res, url)
    if (handled) return
  }

  if (url.pathname === '/api/device-modes' && req.method === 'GET') {
    try {
      json(res, 200, { devices: await listDeviceModes() })
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/device-modes' && req.method === 'POST') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }
    await setDeviceMode(res, payload, String(payload.mode || '').trim())
    return
  }

  if (url.pathname === '/api/device-modes' && req.method === 'DELETE') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }
    const ip = normalizeIp(payload.ip)
    if (!ip) return json(res, 400, { error: 'ip 必填' })

    const routing = await readRouting()
    if (!routing.devices[ip]) return json(res, 404, { error: `找不到 ${ip} 的模式` })
    delete routing.devices[ip]
    const stamp = await backup()
    try {
      const result = await applyDeviceRoutes(routing)
      if (!result.ok) {
        await restore(stamp)
        return json(res, 500, { error: result.reason, detail: result.detail })
      }
      await writeRouting(routing)
      log('已清除设备模式', ip)
      json(res, 200, { ok: true, ip })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/bindings' && req.method === 'GET') {
    try {
      const devices = await listDeviceModes()
      json(res, 200, {
        bindings: devices
          .filter((item) => item.mode !== 'rules')
          .map((item) => ({
            ip: item.ip,
            group: resolveModeGroup(item.mode),
            noResolve: true,
          })),
      })
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/bindings' && req.method === 'POST') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }
    const group = String(payload.group || '').trim()
    const mode = group === 'DIRECT' ? 'direct' : group === GLOBAL_GROUP ? 'global' : ''
    if (!mode) {
      return json(res, 400, { error: '旧绑定接口只支持 DIRECT 和全局组，请改用 /api/device-modes' })
    }
    // 复用新的设备模式逻辑，避免生成两套 SRC-IP-CIDR 规则
    await setDeviceMode(res, payload, mode)
    return
  }

  if (url.pathname === '/api/bindings' && req.method === 'DELETE') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }
    const routing = await readRouting()
    const ip = normalizeIp(payload.ip)
    if (!routing.devices[ip]) return json(res, 404, { error: `找不到 ${ip} 的绑定` })
    delete routing.devices[ip]
    const stamp = await backup()
    try {
      const result = await applyDeviceRoutes(routing)
      if (!result.ok) {
        await restore(stamp)
        return json(res, 500, { error: result.reason, detail: result.detail })
      }
      await writeRouting(routing)
      log('已解绑设备', ip)
      json(res, 200, { ok: true, ip })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/domains' && req.method === 'GET') {
    try {
      const lines = (await fsp.readFile(TEMPLATE, 'utf8')).split('\n')
      json(res, 200, {
        domains: parseDomains(lines).map(({ type, domain, group }) => ({
          type,
          domain,
          target: domainTargetOf(group),
        })),
      })
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/domains' && req.method === 'POST') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }
    const domain = String(payload.domain || '')
      .trim()
      .replace(/^\*?\./, '')
      .toLowerCase()
    const rawTarget = String(payload.target || '').trim()
    const legacyGroup = String(payload.group || '').trim()
    const target = ['direct', 'proxy'].includes(rawTarget)
      ? rawTarget
      : legacyGroup === 'DIRECT'
        ? 'direct'
        : legacyGroup === GLOBAL_GROUP
          ? 'proxy'
          : ''
    const group = groupOfTarget(target)
    const kind = (payload.type || 'DOMAIN-SUFFIX').toUpperCase()
    if (!domain) return json(res, 400, { error: 'domain 必填' })
    if (!target) return json(res, 400, { error: 'target 只能是 direct 或 proxy' })
    if (!/^[a-z0-9.-]+$/.test(domain)) return json(res, 400, { error: '域名格式不对' })
    if (!['DOMAIN', 'DOMAIN-SUFFIX', 'DOMAIN-KEYWORD'].includes(kind)) {
      return json(res, 400, { error: 'type 不支持' })
    }

    if (target === 'proxy') {
      const names = await coreGroups()
      if (!names.includes(GLOBAL_GROUP)) {
        return json(res, 400, { error: `代理组 ${GLOBAL_GROUP} 不存在` })
      }
    }

    const stamp = await backup()
    try {
      const result = await applyRules((lines) => {
        const block = ensureBlock(lines)
        const indent = ruleIndent(lines, rulesBounds(lines))
        const existing = parseDomains(lines).find((d) => d.domain === domain)
        const rule = `${indent}- ${kind},${domain},${group}`
        if (existing) lines[existing.lineIndex] = rule
        else lines.splice(block.end, 0, rule)
        return lines
      })
      if (!result.ok) {
        await restore(stamp)
        return json(res, 500, { error: result.reason, detail: result.detail })
      }
      log('已设域名规则', domain, '->', target)
      json(res, 200, { ok: true, domain, target, type: kind })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/domains' && req.method === 'DELETE') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }
    const domain = String(payload.domain || '')
      .trim()
      .toLowerCase()
    const stamp = await backup()
    try {
      const result = await applyRules((lines) => {
        const target = parseDomains(lines).find((d) => d.domain === domain)
        if (!target) throw new Error(`找不到域名 ${domain}`)
        lines.splice(target.lineIndex, 1)
        return lines
      })
      if (!result.ok) {
        await restore(stamp)
        return json(res, 500, { error: result.reason, detail: result.detail })
      }
      log('已删代理域名', domain)
      json(res, 200, { ok: true, domain })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/health') {
    json(res, 200, { ok: true, template: fs.existsSync(TEMPLATE), live: fs.existsSync(LIVE) })
    return
  }

  if (url.pathname === '/api/groups' && req.method === 'GET') {
    try {
      const raw = await fsp.readFile(TEMPLATE, 'utf8')
      json(res, 200, { groups: groupNames(raw.split('\n')) })
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname === '/api/groups' && req.method === 'POST') {
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return
    }

    const name = String(payload.name || '').trim()
    const type = String(payload.type || 'select')
    const providers = Array.isArray(payload.providers)
      ? payload.providers.map(String).filter(Boolean)
      : []
    const proxies = Array.isArray(payload.proxies)
      ? payload.proxies.map(String).filter(Boolean)
      : []

    if (!name) return json(res, 400, { error: 'name required' })
    if (!GROUP_TYPES.includes(type)) return json(res, 400, { error: `unsupported type ${type}` })
    if (!providers.length && !proxies.length)
      return json(res, 400, { error: 'providers or proxies required' })

    const existing = groupNames((await fsp.readFile(TEMPLATE, 'utf8')).split('\n'))
    if (existing.includes(name)) return json(res, 409, { error: 'group exists' })

    const stamp = await backup()
    try {
      const result = await applyGroups(
        (lines) =>
          insertGroup(lines, {
            name,
            type,
            providers,
            proxies,
            url: payload.url,
            interval: payload.interval,
            tolerance: payload.tolerance,
          }),
        name,
      )
      if (!result.ok) {
        await restore(stamp)
        return json(res, 500, { error: result.reason, detail: result.detail })
      }
      log('已创建策略组', name, type)
      json(res, 200, { ok: true, groups: result.groups })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return
  }

  if (url.pathname.startsWith('/api/groups/') && req.method === 'GET') {
    const name = decodeURIComponent(url.pathname.slice('/api/groups/'.length))
    try {
      const lines = (await fsp.readFile(TEMPLATE, 'utf8')).split('\n')
      const block = groupBlocks(lines).find((item) => item.name === name)
      if (!block) return (json(res, 404, { error: 'group not found' }), true)
      json(res, 200, parseGroup(lines, block))
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return true
  }

  if (url.pathname.startsWith('/api/groups/') && (req.method === 'PATCH' || req.method === 'PUT')) {
    const name = decodeURIComponent(url.pathname.slice('/api/groups/'.length))
    let payload
    try {
      payload = JSON.parse(await readBody(req))
    } catch {
      json(res, 400, { error: 'invalid json' })
      return true
    }

    const stamp = await backup()
    try {
      const result = await applyGroups((lines) => {
        const block = groupBlocks(lines).find((item) => item.name === name)
        if (!block) throw new Error(`找不到策略组 ${name}`)
        const spec = parseGroup(lines, block)
        if (payload.type) {
          if (!GROUP_TYPES.includes(payload.type))
            throw new Error(`unsupported type ${payload.type}`)
          spec.type = payload.type
        }
        if (Array.isArray(payload.providers))
          spec.use = payload.providers.map(String).filter(Boolean)
        if (Array.isArray(payload.proxies))
          spec.proxies = payload.proxies.map(String).filter(Boolean)
        if (payload.url !== undefined) spec.url = payload.url
        if (payload.interval !== undefined) spec.interval = payload.interval
        if (payload.tolerance !== undefined) spec.tolerance = payload.tolerance
        if (!spec.use.length && !spec.proxies.length) throw new Error('组至少要有一个来源')
        lines.splice(block.from, block.to - block.from, ...renderBlock(spec))
        return lines
      }, name)
      if (!result.ok) {
        await restore(stamp)
        return (json(res, 500, { error: result.reason, detail: result.detail }), true)
      }
      log('已更新策略组', name)
      json(res, 200, { ok: true, groups: result.groups })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return true
  }

  if (url.pathname.startsWith('/api/groups/') && req.method === 'DELETE') {
    const name = decodeURIComponent(url.pathname.slice('/api/groups/'.length))
    const stamp = await backup()
    try {
      const result = await applyGroups((lines) => removeGroup(lines, name), undefined, name)
      if (!result.ok) {
        await restore(stamp)
        return json(res, 500, { error: result.reason, detail: result.detail })
      }
      log('已删除策略组', name)
      json(res, 200, { ok: true, groups: result.groups })
    } catch (error) {
      await restore(stamp)
      json(res, 500, { error: error.message })
    }
    return
  }

  json(res, 404, { error: 'not found' })
}

// ---------- 单节点 CRUD（借用 sub-store 的订阅接口，按行操作）----------

const schemeType = (uri) => {
  const scheme = (uri.split('://')[0] || '').toLowerCase()
  const map = {
    ss: 'ss',
    ssr: 'ssr',
    trojan: 'trojan',
    vmess: 'vmess',
    vless: 'vless',
    hysteria: 'hysteria',
    hysteria2: 'hysteria2',
    hy2: 'hysteria2',
    tuic: 'tuic',
    wireguard: 'wireguard',
    socks5: 'socks5',
    http: 'http',
  }
  return map[scheme] || scheme
}

const describeNode = (uri, index) => {
  const hash = uri.indexOf('#')
  let name = ''
  if (hash >= 0) {
    try {
      name = decodeURIComponent(uri.slice(hash + 1))
    } catch {
      name = uri.slice(hash + 1)
    }
  }
  return { index, uri, name: name || `节点 ${index + 1}`, type: schemeType(uri) }
}

const splitLines = (content) =>
  (content || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

const substoreRequest = async (method, path, body) => {
  if (!SUBSTORE) throw new Error('SUBSTORE_URL 未配置')
  const res = await fetch(`${SUBSTORE}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = { raw: text }
  }
  return { ok: res.ok, status: res.status, data }
}

const ensureNodesSub = async () => {
  const got = await substoreRequest('GET', `/api/sub/${encodeURIComponent(NODES_SUB)}`)
  if (got.ok && got.data?.data) {
    const sub = got.data.data
    return { ...sub, lines: splitLines(sub.content) }
  }
  const created = await substoreRequest('POST', '/api/subs', {
    name: NODES_SUB,
    source: 'local',
    content: '',
  })
  if (!created.ok)
    throw new Error(`创建节点清单订阅失败: ${created.data?.error?.message || created.status}`)
  return { name: NODES_SUB, content: '', lines: [] }
}

const saveLines = async (lines) => {
  const res = await substoreRequest('PATCH', `/api/sub/${encodeURIComponent(NODES_SUB)}`, {
    content: lines.join('\n'),
  })
  if (!res.ok) throw new Error(`写入节点清单失败: ${res.data?.error?.message || res.status}`)
  return res.data?.data
}

const handleNodes = async (req, res, url) => {
  if (!SUBSTORE) return json(res, 503, { error: 'SUBSTORE_URL 未配置' })

  if (url.pathname === '/api/nodes' && req.method === 'GET') {
    try {
      const sub = await ensureNodesSub()
      json(res, 200, {
        sub: NODES_SUB,
        total: sub.lines.length,
        nodes: sub.lines.map(describeNode),
      })
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return true
  }

  if (url.pathname === '/api/nodes' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req))
      const uri = String(body.uri || '').trim()
      if (!uri) return (json(res, 400, { error: 'uri required' }), true)
      const sub = await ensureNodesSub()
      const lines = [...sub.lines, uri]
      await saveLines(lines)
      json(res, 201, describeNode(uri, lines.length - 1))
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return true
  }

  if (url.pathname === '/api/nodes' && (req.method === 'PATCH' || req.method === 'PUT')) {
    try {
      const body = JSON.parse(await readBody(req))
      const index = Number(body.index)
      const uri = String(body.uri || '').trim()
      const sub = await ensureNodesSub()
      if (!Number.isInteger(index) || index < 0 || index >= sub.lines.length) {
        return (json(res, 404, { error: 'node not found' }), true)
      }
      if (!uri) return (json(res, 400, { error: 'uri required' }), true)
      sub.lines[index] = uri
      await saveLines(sub.lines)
      json(res, 200, describeNode(uri, index))
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return true
  }

  const match = url.pathname.match(/^\/api\/nodes\/(\d+)$/)
  if (match && req.method === 'DELETE') {
    try {
      const index = Number(match[1])
      const sub = await ensureNodesSub()
      if (!Number.isInteger(index) || index < 0 || index >= sub.lines.length) {
        return (json(res, 404, { error: 'node not found' }), true)
      }
      const [removed] = sub.lines.splice(index, 1)
      await saveLines(sub.lines)
      json(res, 200, { removed, total: sub.lines.length })
    } catch (error) {
      json(res, 500, { error: error.message })
    }
    return true
  }

  return false
}

http
  .createServer((req, res) => {
    handle(req, res).catch((error) => {
      log('未捕获错误', error.message)
      if (!res.headersSent) json(res, 500, { error: error.message })
      else res.end()
    })
  })
  .listen(PORT, '0.0.0.0', () => log(`zashboard-writer on :${PORT}, template=${TEMPLATE}`))
