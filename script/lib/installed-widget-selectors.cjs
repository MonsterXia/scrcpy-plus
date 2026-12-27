// The HAP acceptance probes can also target an installed 1.0.4 desktop.
// Keep its original class names here, outside the renderer and current CSS.
function widget(part) {
  return ':is(.ui-' + part + ', .luna-' + part + ')'
}

module.exports = {
  grid: widget('data-grid'),
  row: widget('data-grid-node'),
  notification: widget('notification'),
  noticeItem: widget('notification-item'),
  disabledToolbar: widget('toolbar-disabled'),
  count: '[data-application-count], ' + widget('toolbar-item-text'),
  confirmation: '[role="alertdialog"], .ui-modal:not(.ui-modal-hidden), .luna-modal:not(.luna-modal-hidden)',
  tab: widget('tab-item'),
}
