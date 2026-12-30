// These HDC/ordering fixtures exercise the production picker element tree and
// handlers. Full React mounting, focus and single-flight coverage lives in
// workspace-navigation.test.cjs; only hooks are inert at this module boundary.
module.exports = function targetPicker(load, store, notifications) {
  const Component = load('src/renderer/main/components/workspace/DeviceSwitcher.tsx', {
    react: { useState: value => [value, () => {}], useRef: value => ({ current: value }), useEffect() {} },
    'mobx-react-lite': { observer: component => component },
    '../../store': { __esModule: true, default: store },
    '../../workspace': load('src/renderer/main/workspace.ts', {}),
    './DeviceSwitcher.module.scss': {},
    '../home/recents': { rememberDevice() {} },
    '../devices/deviceProfiles': load('src/renderer/main/components/devices/deviceProfiles.ts', {
      'common/util': { t: key => key },
      'common/deviceIdentity': load('src/common/deviceIdentity.ts', {}),
    }),
    'common/util': { t: key => key },
    'share/renderer/lib/util': { notify: (...args) => notifications.push(args) },
  }).default
  const children = Component().props.children
  const select = children.find(child => child?.type === 'select').props
  const options = [select.children].flat(Infinity).filter(Boolean)
    .flatMap(child => child.type === 'optgroup' ? child.props.children : [child])
    .map(option => [option.props.children, option.props.value])
  return { notifications, select: { ...select, options },
    refresh: children.find(child => child?.props?.['data-action'] === 'refresh-devices').props.onClick }
}
