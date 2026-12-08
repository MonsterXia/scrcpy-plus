const releasesPath = '/MonsterXia/scrcpy-plus/releases'

function releasePage(body, { page = 1, path = releasesPath, filterPhrase = null, anchors } = {}) {
  const anchorIds = anchors ?? Array.from(body.matchAll(/data-release-anchor="([^"]+)"/g), match => match[1])
  const route = { page, filterPhrase, navigation: { releases: path }, toc: anchorIds.map(anchorId => ({ anchorId })) }
  return `<html><body><react-app app-name="repo" initial-path="${path}?page=${page}">
    <script type="application/json" data-target="react-app.embeddedData">${JSON.stringify({ payload: { releasesIndexRoute: route } })}</script>
    ${body}
  </react-app></body></html>`
}

module.exports = { releasePage, releasesPath }
