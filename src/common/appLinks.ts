// SPDX-License-Identifier: MIT
export interface LinkRequest {
  key: string
  platform: 'android' | 'harmony' | 'ios'
  connectionGeneration: number
  androidUserId?: string
  app: string
  url: string
  marker: string
}

export interface LinkResult {
  receipt: 'accepted' | 'rejected' | 'unmatched' | 'unknown' | 'unsent'
  state: 'matched' | 'chooser' | 'wrongApp' | 'timeout' | 'unavailable' | 'disconnected'
    | 'rejected' | 'unmatched' | 'cancelled' | 'browser'
  foreground?: string
}

export type OpenAppLink = (id: string, request: LinkRequest) => Promise<LinkResult>
export type LinkTarget = Pick<LinkRequest, 'platform' | 'key' | 'connectionGeneration'>
export type LinkCapability = 'uri' | 'viewData' | 'iosWda' | 'iosBusy' | 'iosUpdate' | 'unavailable' | 'disconnected'
export type CheckAppLink = (target: LinkTarget) => Promise<LinkCapability>

// Keep the literal path. URL normalization (including dot segments) can
// otherwise make the preview and saved destination differ from the dispatch.
export function previewLink(value: string) {
  if (typeof value !== 'string' || value.length > 4096 || /[\s\\\p{Cc}\p{Cf}]/u.test(value) ||
      /%(?![a-f\d]{2})/i.test(value)) return
  const parts = /^([a-z][a-z\d+.-]*):\/\/([a-z\d._-]+(?::\d+)?)(\/[^?#]*)?/i.exec(value)
  if (!parts || !['?', '#', undefined].includes(value[parts[0].length])) return
  const [base, scheme, host, path = ''] = parts
  if (/^(?:javascript|data|file|content|intent|about|blob|chrome|vbscript)$/i.test(scheme)) return
  try {
    const parsed = new URL(value)
    if (!parsed.hostname || parsed.username || parsed.password || parsed.hostname.toLowerCase() !== host.split(':')[0].toLowerCase() ||
        (parsed.pathname !== (path || '/') && parsed.pathname !== path && parsed.pathname !== encodeURI(path))) return
    const parameters = Array.from(parsed.searchParams.keys(), key =>
      /^[a-z][\w.[\]-]{0,39}$/i.test(key) ? key : '…')
    return { base, scheme, host, path, parameters, fragment: value.includes('#') }
  } catch { return }
}

export function validLinkRequest(request: LinkRequest) {
  return !!request && typeof request.key === 'string' && !!request.key &&
    Number.isSafeInteger(request.connectionGeneration) && request.connectionGeneration > 0 &&
    typeof request.app === 'string' && request.app.length <= 255 &&
    typeof request.marker === 'string' && !!request.marker.trim() && request.marker.length <= 256 &&
    !!previewLink(request.url) &&
    ((request.platform === 'ios' && /^[a-z0-9][a-z0-9.-]*$/i.test(request.app) && request.androidUserId === undefined) ||
      (request.platform === 'harmony' && /^[a-z][\w.]*$/i.test(request.app) && request.androidUserId === undefined) ||
      (request.platform === 'android' && /^[a-z]\w*(?:\.[a-z]\w*)*$/i.test(request.app) &&
        typeof request.androidUserId === 'string' && /^\d+$/.test(request.androidUserId)))
}

export interface FavoriteLink {
  id: string
  title: string
  app: string
  base: string
}

export function favoriteLink(id: string, title: string, app: string, url: string): FavoriteLink | undefined {
  const base = previewLink(url)?.base
  if (!base || typeof id !== 'string' || !id || typeof title !== 'string' || !title.trim() ||
      title.length > 64 || typeof app !== 'string' || !app || app.length > 255) return
  return { id, title: title.trim(), app, base }
}
