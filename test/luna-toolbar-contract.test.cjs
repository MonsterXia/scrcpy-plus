// SPDX-License-Identifier: MIT
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { JSDOM } = require('jsdom')

for (const format of ['cjs', 'esm']) {
  test(format + ' toolbar preserves item, value, DOM ownership and event contracts', async () => {
    const dom = new JSDOM('<main class="application"></main>')
    const { window } = dom
    global.window = window
    global.document = window.document
    const { default: Toolbar } = format === 'esm' ? await import('luna-toolbar') : { default: require('luna-toolbar') }
    const host = document.querySelector('main')
    const bar = new Toolbar(host, { theme: 'dark' })
    const events = []
    bar.on('change', (...args) => events.push(args))
    assert.equal(bar.$container.get(0), host)
    assert.equal(bar.c('.item:hover'), '.luna-toolbar-item:hover')
    assert.equal(bar.c(':not(.luna-toolbar-item)'), ':not(.luna-toolbar-item)')
    assert.equal(bar.c('Ready: <b class="item">yes</b>'), 'Ready: <b class="luna-toolbar-item">yes</b>')
    assert.equal(bar.c('item item-text'), 'luna-toolbar-item luna-toolbar-item-text')
    assert.equal(bar.c('<b class="item">Text</b>'), '<b class="luna-toolbar-item">Text</b>')
    assert.ok(host.matches('.luna-toolbar.luna-toolbar-theme-dark'))
    const text = bar.appendText('<b>literal</b>')
    assert.equal(text.container.textContent, '<b>literal</b>')
    assert.equal(text.container.childElementCount, 0)
    text.setText('updated')
    assert.equal(text.container.textContent, 'updated')
    assert.equal(bar.appendHtml('<b>markup</b>').container.firstChild.tagName, 'B')
    const custom = document.createElement('strong')
    let clicks = 0
    const button = bar.appendButton(custom, event => {
      assert.equal(event.origEvent.type, 'click')
      clicks++
    }, 'hover')
    const native = button.container.firstChild
    assert.ok(native.matches('button.luna-toolbar-hover'))
    assert.equal(native.firstChild, custom)
    native.click()
    button.setHandler(() => clicks += 10)
    button.setState('active')
    native.click()
    assert.equal(clicks, 11)
    assert.ok(native.matches('.luna-toolbar-active'))
    button.disable()
    assert.ok(button.container.matches('.luna-toolbar-disabled'))
    button.enable()
    const input = bar.appendInput('query', 'before', 'Search')
    const number = bar.appendNumber('number', 3, { step: 0.5 })
    const checkbox = bar.appendCheckbox('flag', false, 'Label')
    const select = bar.appendSelect('choice', 'b', 'Choices', { Alpha: 'a', Beta: 'b' })
    input.container.firstChild.value = 'after'
    number.container.firstChild.value = '4.5'
    select.container.firstChild.value = 'a'
    checkbox.container.firstChild.checked = true
    for (const item of [input, number, select, checkbox]) {
      item.container.firstChild.dispatchEvent(new window.Event('change', { bubbles: true }))
    }
    assert.deepEqual(events, [['query', 'after', 'before'], ['number', 4.5, 3], ['choice', 'a', 'b'], ['flag', true, false]])
    select.setValue('b')
    select.setOptions({ Renamed: 'b' })
    checkbox.setValue(false)
    assert.equal(select.container.firstChild.value, 'b')
    assert.equal(checkbox.container.firstChild.checked, false)
    assert.equal(events.length, 4)
    bar.appendSpace()
    bar.appendSeparator()
    assert.equal(host.querySelectorAll('.luna-toolbar-item').length, 9)
    bar.remove(button)
    assert.equal(native.isConnected, false)
    bar.clear()
    assert.equal(host.children.length, 0)
    const child = new Toolbar(document.createElement('aside'))
    let destroyed = 0
    child.once('destroy', () => destroyed++)
    bar.addSubComponent(child)
    bar.setOption('theme', 'light')
    assert.equal(child.getOption('theme'), 'light')
    bar.destroy()
    assert.equal(destroyed, 1)
    assert.equal(host.className, 'application')
    dom.window.close()
  })
}

test('React fields report item and toolbar changes with the original controlled value', async () => {
  const dom = new JSDOM('<main></main>')
  global.window = dom.window
  global.document = dom.window.document
  global.IS_REACT_ACT_ENVIRONMENT = true
  const React = require('react')
  const { createRoot } = require('react-dom/client')
  for (const fields of [require('luna-toolbar/react'), await import('luna-toolbar/react')]) {
    const root = createRoot(document.querySelector('main'))
    const h = React.createElement
    const calls = []
    const changed = (...args) => calls.push(args)
    const controls = (theme, checked) => h(fields.default, { theme, className: 'custom', onChange: changed },
      h(fields.LunaToolbarText, { text: '<text>' }),
      h(fields.LunaToolbarInput, { keyName: 'q', value: 'old', onChange: changed }),
      h(fields.LunaToolbarSelect, { keyName: 'choice', title: 'Choose', options: { Alpha: 'a', Beta: 'b' }, value: 'a', onChange: changed }),
      h(fields.LunaToolbarNumber, { keyName: 'n', value: 1, onChange: changed }),
      h(fields.LunaToolbarCheckbox, { keyName: 'flag', label: 'Enabled', value: checked, onChange: changed }),
      h(fields.LunaToolbarButton, { onClick: () => changed('click'), disabled: true }, 'Action'),
      h(fields.LunaToolbarHtml, null, h('i', null, 'child')),
      h(fields.LunaToolbarSeparator), h(fields.LunaToolbarSpace))
    await React.act(() => root.render(controls('light', false)))
    const toolbar = document.querySelector('.custom.luna-toolbar')
    const check = toolbar.querySelector('input[type=checkbox]')
    assert.equal(toolbar.querySelector('label').htmlFor, check.id)
    assert.equal(toolbar.querySelector('.luna-toolbar-item-text').innerHTML, '&lt;text&gt;')
    assert.equal(toolbar.querySelector('.luna-toolbar-item-html i').textContent, 'child')
    assert.equal(toolbar.querySelectorAll('.luna-toolbar-item').length, 9)
    await React.act(() => {
      toolbar.querySelector('button').click()
      check.click()
      const select = toolbar.querySelector('select')
      select.value = 'b'
      select.dispatchEvent(new window.Event('change', { bubbles: true }))
      for (const [type, value] of [['text', 'new'], ['number', '4']]) {
        const input = toolbar.querySelector('input[type=' + type + ']')
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value)
        input.dispatchEvent(new window.Event('input', { bubbles: true }))
      }
    })
    assert.deepEqual(calls, [[true, false], ['flag', true, false], ['b', 'a'], ['choice', 'b', 'a'],
      ['new', 'old'], ['q', 'new', 'old'], ['4', 1], ['n', '4', 1]])
    await React.act(() => root.render(controls('dark', true)))
    assert.equal(document.querySelector('.luna-toolbar-theme-dark'), toolbar)
    assert.ok(check.checked)
    const external = ({ onChange }) => h('button', { onClick: () => onChange('new', 'old') }, 'external')
    const change = (...args) => calls.push(args)
    await React.act(() => root.render(h(fields.default, { onChange: change },
      h(external, { keyName: 'custom', onChange: change }),
      h(fields.LunaToolbarNumber, { keyName: 'n', value: 3 }))))
    calls.length = 0
    const number = toolbar.querySelector('input[type=number]')
    await React.act(() => {
      toolbar.querySelector('button').click()
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(number, '')
      number.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
    assert.deepEqual(calls, [['new', 'old'], ['custom', 'new', 'old'], ['n', '', 3]])
    assert.equal(number.value, '')
    await React.act(() => root.unmount())
    assert.equal(document.querySelector('main').childElementCount, 0)
  }
  dom.window.close()
})
