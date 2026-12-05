import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { parse } from 'yaml'

import {
  healConfig,
  sanitizeSkillNames,
  unwrapLazy,
  extractCorruptedYaml,
  generatePatchYaml,
  autoHealConfigFile,
} from '../lib/config-healer.js'

const require = createRequire(import.meta.url)
const { hasTokenLeak } = require('../scripts/lib/fs.js')

const tempDirs = []
function trackTemp(dir) {
  tempDirs.push(dir)
  return dir
}

test.after(async () => {
  for (const dir of tempDirs) {
    try {
      await rm(dir, { recursive: true, force: true })
    } catch {}
  }
})

test('healConfig cleanses malformed root and primitives', () => {
  // 1. 传入 null / 数字 / 非法根对象
  const res1 = healConfig(null)
  assert.equal(res1.changed, true)
  assert.equal(res1.config.providerName, 'cfbridge')
  assert.equal(res1.config.loadMode, 'preset')
  assert.equal(res1.config.mcpEnabled, true)
  assert.equal(res1.config.rank, 0)
  assert.equal(res1.config.cache, true)
  assert.equal(res1.config.watchSkills, false)
  assert.deepEqual(res1.config.disabledSkills, [])

  // 2. 纠正保留名 runtime 与首尾空白
  const res2 = healConfig({ providerName: 'runtime', loadMode: 'invalid_mode', rank: NaN })
  assert.equal(res2.changed, true)
  assert.equal(res2.config.providerName, 'cfbridge')
  assert.equal(res2.config.loadMode, 'preset')
  assert.equal(res2.config.mcpEnabled, true)
  assert.equal(res2.config.rank, 0)

  // 3. 正常自定义配置保持不变
  const res3 = healConfig({
    providerName: 'cfbridge',
    loadMode: 'preset',
    rank: 10,
    cache: false,
    watchSkills: true,
    disabledSkills: ['turnstile-spin'],
  })
  assert.equal(res3.changed, false)
  assert.equal(res3.config.loadMode, 'preset')
  assert.equal(res3.config.rank, 10)
  assert.equal(res3.config.cache, false)
  assert.equal(res3.config.watchSkills, true)
  assert.deepEqual(res3.config.disabledSkills, ['turnstile-spin'])

  // 4. 自定义 global 模式与 mcpEnabled: false 同样正常保持
  const res4 = healConfig({ loadMode: 'global', mcpEnabled: false })
  assert.equal(res4.config.loadMode, 'global')
  assert.equal(res4.config.mcpEnabled, false)
})

test('sanitizeSkillNames and unwrapLazy filter invalid names and unroll functions', () => {
  // 懒求值函数展开
  const lazyValue = () => () => ['wrangler', 'invalid skill with space', 123, 'cloudflare', 'wrangler']
  const { names, dropped } = sanitizeSkillNames(lazyValue)
  assert.deepEqual(names, ['wrangler', 'cloudflare'], '合法技能名成功保留并去重')
  assert.equal(dropped.length, 2, '非法名称被正确剔除')

  // 深度懒求值展开
  const unwrapped = unwrapLazy(() => () => () => 'nested', 'default')
  assert.equal(unwrapped, 'nested')
})

test('extractCorruptedYaml recovers settings from truncated YAML (power-cut simulation)', () => {
  const truncatedYaml = `- insert:
    - id: mcp-cloudflare
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        url: https://mcp.cloudflare.com/mcp
        toolCallTimeoutMs: 180000
    - id: cfbridge
      name: '@wenaixi/cfbridge'
      config:
        loadMode: preset
        disabledSkills:
          - turnstile-spin
          - cloudflare-one
          -`

  const extracted = extractCorruptedYaml(truncatedYaml)
  assert.equal(extracted.cfbridge.loadMode, 'preset', '成功抢救 loadMode')
  assert.deepEqual(extracted.cfbridge.disabledSkills, ['turnstile-spin', 'cloudflare-one'], '成功抢救断裂前的技能列表')
  assert.equal(extracted.mcp.toolCallTimeoutMs, 180000, '成功抢救 MCP 超时设定')
  assert.ok(extracted.rawRepairs.length > 0, '记录了提取自愈日志')
})

test('extractCorruptedYaml recovers settings from severely corrupted YAML with syntax errors and tabs', () => {
  const shatteredYaml = `
[corrupted_bracket
\tloadMode: preset
\tmcpEnabled: false
  disabledSkills: [wrangler, agents-sdk, bad skill with spaces]
random_junk_line_here: {unclosed
failOnStartupError: false
toolCallTimeoutMs: 90000
url: https://mcp.cloudflare.com/custom
`

  const extracted = extractCorruptedYaml(shatteredYaml)
  assert.equal(extracted.cfbridge.loadMode, 'preset')
  assert.equal(extracted.cfbridge.mcpEnabled, false)
  assert.deepEqual(extracted.cfbridge.disabledSkills, ['wrangler', 'agents-sdk'])
  assert.equal(extracted.mcp.toolCallTimeoutMs, 90000)
  assert.equal(extracted.mcp.failOnStartupError, false)
  assert.equal(extracted.mcp.url, 'https://mcp.cloudflare.com/custom')
})

test('generatePatchYaml produces compliant, secure, token-free patch YAML', () => {
  const yamlText = generatePatchYaml({
    cfbridgeConfig: {
      loadMode: 'preset',
      disabledSkills: ['turnstile-spin', 'wrangler'],
    },
    mcpOverrides: {
      toolCallTimeoutMs: 150000,
    },
  })

  // 1. 安全检查：绝对无 Token 泄露
  assert.equal(hasTokenLeak(yamlText), false, '生成的 YAML 严禁包含真实 Token')
  assert.match(yamlText, /Authorization:\s*!!js\s+'`Bearer \${process\.env\.CLOUDFLARE_API_TOKEN}`'/, '必须使用动态环境变量引用')
  assert.match(yamlText, /failOnStartupError:\s*false/, 'failOnStartupError 必须为 false')

  // 2. 结构检查：必须包含两个核心行
  assert.match(yamlText, /id:\s*mcp-cloudflare/)
  assert.match(yamlText, /id:\s*cfbridge/)
  assert.match(yamlText, /loadMode:\s*preset/)
  assert.match(yamlText, /- turnstile-spin/)
  assert.match(yamlText, /- wrangler/)
  assert.match(yamlText, /toolCallTimeoutMs:\s*150000/)

  // 3. 语法检查：标准 YAML 解析器必须能够通过（不抛错）
  // 注意：Node 中的标准 parse 遇到 !!js 会发出解析警告但不会抛错
  const parsed = parse(yamlText)
  assert.ok(Array.isArray(parsed), '解析结果必须为顶层数组')
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].insert.length, 2)
})

test('autoHealConfigFile backs up corrupted file and regenerates clean config on disk', async () => {
  const dir = trackTemp(await mkdtemp(join(tmpdir(), 'cfbridge-heal-')))
  const targetPath = join(dir, 'cordis.patch.yml')

  // 制造一个损坏文件
  const brokenContent = `
- insert:
    - id: broken
      broken yaml: [unclosed
      loadMode: preset
      disabledSkills:
        - turnstile-spin
`
  await writeFile(targetPath, brokenContent, 'utf8')

  // 执行自愈
  const res = await autoHealConfigFile(targetPath, { backup: true })
  assert.equal(res.healed, true, '损坏文件必须触发自愈')
  assert.ok(res.backupPath, '必须生成 .bak 备份文件')

  // 验证备份内容为原始损坏内容
  const backupText = await readFile(res.backupPath, 'utf8')
  assert.equal(backupText, brokenContent)

  // 验证原路径被重新生成为健康文件，且成功抢救了配置
  const healedText = await readFile(targetPath, 'utf8')
  assert.match(healedText, /id:\s*cfbridge/)
  assert.match(healedText, /loadMode:\s*preset/)
  assert.match(healedText, /- turnstile-spin/)
  assert.equal(hasTokenLeak(healedText), false)

  // 验证再次运行自愈对健康文件是幂等的（不重复触发自愈）
  const res2 = await autoHealConfigFile(targetPath, { backup: true })
  assert.equal(res2.healed, false, '健康文件无需再次自愈')
})

test('a healthy shared profile patch is never rewritten', async () => {
  // 真实 web profile 的 patch 长这样：十几个插件的配置，其中 cfbridge 一行在
  // 文件里，而 mcp-cloudflare 由 bundle 层提供、patch 里根本没有。
  // 旧判据要求「mcp-cloudflare 与 cfbridge 两行都在」，于是这种完全健康的文件
  // 被判成损坏；合并时又要求两条全命中，对不上就退回整份重写——
  // dsh-context、ponytail 等插件的配置会被一起抹掉。
  const dir = trackTemp(await mkdtemp(join(tmpdir(), 'cfbridge-shared-')))
  const targetPath = join(dir, 'cordis.patch.yml')
  const shared = `
- insert:
    - id: dsh-context
      name: dsh-context
      config:
        insightsEntry: hide
    - id: ui-settings-general
      name: ui-settings-general
    - id: cfbridge
      name: "@wenaixi/cfbridge"
      config:
        loadMode: preset
        disabledSkills:
          - turnstile-spin
    - id: ponytail
      name: "@wenaixi/dsh-ponytail"
      config:
        defaultMode: lite
`
  await writeFile(targetPath, shared, 'utf8')

  const res = await autoHealConfigFile(targetPath, { backup: true })
  assert.equal(res.healed, false, '健康的多插件 patch 不该被判成损坏')

  // 逐条确认其它插件配置一个不少，那两行本插件配置也原样保留
  const after = await readFile(targetPath, 'utf8')
  assert.match(after, /id:\s*dsh-context/)
  assert.match(after, /id:\s*ui-settings-general/)
  assert.match(after, /id:\s*ponytail/)
  assert.match(after, /id:\s*cfbridge/)
  assert.match(after, /- turnstile-spin/)
})

test('自愈真的触发时也只就地替换，不把同文件的其它插件冲掉', async () => {
  // 这条才真正走到 mergeIntoExistingPatch 的失败分支：
  // 文件里有 mcp-cloudflare 但缺授权模板 -> 判定需要自愈；
  // 而 patch 结构里只有 cfbridge 一行可替换、mcp-cloudflare 行不在
  // insert 数组里，于是 touched(1) !== replacements.size(2)。
  // 旧判定在这里返回 undefined，调用方退回整份重写，把其它插件全抹掉。
  const dir = trackTemp(await mkdtemp(join(tmpdir(), 'cfbridge-merge-')))
  const targetPath = join(dir, 'cordis.patch.yml')
  // 文件文本里出现 mcp-cloudflare（判据是纯文本正则，注释同样命中），
  // 但它不是一条可替换的 row -> 重新生成的两条 row 只有 cfbridge 能替换到，
  // touched 只有 1 条。旧判定要求 touched === 2，于是返回 undefined，
  // 调用方退回整份重写，把下面其它插件的配置一起抹掉。
  const withOthers = `
# 历史遗留：id: mcp-cloudflare 曾在这里手写，现已移到 bundle 层。
- insert:
    - id: ui-settings-general
      name: ui-settings-general
    - id: cfbridge
      name: "@wenaixi/cfbridge"
      config:
        loadMode: global
    - id: ponytail
      name: "@wenaixi/dsh-ponytail"
      config:
        defaultMode: lite
`
  await writeFile(targetPath, withOthers, 'utf8')

  const res = await autoHealConfigFile(targetPath, { backup: true })
  assert.equal(res.healed, true, '本用例必须真的触发自愈，否则测不到合并路径')

  const after = await readFile(targetPath, 'utf8')
  // 其它插件必须还在。整份重写会让它们全部消失。
  assert.match(after, /id:\s*ui-settings-general/, '自愈后 ui-settings-general 不得消失')
  assert.match(after, /id:\s*ponytail/, '自愈后 ponytail 不得消失')
  assert.match(after, /defaultMode:\s*lite/, '其它插件的配置值不得丢失')
})
