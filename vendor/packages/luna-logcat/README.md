# Luna Logcat

Android logcat viewer.

## Demo

https://luna.liriliri.io/?path=/story/logcat

## Install

Add the following script and style to your page.

```html
<link rel="stylesheet" href="//cdn.jsdelivr.net/npm/luna-logcat/luna-logcat.css" />
<script src="//cdn.jsdelivr.net/npm/luna-logcat/luna-logcat.js"></script>
```

You can also get it on npm.

```bash
npm install luna-logcat --save
```

```javascript
import 'luna-logcat/luna-logcat.css'
import LunaLogcat from 'luna-logcat'
```

## Usage

```javascript
const logcat = new LunaLogcat(container, { filter: { message: 'timeout' } })
logcat.append({
  date: '2021-01-01 00:00:00',
  package: 'com.example',
  pid: 1234,
  tid: 1234,
  priority: 3,
  tag: 'tag',
  message: 'Request timeout',
})
```

## Configuration

* entries(IEntry[]): Log entries.
* filter(IFilter): Log filter.
* maxNum(number): Max entry number, zero means infinite.
* view('standard' | 'compact'): Log formatting.
* wrapLongLines(boolean): Wrap long lines.

## Api

### append(entry: IEntry): void

Append entry.

### clear(): void

Clear all entries.

### getSelection(): string

Get selected text.

### hasSelection(): boolean

Check if there is any selection.

### hasMatches(): boolean

Check whether any retained entry matches the active filters, including rows outside the viewport.

### snapshot(scope: 'filtered' | 'all'): IEntry[]

Copy the matching or all retained entries in arrival order, with the original messages and without DOM nodes.

### scrollToEnd(): void

Scroll to end.

## Types

### IFilter

* package(string): Package name.
* priority(number): Entry priority.
* tag(string): Tag name.
* message(string): Case-insensitive literal substring of the full message, including folded lines.
