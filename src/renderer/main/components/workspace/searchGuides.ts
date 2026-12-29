// SPDX-License-Identifier: MIT

// Search vocabulary only. Both languages are available regardless of the display locale.
const aliases = {
  theme: [
    '主题与深色模式', '主题', '切换主题', '外观设置', '夜间模式', '暗黑模式', '浅色模式', '切换深色模式', '深色主题', '界面太亮', '屏幕太暗',
    'theme and dark mode', 'theme', 'appearance', 'switch theme', 'dark mode', 'light mode', 'night mode', 'too bright', 'too dark',
  ],
  language: [
    '显示语言', '语言', '切换语言', '语言设置', '切换中文', '简体中文', '切换英文', '跟随系统', '看不懂界面',
    'display language', 'language', 'switch language', 'change language', 'locale', 'simplified Chinese', 'English', 'wrong language',
  ],
  hdc: [
    'HDC 路径', 'HDC 程序路径', '鸿蒙调试工具', '配置 HDC', 'HDC 设置', '找不到 HDC', 'HDC 不可用', 'HDC 启动失败',
    'HDC path', 'HDC', 'HDC executable path', 'HarmonyOS device connector', 'HDC not found', 'HDC unavailable',
  ],
  mcp: [
    'MCP 配置', '配置 MCP', 'AI 与自动化', '客户端设置', '工具权限', '测试连接', '本地服务不可用', 'MCP 连不上',
    'MCP setup', 'MCP', 'configure MCP', 'MCP server', 'AI & automation', 'AI client', 'Codex', 'Claude Code', 'Cursor',
    'test connection', 'tool access', 'MCP connection failed', 'local service unavailable',
  ],
  ports: [
    '端口映射', '端口转发', '正向转发', '反向转发', '反向端口转发', '端口被占用', '端口不通', '转发失败',
    'port mapping', 'ports', 'port forwarding', 'reverse forwarding', 'fport', 'rport', 'port in use', 'forwarding failed',
  ],
  remote: [
    '遥控器（鸿蒙）', '遥控器', '远程控制', '发送按键', '音量键', '返回键', '电源键', '按键没反应',
    'remote control', 'HarmonyOS remote', 'device buttons', 'volume keys', 'back button', 'power button', 'buttons not working',
  ],
  automation: [
    '自动化测试', '自动化', '工作流', '多设备自动化', '测试脚本', '运行脚本', '回放脚本', '断言失败', '找不到控件',
    'workflow automation', 'automation', 'automation tests', 'workflow', 'test script', 'run script', 'replay script',
    'assertion failed', 'control not found',
  ],
  package: [
    '离线分析安装包', '安装包分析', '分析安装包', '安装包对比', '查看权限', '包体积', '安装包太大', '重复内容',
    'offline package analysis', 'package analyzer', 'analyze package', 'APK', 'IPA', 'HAP', 'compare packages',
    'package size', 'package too large', 'duplicate files', 'declared permissions',
  ],
  layout: [
    '检查布局', '布局检查', '布局分析', '控件树', '组件树', '层级', '无障碍', '文字越界', '文字截断', '控件遮挡', '按钮重叠',
    'check layout', 'layout', 'layout inspector', 'component tree', 'UI hierarchy', 'accessibility', 'text overflow',
    'clipped text', 'truncated text', 'overlapping buttons',
  ],
  contrast: [
    '文字对比度', '对比度', '取色', '采样颜色', '前景色', '背景色', '颜色太浅', '看不清文字', '文字不清晰',
    'text contrast', 'contrast', 'contrast ratio', 'color picker', 'sample color', 'WCAG', 'low contrast', 'hard to read',
  ],
  localization: [
    '中英文对照', '中英文对比', '语言对比', '本地化', '国际化', '翻译变长', '译文截断', '英文按钮被截断', '换行变化',
    'Chinese and English', 'compare languages', 'localization', 'i18n', 'translation', 'translation cut off', 'line wrapping',
  ],
  entries: [
    '核对预期入口', '预期入口', '检查入口', '项目入口', '页面入口', '入口清单', '入口缺失', '找不到入口', '少了按钮',
    'check expected entries', 'expected entries', 'entry points', 'page entries', 'missing entry', 'missing button',
  ],
  ocr: [
    '识别截图文字', '截图识字', '文字识别', '识别文字', '提取文字', '图片转文字', '复制文字', '识别不到文字', '未找到文字',
    'recognize screenshot text', 'OCR', 'text recognition', 'extract text', 'image to text', 'copy text', 'no text found',
  ],
  connection: [
    '找不到设备', '设备', '连接诊断', '设备连接', '连接手机', '检测设备', 'USB 调试', 'ADB', '安卓', '无线调试', '无线连接',
    '无设备', '没有设备', '未连接设备', '未找到设备', '未检测到设备', '设备离线', '设备未授权', '设备识别失败',
    '找不到手机', '识别不了手机', '识别不到手机', '无法识别手机', '检测不到手机', '手机连不上', '连接失败', '连接中断', '无法连接',
    '投屏', '投屏失败', '无法投屏', '黑屏', '投屏黑屏', '没有画面', '投屏卡顿', '画面卡住', '投屏延迟', '掉帧',
    'device not detected', 'device', 'connection', 'connection diagnostics', 'connect phone', 'USB debugging', 'Android', 'wireless debugging', 'Wi-Fi',
    'no device', 'no devices', 'no connected device', 'device not found', 'phone not recognized', 'device is offline',
    "can't find device", 'cannot detect phone', 'phone not showing up', 'unrecognized device',
    'unauthorized', 'connection failed', 'cannot connect', 'disconnected', 'screen mirroring', 'black screen', 'blank screen',
    'no video', 'mirroring lag', 'laggy mirror', 'slow mirroring', 'mirroring stutters', 'frozen screen', 'frame drops',
  ],
  ios: [
    '信任 iPhone', '信任此电脑', '苹果手机', '开发者模式', '签名过期', '连接准备', 'iPhone 无法连接', 'iPhone 黑屏',
    'trust this iPhone', 'iOS', 'iPhone', 'WDA', 'WebDriverAgent', 'ReplayKit', 'trust this computer', 'developer mode',
    'signature expired', 'iPhone not detected', 'iPhone black screen',
  ],
  recording: [
    '录制与回放', '录制', '回放', '录制操作', '录制脚本', '回放操作', '重放', '无法录制', '回放失败', '录制中断',
    'record and replay', 'record', 'replay', 'recording', 'record actions', 'playback', 'cannot record', 'replay failed',
  ],
  shortcuts: [
    '键盘快捷键', '快捷键', '快捷键设置', '热键', '组合键', '绑定按键', '快捷键冲突', '快捷键没反应', '快捷键失效',
    'keyboard shortcuts', 'shortcuts', 'hotkeys', 'key bindings', 'shortcut conflict', 'shortcut not working', 'Ctrl+K', 'Cmd+K', '⌘K',
  ],
}
export type GuideKey = keyof typeof aliases

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ').replaceAll('’', "'")
}

const guides = (Object.keys(aliases) as GuideKey[]).map(key => {
  const phrases = aliases[key].map(normalize)
  return {
    key, phrases,
    compact: phrases.map(phrase => phrase.replaceAll(' ', '')),
    words: phrases.flatMap(phrase => phrase.split(' ')),
  }
})

export function findGuides(query: string): GuideKey[] {
  const text = normalize(query)
  if (!text) return []
  const compact = text.replaceAll(' ', '')
  if (['离线帮助', '离线说明', '帮助', 'offlinehelp', 'offlineguides', 'help'].includes(compact))
    return guides.map(guide => guide.key)

  // Keep package names and device identifiers intact. Split adjacent Latin and Chinese terms
  // so e.g. "OCR提取" can use vocabulary from different aliases of the same topic.
  const terms = text.split(/ |(?<=[a-z0-9])(?=\p{Script=Han})|(?<=\p{Script=Han})(?=[a-z0-9])/u)
  const matches: { key: GuideKey; score: number }[] = []
  for (const { key, phrases, words, compact: exact } of guides) {
    if (exact.includes(compact)) matches.push({ key, score: 3 })
    else if (text.length > 1 && phrases.some(phrase => phrase.startsWith(text))) matches.push({ key, score: 2 })
    else if (terms.every(term => term.length > 1 && words.some(word =>
      word.startsWith(term) || (/\p{Script=Han}/u.test(term) && word.includes(term))))) matches.push({ key, score: 1 })
  }
  return matches.sort((a, b) => b.score - a.score).map(match => match.key)
}
