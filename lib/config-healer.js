import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { parse, parseDocument } from 'yaml';
import { isSkillName } from '@deepseek-ai/dsh-skill';
const DEFAULT_PROVIDER_NAME = 'cfbridge';
const RUNTIME_PROVIDER_NAME = 'runtime';
const PROVIDER_RANK = 0;
/**
 * 递归展开可能存在的懒求值函数（最高 4 层，防死循环）。
 */
export function unwrapLazy(raw, defaultValue) {
    let value = raw;
    for (let i = 0; i < 4; i += 1) {
        if (typeof value === 'function') {
            try {
                value = value();
            }
            catch {
                return defaultValue;
            }
        }
        else if (value && typeof value === 'object' && typeof value.get === 'function') {
            try {
                value = value.get();
            }
            catch {
                return defaultValue;
            }
        }
        else {
            break;
        }
    }
    return (value === undefined || value === null) ? defaultValue : value;
}
/**
 * 清洗并验证技能名称数组，剔除非法、空白及非字符串项，并去重。
 */
export function sanitizeSkillNames(raw) {
    const unwrapped = unwrapLazy(raw, []);
    if (!Array.isArray(unwrapped)) {
        return { names: [], dropped: [] };
    }
    const validNames = [];
    const dropped = [];
    const seen = new Set();
    for (const item of unwrapped) {
        if (typeof item === 'string') {
            const trimmed = item.trim();
            if (trimmed.length > 0 && isSkillName(trimmed)) {
                if (!seen.has(trimmed)) {
                    seen.add(trimmed);
                    validNames.push(trimmed);
                }
            }
            else {
                dropped.push(String(item));
            }
        }
        else if (item !== null && item !== undefined) {
            dropped.push(String(item));
        }
    }
    return { names: validNames, dropped };
}
/**
 * 清洗和修复运行时配置对象，补全默认值并过滤脏数据。
 */
export function healConfig(raw) {
    const repairs = [];
    let changed = false;
    const unwrapped = unwrapLazy(raw, {});
    const target = (typeof unwrapped === 'object' && unwrapped !== null && !Array.isArray(unwrapped))
        ? unwrapped
        : {};
    if (target !== unwrapped) {
        changed = true;
        repairs.push('配置根对象不是有效字典，已初始化为默认配置');
    }
    // 1. providerName
    let providerName = unwrapLazy(target.providerName, DEFAULT_PROVIDER_NAME);
    if (typeof providerName !== 'string' || providerName.trim() === '') {
        providerName = DEFAULT_PROVIDER_NAME;
        changed = true;
        repairs.push(`providerName 为空或非法，已重置为默认值 "${DEFAULT_PROVIDER_NAME}"`);
    }
    else {
        providerName = providerName.trim();
        if (providerName === RUNTIME_PROVIDER_NAME) {
            providerName = DEFAULT_PROVIDER_NAME;
            changed = true;
            repairs.push(`providerName 不能为保留名 "${RUNTIME_PROVIDER_NAME}"，已自动纠正为 "${DEFAULT_PROVIDER_NAME}"`);
        }
        else if (providerName !== target.providerName) {
            changed = true;
            repairs.push(`providerName 包含首尾空白，已自动修剪为 "${providerName}"`);
        }
    }
    // 2. loadMode
    const rawMode = unwrapLazy(target.loadMode, 'preset');
    let loadMode = 'preset';
    if (rawMode === 'global') {
        loadMode = 'global';
    }
    else if (rawMode === 'preset') {
        loadMode = 'preset';
    }
    else {
        changed = true;
        repairs.push(`loadMode 包含非法值 "${String(rawMode)}"，已回退为 "preset"`);
    }
    // 3. mcpEnabled
    const rawMcp = unwrapLazy(target.mcpEnabled, true);
    let mcpEnabled = true;
    if (typeof rawMcp === 'boolean') {
        mcpEnabled = rawMcp;
    }
    else if (rawMcp === 'false' || rawMcp === 0) {
        mcpEnabled = false;
        changed = true;
        repairs.push('mcpEnabled 字段已归一化为布尔值 false');
    }
    else if (rawMcp === 'true' || rawMcp === 1) {
        mcpEnabled = true;
    }
    else {
        changed = true;
        repairs.push(`mcpEnabled 包含非布尔值 "${String(rawMcp)}"，已回退为 true`);
    }
    // 4. rank
    const rawRank = unwrapLazy(target.rank, PROVIDER_RANK);
    let rank = PROVIDER_RANK;
    if (typeof rawRank === 'number' && Number.isFinite(rawRank)) {
        rank = rawRank;
    }
    else {
        changed = true;
        repairs.push(`rank 非有限数字 "${String(rawRank)}"，已回退为 ${PROVIDER_RANK}`);
    }
    // 4. cache
    const rawCache = unwrapLazy(target.cache, true);
    let cache = true;
    if (typeof rawCache === 'boolean') {
        cache = rawCache;
    }
    else if (rawCache === 'false' || rawCache === 0) {
        cache = false;
        changed = true;
        repairs.push('cache 字段已归一化为布尔值 false');
    }
    else if (rawCache === 'true' || rawCache === 1) {
        cache = true;
        changed = true;
        repairs.push('cache 字段已归一化为布尔值 true');
    }
    else {
        changed = true;
        repairs.push('cache 字段为未知类型，已恢复默认值 true');
    }
    // 5. watchSkills
    const rawWatch = unwrapLazy(target.watchSkills, false);
    let watchSkills = false;
    if (typeof rawWatch === 'boolean') {
        watchSkills = rawWatch;
    }
    else if (rawWatch === 'true' || rawWatch === 1) {
        watchSkills = true;
        changed = true;
        repairs.push('watchSkills 字段已归一化为布尔值 true');
    }
    else {
        if (rawWatch !== undefined && rawWatch !== false) {
            changed = true;
            repairs.push('watchSkills 字段为未知类型，已恢复默认值 false');
        }
    }
    // 6. 技能列表清洗
    const cleanList = (field) => {
        const rawList = target[field];
        const { names, dropped } = sanitizeSkillNames(rawList);
        if (dropped.length > 0) {
            changed = true;
            repairs.push(`${field} 包含 ${dropped.length} 个非法/脏技能名已剔除: ${dropped.join(', ')}`);
        }
        else if (rawList !== undefined && !Array.isArray(rawList)) {
            changed = true;
            repairs.push(`${field} 不是数组形态，已修复为空列表`);
        }
        return names;
    };
    const disabledSkills = cleanList('disabledSkills');
    const availableSkills = cleanList('availableSkills');
    const skillDir = typeof target.skillDir === 'string' && target.skillDir.trim() !== ''
        ? target.skillDir.trim()
        : undefined;
    const config = {
        providerName,
        rank,
        cache,
        watchSkills,
        loadMode,
        mcpEnabled,
        disabledSkills,
        availableSkills,
        ...(skillDir ? { skillDir } : {}),
    };
    return { config, changed, repairs };
}
/**
 * 启发式行扫描器：当 YAML 彻底损坏（如断电截断、乱码、语法破坏）无法正常解析时，
 * 从文本行残片中提取残存的有效配置字段。
 */
function scanCorruptedLines(text) {
    const lines = text.split(/\r?\n/);
    const cfbridge = {};
    const mcp = {};
    const rawRepairs = [];
    let currentListField = null;
    const extractedLists = {
        disabledSkills: [],
        availableSkills: [],
    };
    for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i].trim();
        if (!line || line.startsWith('#'))
            continue;
        // 检查是否包含内联列表: e.g. disabledSkills: [a, b, "c"]
        const inlineMatch = line.match(/^(disabledSkills|availableSkills)\s*:\s*\[(.*?)\]/i);
        if (inlineMatch) {
            const field = inlineMatch[1];
            const items = inlineMatch[2].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter((s) => s && isSkillName(s));
            if (items.length > 0) {
                extractedLists[field].push(...items);
                rawRepairs.push(`从断裂行中提取出内联 ${field}: ${items.join(', ')}`);
            }
            currentListField = null;
            continue;
        }
        // 检查列表键起始行: e.g. disabledSkills:
        const listKeyMatch = line.match(/^(disabledSkills|availableSkills)\s*:/i);
        if (listKeyMatch) {
            currentListField = listKeyMatch[1];
            continue;
        }
        // 如果处于列表上下文，匹配列表项: e.g. - turnstile-spin
        if (currentListField) {
            const itemMatch = line.match(/^-\s*['"]?([a-zA-Z0-9_-]+)['"]?/);
            if (itemMatch) {
                const item = itemMatch[1];
                if (isSkillName(item)) {
                    extractedLists[currentListField].push(item);
                }
                continue;
            }
            // 如果遇到其他冒号键，说明列表结束
            if (line.includes(':')) {
                currentListField = null;
            }
        }
        // 提取 loadMode
        const modeMatch = line.match(/loadMode\s*:\s*['"]?(global|preset)['"]?/i);
        if (modeMatch) {
            const mode = modeMatch[1].toLowerCase();
            cfbridge.loadMode = mode;
            rawRepairs.push(`从损坏行中恢复 loadMode="${mode}"`);
        }
        // 提取 mcpEnabled
        const mcpMatch = line.match(/mcpEnabled\s*:\s*(true|false)/i);
        if (mcpMatch) {
            const val = mcpMatch[1].toLowerCase() === 'true';
            cfbridge.mcpEnabled = val;
            rawRepairs.push(`从损坏行中恢复 mcpEnabled=${val}`);
        }
        // 提取 rank
        const rankMatch = line.match(/rank\s*:\s*(-?\d+)/i);
        if (rankMatch) {
            const num = parseInt(rankMatch[1], 10);
            if (Number.isFinite(num)) {
                cfbridge.rank = num;
                rawRepairs.push(`从损坏行中恢复 rank=${num}`);
            }
        }
        // 提取 cache / watchSkills
        const cacheMatch = line.match(/cache\s*:\s*(true|false)/i);
        if (cacheMatch) {
            cfbridge.cache = cacheMatch[1].toLowerCase() === 'true';
        }
        const watchMatch = line.match(/watchSkills\s*:\s*(true|false)/i);
        if (watchMatch) {
            cfbridge.watchSkills = watchMatch[1].toLowerCase() === 'true';
        }
        // 提取 MCP 相关参数
        const urlMatch = line.match(/url\s*:\s*['"]?(https?:\/\/[^\s'"\]]+)['"]?/i);
        if (urlMatch) {
            mcp.url = urlMatch[1];
            rawRepairs.push(`从损坏行中恢复 Cloudflare MCP 端点 URL: ${mcp.url}`);
        }
        const timeoutMatch = line.match(/toolCallTimeoutMs\s*:\s*(\d+)/i);
        if (timeoutMatch) {
            mcp.toolCallTimeoutMs = parseInt(timeoutMatch[1], 10);
        }
        const failMatch = line.match(/failOnStartupError\s*:\s*(true|false)/i);
        if (failMatch) {
            mcp.failOnStartupError = failMatch[1].toLowerCase() === 'true';
        }
    }
    // 归集列表
    for (const [key, items] of Object.entries(extractedLists)) {
        if (items.length > 0) {
            const unique = Array.from(new Set(items));
            cfbridge[key] = unique;
            rawRepairs.push(`成功抢救 ${key} 名单 (${unique.length} 项): ${unique.join(', ')}`);
        }
    }
    return { cfbridge, mcp, rawRepairs };
}
/**
 * 从损坏的 YAML 文本中提取配置。
 * 结合宽松解析与启发式文本扫描，最大程度抢救残存配置。
 */
export function extractCorruptedYaml(corruptedText) {
    const rawRepairs = [];
    // 阶段 1：尝试标准解析
    try {
        const parsed = parse(corruptedText);
        if (typeof parsed === 'object' && parsed !== null) {
            const cfbridge = {};
            const mcp = {};
            // 检查 cordis patch 结构
            let rows = [];
            if (Array.isArray(parsed)) {
                for (const item of parsed) {
                    if (Array.isArray(item?.insert))
                        rows.push(...item.insert);
                    else if (item?.id)
                        rows.push(item);
                }
            }
            else if (Array.isArray(parsed.insert)) {
                rows = parsed.insert;
            }
            else {
                // 单个配置对象
                rows = [parsed];
            }
            for (const row of rows) {
                if (!row || typeof row !== 'object')
                    continue;
                if (row.id === 'mcp-cloudflare' || row.serverName === 'cloudflare') {
                    const cfg = row.config || row;
                    if (cfg.url)
                        mcp.url = cfg.url;
                    if (cfg.toolCallTimeoutMs)
                        mcp.toolCallTimeoutMs = cfg.toolCallTimeoutMs;
                    if (cfg.failOnStartupError !== undefined)
                        mcp.failOnStartupError = cfg.failOnStartupError;
                    if (cfg.reconnect)
                        mcp.reconnect = cfg.reconnect;
                }
                else if (row.id === 'cfbridge' || row.name === '@wenaixi/cfbridge') {
                    const cfg = row.config || row;
                    if (cfg.loadMode)
                        cfbridge.loadMode = cfg.loadMode;
                    if (cfg.mcpEnabled !== undefined)
                        cfbridge.mcpEnabled = Boolean(cfg.mcpEnabled);
                    if (cfg.rank !== undefined)
                        cfbridge.rank = cfg.rank;
                    if (cfg.cache !== undefined)
                        cfbridge.cache = cfg.cache;
                    if (cfg.watchSkills !== undefined)
                        cfbridge.watchSkills = cfg.watchSkills;
                    if (Array.isArray(cfg.disabledSkills))
                        cfbridge.disabledSkills = sanitizeSkillNames(cfg.disabledSkills).names;
                    if (Array.isArray(cfg.availableSkills))
                        cfbridge.availableSkills = sanitizeSkillNames(cfg.availableSkills).names;
                }
                else {
                    // 兜底提取顶层字段
                    if (row.loadMode)
                        cfbridge.loadMode = row.loadMode;
                    if (row.mcpEnabled !== undefined)
                        cfbridge.mcpEnabled = Boolean(row.mcpEnabled);
                    if (Array.isArray(row.disabledSkills))
                        cfbridge.disabledSkills = sanitizeSkillNames(row.disabledSkills).names;
                }
            }
            return { cfbridge, mcp, rawRepairs: ['通过标准语法解析成功提取配置'] };
        }
    }
    catch (err) {
        rawRepairs.push(`标准 YAML 解析失败 (${err.message})，已切换至启发式扫描引擎抢救数据`);
    }
    // 阶段 2：启发式行扫描
    const scanned = scanCorruptedLines(corruptedText);
    return {
        cfbridge: scanned.cfbridge,
        mcp: scanned.mcp,
        rawRepairs: [...rawRepairs, ...scanned.rawRepairs],
    };
}
/**
 * 按照 DSH 官方契约重新生成标准、合法的 cordis.patch.yml 文本。
 */
/**
 * 本次及以上版本已移除、但用户 profile 里可能仍残留的历史配置键。
 *
 * 这些字段的代码已删除，但由于 schemastery 在非 strict 模式下会静默保留
 * 未知键、settings.update 又只做合并不删除，不主动清理就会永久留在磁盘上。
 */
const OBSOLETE_CONFIG_KEYS = ['modelHiddenSkills', 'userHiddenSkills'];
/**
 * 列出配置对象里仍然存在的历史遗留键。
 *
 * @param raw 任意配置对象（含 volatile 解包后的普通字面量）
 * @returns 命中的遗留键名；输入非对象时返回空数组
 */
export function obsoleteConfigKeys(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
        return [];
    const record = raw;
    return OBSOLETE_CONFIG_KEYS.filter((key) => Object.hasOwn(record, key));
}
export function generatePatchYaml(options = {}) {
    const { cfbridgeConfig = {}, mcpOverrides = {} } = options;
    // 清洗 cfbridge 配置
    const healed = healConfig(cfbridgeConfig).config;
    // 构造 cfbridge 自定义配置块
    const customConfig = [];
    if (cfbridgeConfig.loadMode === 'preset') {
        customConfig.push('        loadMode: preset');
    }
    else if (healed.loadMode === 'global') {
        customConfig.push('        loadMode: global');
    }
    if (healed.mcpEnabled === false) {
        customConfig.push('        mcpEnabled: false');
    }
    if (healed.rank !== PROVIDER_RANK) {
        customConfig.push(`        rank: ${healed.rank}`);
    }
    if (!healed.cache) {
        customConfig.push('        cache: false');
    }
    if (healed.watchSkills) {
        customConfig.push('        watchSkills: true');
    }
    const renderList = (field, items) => {
        if (items.length > 0) {
            customConfig.push(`        ${field}:`);
            for (const item of items) {
                customConfig.push(`          - ${item}`);
            }
        }
    };
    renderList('disabledSkills', healed.disabledSkills);
    const cfbridgeConfigBlock = customConfig.length > 0
        ? `\n      config:\n${customConfig.join('\n')}`
        : '';
    const mcpUrl = mcpOverrides.url || 'https://mcp.cloudflare.com/mcp';
    const timeoutMs = mcpOverrides.toolCallTimeoutMs ?? 120000;
    const failOnStartupError = mcpOverrides.failOnStartupError ?? false;
    const authHeader = "          Authorization: !!js '`Bearer ${process.env.CLOUDFLARE_API_TOKEN}`'";
    const lines = [
        '# @wenaixi/cfbridge — DSH Bundle Patch（host composition）',
        '#',
        '# 安装后作为 web profile 的一个 Bundle 层全局生效；所有会话均自动获得',
        '# Cloudflare Code Mode MCP 三工具与 cfbridge SkillProvider 提供的 14 个按需技能。',
        '#',
        '# 设计要点：',
        '# 1. mcp-cloudflare：走 dsh-mcp-client，把 mcp__cloudflare__* 工具注册到 host 的 tools registry。',
        '# 2. cfbridge：按包名挂载 TypeScript 编译产物，Provider 在 list() 解析技能元数据，get() 按需读取正文。',
        '# 3. 不在 patch 中重复声明 persona / agent-instructions / tool-fs / skill-filesystem /',
        '#    tool-skill / planning 等 host 已提供的 agent 栈行。',
        '# 4. Authorization 用 !!js 动态引用 process.env.CLOUDFLARE_API_TOKEN；token 只放在被忽略的',
        '#    %USERPROFILE%\\.dsh\\.env 中。',
        '# 5. failOnStartupError 保持 false：无 token 时不阻断 DSH 启动，工具调用时再报告配置问题。',
        '',
        '- insert:',
        '    - id: mcp-cloudflare',
        "      name: '@deepseek-ai/dsh-mcp-client'",
        '      config:',
        '        serverName: cloudflare',
        '        transport: streamable-http',
        `        url: ${mcpUrl}`,
        '        headers:',
        authHeader,
        `        toolCallTimeoutMs: ${timeoutMs}`,
        `        failOnStartupError: ${failOnStartupError}`,
        '        # 关闭时 mcp-client 会把原始 error 直接 warn 进日志，可能回显 Bearer token。',
        '        expandTemplates: true',
        '        reconnect:',
        '          enabled: true',
        '          initialDelayMs: 500',
        '          maxDelayMs: 30000',
        '          maxAttempts: 10',
        '',
        `    - id: cfbridge`,
        `      name: '@wenaixi/cfbridge'${cfbridgeConfigBlock}`,
        '',
    ];
    return lines.join('\n');
}
/**
 * 就地把 cfbridge 自己的两行换掉，保留同文件里其它插件的行与注释。
 *
 * 为什么不能整份重写：用户常把多个插件行放进同一份 patch。原实现用
 * generatePatchYaml() 从头生成整份文件，一次自愈就会把别的插件行全部抹掉
 * （备份救得回内容，但运行配置已经被清空）。
 *
 * @returns 合并后的文本；文件结构不可识别时返回 undefined，由调用方退回整份重写。
 */
function mergeIntoExistingPatch(originalText, regeneratedText) {
    let doc;
    let fresh;
    try {
        doc = parseDocument(originalText);
        fresh = parseDocument(regeneratedText);
    }
    catch {
        return undefined;
    }
    if (doc.errors?.length !== 0 || doc.contents == null)
        return undefined;
    const root = doc.contents;
    const freshRoot = fresh.contents;
    if (!Array.isArray(root.items))
        return undefined;
    // 从新生成的文本里取出本插件的两条 row（对象形式），供就地替换。
    const replacements = new Map();
    for (const item of freshRoot.items ?? []) {
        const row = item;
        const insert = row.get?.('insert');
        for (const r of insert?.items ?? []) {
            const id = r.get?.('id');
            if (typeof id === 'string')
                replacements.set(id, r);
        }
    }
    if (replacements.size === 0)
        return undefined;
    let touched = 0;
    for (const item of root.items) {
        const row = item;
        const insert = row.get?.('insert');
        if (insert?.items === undefined)
            continue;
        const nextItems = insert.items.map((r) => {
            const id = r.get?.('id');
            const replacement = typeof id === 'string' ? replacements.get(id) : undefined;
            if (replacement !== undefined) {
                touched += 1;
                return replacement;
            }
            return r;
        });
        // eslint-disable-next-line no-param-reassign
        insert.items = nextItems;
    }
    // 只要命中过一条就说明结构是我们认识的样子，就地替换即可。
    //
    // 早先要求「两条全命中」（touched === replacements.size），而真实 profile 的
    // patch 往往只写 cfbridge 一条，mcp-cloudflare 由 bundle 层提供。于是一条都
    // 对不上时这里返回 undefined，调用方退回整份重写——把同文件里 dsh-context、
    // ponytail 等十几个插件的配置一起抹掉。备份救得回内容，但运行配置已经被清空。
    return touched > 0 ? doc.toString() : undefined;
}
/**
 * 检查文件是否损坏，若是则自动备份原文件为 .bak.<timestamp>，并自动提取配置重新生成。
 */
export async function autoHealConfigFile(filePath, options = {}) {
    const { backup = true, dryRun = false } = options;
    let originalContent = '';
    let needsHealing = false;
    const repairs = [];
    try {
        originalContent = await readFile(filePath, 'utf8');
    }
    catch (err) {
        // 文件完全不存在或无法读取，直接生成全新默认配置
        const newContent = generatePatchYaml();
        if (!dryRun) {
            await writeFile(filePath, newContent, 'utf8');
        }
        return {
            healed: true,
            content: newContent,
            repairs: [`文件不存在或无法读取 (${err.message})，已自动生成健康的标准配置`],
        };
    }
    // 检验文件健康度
    try {
        const parsed = parse(originalContent);
        if (!parsed || typeof parsed !== 'object') {
            needsHealing = true;
            repairs.push('配置文件根结构不是有效对象');
        }
        else {
            // 检查关键标识是否存在
            const text = originalContent;
            // mcp-cloudflare 行不由本插件负责：它可能由 bundle 层提供，也可能被用户
            // 放到别的 patch 里。真实 web profile 的 patch 就只有 cfbridge 一行、
            // 没有 mcp-cloudflare——那是完全健康的状态。
            const hasMcp = /id:\s*mcp-cloudflare\b/.test(text);
            // 只要求「存在 Authorization 且值是 !!js 表达式」——不钉死变量名。
            // 原实现写死 CLOUDFLARE_API_TOKEN，用户改成 CF_TOKEN 这种更安全的名字
            // 就会被判「缺授权模板」，进而触发整份文件重写。
            const hasToken = /Authorization:\s*!!js\s+'`Bearer\s+\$\{[^}]+\}`'/.test(text)
                || /Authorization:\s*!!js\s+.{0,120}process\.env\./.test(text);
            // 判坏的唯一情形：本文件自己声明了 mcp-cloudflare，却没给出授权模板。
            // 文件里没有这个行时，token 由 bundle 层负责，本文件不该被要求写它。
            if (hasMcp && !hasToken) {
                needsHealing = true;
                repairs.push('配置文件缺少安全 Token 授权模板');
            }
        }
    }
    catch (err) {
        needsHealing = true;
        repairs.push(`YAML 语法损坏无法解析: ${err.message}`);
    }
    if (!needsHealing) {
        return { healed: false, content: originalContent, repairs: [] };
    }
    // 执行自愈流程
    let backupPath;
    if (backup && !dryRun) {
        backupPath = `${filePath}.bak.${Date.now()}`;
        try {
            await copyFile(filePath, backupPath);
            repairs.push(`已将损坏的原始配置安全备份至: ${backupPath}`);
        }
        catch (e) {
            repairs.push(`备份原文件失败: ${e.message}`);
        }
    }
    // 提取配置
    const extracted = extractCorruptedYaml(originalContent);
    repairs.push(...extracted.rawRepairs);
    // 重新生成健康的二行
    const regenerated = generatePatchYaml({
        cfbridgeConfig: extracted.cfbridge,
        mcpOverrides: extracted.mcp,
    });
    // 优先就地合并：只换本插件那两行，保留同文件里其它插件的行。
    // 合并不了（文件结构不可识别）才退回整份重写。
    const merged = mergeIntoExistingPatch(originalContent, regenerated);
    const newContent = merged ?? regenerated;
    if (!dryRun) {
        await writeFile(filePath, newContent, 'utf8');
        repairs.push(merged !== undefined
            ? '已就地修补 cfbridge/mcp-cloudflare 两行，其余插件配置原样保留'
            : '已根据提取到的有效配置自动重新生成标准配置文件');
    }
    return {
        healed: true,
        backupPath,
        content: newContent,
        repairs,
    };
}
//# sourceMappingURL=config-healer.js.map