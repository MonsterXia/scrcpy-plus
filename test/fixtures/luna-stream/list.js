// SPDX-License-Identifier: MIT
import VirtualList from 'luna-virtual-list'
import 'luna-virtual-list/css'

export async function checkList({ host, assert, until }) {
  host.style.cssText = 'height:160px;width:400px'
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
    host.querySelectorAll('.luna-virtual-list-items > div').length < 100,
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
  list.clear()
  list.append(make(5))
  await until(() => host.textContent === '5', 'clear and append')
  list.destroy()
  assert(
    !host.classList.contains('luna-virtual-list') && !host.children.length,
    'release list',
  )
  return { rows: items.length, measuredHeight: 64000, manualPosition: 32000 }
}
