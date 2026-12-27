// SPDX-License-Identifier: MIT
import VirtualList from '@scrcpy-plus/ui-virtual-list'
import '@scrcpy-plus/ui-virtual-list/css'

export async function checkList({ host, assert, until }) {
  host.parentElement.style.height = '160px'
  host.style.width = '400px'
  const list = new VirtualList(host, { autoScroll: true })
  const make = (i) => {
    const row = document.createElement('div')
    row.style.height = (i % 2 ? 40 : 24) + 'px'
    row.textContent = String(i)
    return row
  }
  const items = Array.from({ length: 2000 }, (_, i) => make(i))
  items[0].style.width = '850px'
  list.setItems(items)
  await until(
    () => host.scrollHeight === 64000 && items.at(-1).isConnected,
    'measure all rows and follow tail',
  )
  assert(
    host.querySelectorAll('.ui-virtual-list-items > div').length < 100,
    'bounded DOM',
  )
  assert(
    host.scrollWidth === 850,
    'detached widest row remains horizontally reachable: ' + host.scrollWidth,
  )
  host.scrollTop = 32000
  await until(
    () =>
      items[1000].isConnected &&
      Math.abs(
        items[1000].getBoundingClientRect().top -
          host.getBoundingClientRect().top,
      ) < 1,
    'seek by measured height',
  )
  list.append(make(2000))
  await until(() => host.scrollHeight === 64024, 'append while reading')
  assert(host.scrollTop === 32000, 'manual position')
  list.scrollToEnd()
  await until(
    () => host.scrollTop + host.clientHeight >= host.scrollHeight - 1,
    'jump to tail',
  )
  items[0].style.height = '124px'
  list.update(items[0])
  await until(() => host.scrollHeight === 64124, 'remeasure a detached row')
  list.remove(items[0])
  await until(() => host.scrollHeight === 64000, 'remove measured row')
  assert(host.scrollWidth < 850, 'removing widest row shrinks horizontal range')
  items[0].style.height = '150px'
  list.append(items[0])
  await until(
    () => host.scrollHeight === 64150,
    'reinsert resized detached row',
  )
  items[0].style.height = '224px'
  list.clear()
  list.setItems(items)
  list.scrollToEnd()
  await until(
    () =>
      items.at(-1).isConnected &&
      host.scrollHeight === 64200 &&
      host.scrollTop + host.clientHeight >= host.scrollHeight - 1,
    'follow before selecting',
  )
  const marked = items.at(-1)
  const range = new Range()
  range.selectNodeContents(marked)
  window.getSelection().removeAllRanges()
  window.getSelection().addRange(range)
  marked.click()
  const beforeAppend = host.scrollTop
  for (let i = 0; i < 200; i++) list.append(make(i))
  await until(
    () => host.scrollHeight - beforeAppend > 5000,
    'append after selecting',
  )
  assert(
    host.scrollTop === beforeAppend &&
      window.getSelection().toString() === marked.textContent,
    'click holds the selected row during live traffic',
  )
  list.scrollToEnd()
  await until(
    () => host.scrollTop + host.clientHeight >= host.scrollHeight - 1,
    'resume following',
  )
  list.clear()
  list.append(make(5))
  await until(() => host.textContent === '5', 'clear and append')
  list.destroy()
  assert(
    !host.classList.contains('ui-virtual-list') && !host.children.length,
    'release list',
  )
  return { rows: items.length, measuredHeight: 64000, manualPosition: 32000 }
}
