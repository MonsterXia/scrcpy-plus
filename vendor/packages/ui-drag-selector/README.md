# Luna Drag Selector

Drag selector for selecting multiple items.

Scrcpy Plus builds the local TypeScript and SCSS implementation under
`src/drag-selector/`. Listen for `select` during a gesture and query the final
rectangle in the `change` callback. The widget detaches document listeners on
release, pointer cancellation, window blur and destruction. See the
[migration record](../../../docs/maintenance/luna-icons-migration.md) for the
source boundary, rollback and test commands. The upstream README below and the
original LICENSE document the imported release.

## Demo

https://luna.liriliri.io/?path=/story/drag-selector

## Install

Add the following script and style to your page.

```html
<link rel="stylesheet" href="//cdn.jsdelivr.net/npm/luna-drag-selector/luna-drag-selector.css" />
<script src="//cdn.jsdelivr.net/npm/luna-drag-selector/luna-drag-selector.js"></script>
```

You can also get it on npm.

```bash
npm install luna-drag-selector --save
```

```javascript
import 'luna-drag-selector/luna-drag-selector.css'
import LunaDragSelector from 'luna-drag-selector'
```

## Usage

```javascript
const dragSelector = new DragSelector(container)
let selectedElements = []
dragSelector.on('select', () => {
  selectedElements = []
  if (dragSelector.isSelected(itemElement)) {
    selectedElements.push(itemElement)
  }
})
dragSelector.on('change', () => {
  console.log('Selection changed:', selectedElements)
})
```

## Api

### isSelected(el: HTMLElement): boolean

Check whether an element is selected.
