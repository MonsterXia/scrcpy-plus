// Requires one already authorized device on the existing local HDC server.
// Never starts/kills HDC, changes device settings, or enumerates applications.
// node script/check-target-refresh-live.mjs <evidence-directory>
import { checkTargetRefresh } from './lib/check-target-refresh.mjs'

await checkTargetRefresh('enumeration')
