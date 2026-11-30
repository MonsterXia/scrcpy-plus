import { AutomationFault } from '../../../common/automation/protocol'
import type { AutomationContext } from '../../../common/automation/protocol'
import { androidGetTopBundle } from '../../lib/devices/androidInspection'
import { androidGetWebviews, androidReadWebviewDom } from '../../lib/devices/androidWebviews'
import { harmonyGetWebviews, harmonyReadWebviewDom } from '../../lib/hdc/webviewInspection'
import type { TargetTools } from './harmonyTools'
import { waitForRead } from './waitForRead'
import { workspaceArtifact } from './workspaceArtifacts'

function webTools(
  list: (key: string, c: AutomationContext) => Promise<unknown[]>,
  dom: (key: string, id: string, c: AutomationContext) => Promise<{ bytes: Buffer; truncated: boolean } | undefined>,
): TargetTools {
  function read<T>(context: AutomationContext, operation: (c: AutomationContext) => Promise<T>) {
    const cancel = new AbortController()
    const signal = AbortSignal.any([cancel.signal, context.signal])
    return waitForRead(context, () => operation({ ...context, signal })).finally(() => cancel.abort())
  }
  return {
    'webviews.list': (_params, context, target) => read(context, c => list(target.key, c)),
    'webviews.dom': (params, context, target) => read(context, async c => {
      const result = await dom(target.key, params.targetId as string, c)
      if (!result) throw new AutomationFault('NOT_FOUND', 'The selected WebView page is no longer available')
      return workspaceArtifact('text/html', result.bytes, { truncated: result.truncated })
    }),
  }
}

export const androidWebTools = webTools(
  async (key, c) => {
    const { pid } = await androidGetTopBundle(key, c.signal)
    return pid ? androidGetWebviews(key, pid, c.signal) : []
  },
  async (key, id, c) => {
    const { pid } = await androidGetTopBundle(key, c.signal)
    if (pid) return androidReadWebviewDom(key, pid, id, c.signal)
  },
)

export const harmonyWebTools = webTools(harmonyGetWebviews, harmonyReadWebviewDom)
