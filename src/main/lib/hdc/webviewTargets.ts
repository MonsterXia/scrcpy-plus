import axios from 'axios'

export function hasWebviewSocket(list: string, pid: number, listeningOnly = false) {
  // /proc/net/unix: Num RefCount Protocol Flags Type St Inode Path.
  return list.split('\n').some(line => {
    const fields = line.trim().split(/\s+/)
    return fields.length === 8 && /^[\da-f]+:$/i.test(fields[0]) &&
      fields.slice(1, 6).every(value => /^[\da-f]+$/i.test(value)) &&
      (!listeningOnly || (/^0+$/.test(fields[2]) && /^0*10000$/.test(fields[3]) &&
        /^0*1$/.test(fields[4]) && /^0*1$/.test(fields[5]))) &&
      /^\d+$/.test(fields[6]) && fields[7] === `@webview_devtools_remote_${pid}`
  })
}

export async function readWebviewTargets(port: number, signal: AbortSignal) {
  const { data } = await axios.get(`http://127.0.0.1:${port}/json`, {
    signal, proxy: false, maxRedirects: 0, maxContentLength: 2 * 1024 * 1024,
    responseType: 'json', transitional: { silentJSONParsing: false },
  })
  if (!Array.isArray(data) || !data.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
    throw new Error('Invalid WebView target list')
  }
  return data
}
