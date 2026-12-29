// SPDX-License-Identifier: MIT
const { test } = require('node:test')
const assert = require('node:assert/strict')
const load = require('./helpers/load-automation.cjs')
const { findGuides } = load('src/renderer/main/components/workspace/searchGuides.ts')

const examples = {
  theme: ['主题与深色模式', 'Theme and dark mode', '夜间模式', '界面太亮', 'too dark'],
  language: ['显示语言', 'Display language', 'locale', '看不懂界面', 'wrong language'],
  hdc: ['HDC 路径', 'HDC path', '鸿蒙调试工具', '找不到 HDC', 'HDC not found'],
  mcp: ['MCP 配置', 'MCP setup', 'Codex', '本地服务不可用', 'MCP connection failed'],
  ports: ['端口映射', 'Port mapping', 'reverse forwarding', '端口不通', 'port in use'],
  remote: ['遥控器（鸿蒙）', 'Remote control', '电源键', '按键没反应', 'buttons not working'],
  automation: ['自动化测试', 'Workflow automation', '运行脚本', '断言失败', 'control not found'],
  package: ['离线分析安装包', 'Offline package analysis', 'APK', '安装包太大', 'duplicate files'],
  layout: ['检查布局', 'Check layout', '控件树', '文字越界', 'overlapping buttons'],
  contrast: ['文字对比度', 'Text contrast', 'WCAG', '看不清文字', 'low contrast'],
  localization: ['中英文对照', 'Chinese and English', 'i18n', '译文截断', 'translation cut off'],
  entries: ['核对预期入口', 'Check expected entries', '入口清单', '找不到入口', 'missing button'],
  ocr: ['识别截图文字', 'Recognize screenshot text', '图片转文字', '未找到文字', 'no text found'],
  connection: ['找不到设备', 'Device not detected', 'USB 调试', '无设备', '识别不了手机', '黑屏', '投屏卡顿',
    'no devices', 'phone not recognized', 'black screen', 'mirroring lag', 'can’t find device'],
  ios: ['信任 iPhone', 'Trust this iPhone', 'WDA', '签名过期', 'iPhone not detected'],
  recording: ['录制与回放', 'Record and replay', '回放操作', '回放失败', 'cannot record'],
  shortcuts: ['键盘快捷键', 'Keyboard shortcuts', '热键', '快捷键冲突', 'shortcut not working'],
}

test('offline help lists each topic once in the same order in both languages', () => {
  for (const query of ['离线帮助', 'OFFLINE help', '  Ｏｆｆｌｉｎｅ　ＨＥＬＰ  ']) {
    assert.deepEqual(findGuides(query), Object.keys(examples))
  }
})

test('bilingual task names, aliases and symptoms put the relevant guide first', () => {
  for (const [key, queries] of Object.entries(examples)) {
    for (const query of queries) assert.equal(findGuides(query)[0], key, query)
  }
})

test('mixed scripts, spaces, keyboard chords, case and full-width letters work without changing locales', () => {
  for (const [query, expected] of [
    ['  Ｈ ｄ Ｃ　路 径 ', 'hdc'], ['ＭＣＰ配置', 'mcp'], ['pOrT   反向转发', 'ports'], ['ＯＣＲ提取', 'ocr'],
    ['投 屏\t卡 顿', 'connection'], ['iPhone黑屏', 'ios'], ['切换 Dark Mode', 'theme'], ['text 取色', 'contrast'],
    ['translation 换行', 'localization'], ['CMD ＋ K', 'shortcuts'], ['Ctrl+K', 'shortcuts'], ['⌘K', 'shortcuts'],
  ]) assert.deepEqual(findGuides(query), [expected], query)
})

test('exact and prefix matches precede incidental terms without repeating a guide', () => {
  assert.deepEqual(findGuides('黑屏'), ['connection', 'ios'])
  assert.deepEqual(findGuides('black screen'), ['connection', 'ios'])
  assert.deepEqual(findGuides('automation'), ['automation', 'mcp'])
  assert.deepEqual(findGuides('自动化'), ['automation', 'mcp'])
  assert.equal(findGuides('device')[0], 'connection')
  assert.equal(findGuides('设备')[0], 'connection')
  assert.deepEqual(findGuides('ocr OCR 提取文字'), ['ocr'])
})

test('empty input, unrelated tools, device aliases and app identifiers leave workspace results alone', () => {
  for (const query of [
    '', ' \t　', 'Logcat', 'Note', 'NOTES', '实验室', 'Twins', 'ORG.EXAMPLE', 'org.notes', 'org.example.ocr',
    'android:usb', 'ios:iphone', 'iPhone 15', 'HDC-123', 'MCP unknown', 'OCR 实验室', '录屏', '.*', '__proto__',
  ]) assert.deepEqual(findGuides(query), [], query)
})
