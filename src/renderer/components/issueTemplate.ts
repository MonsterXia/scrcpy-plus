// SPDX-License-Identifier: MIT
import { t } from 'common/util'

export type IssueFormat = 'github' | 'jira' | 'zentao'

// Supply only visible text and attachment flags. No raw logs, images, device
// objects, file paths or workflow arguments are needed to generate a template.
export interface ReviewedIssue {
  steps: string
  environment?: string[]
  failure?: string
  hasLogs?: boolean
  editedImage?: boolean
  hasRewind?: boolean
}

interface Fields extends ReviewedIssue {
  title: string
  expected: string
  actual: string
}

// A path may contain spaces. Omit the rest of that line rather than guessing
// where the private filename ends. Keep other lines and their indentation.
const privatePath = /(?:file:\/\/|\b[a-z]:[\\/]|\\\\[^\\]|(?:~|\$HOME|%USERPROFILE%)[\\/]|\/(?:users|home|private|volumes|tmp|var\/folders|storage|sdcard|data\/user)\/|data:(?:image|video)\/).*/gi
const assignment = /(?:(?:password|token|secret|api[_-]?key)[ \t]*:|\b[a-z_][a-z_0-9]*[ \t]*=(?![=>])).*/gi

export function issueTemplate(format: IssueFormat, fields: Fields) {
  const attachments = [
    fields.hasLogs && t('issueLogs'),
    fields.editedImage && t('issueImage'),
    fields.hasRewind && t('issueRewind'),
  ].filter(Boolean).map(label => '- ' + label)
  function section(label: string, value: string) {
    const redact = () => t('issueRedacted')
    const text = value.trim()
      ? value.replace(privatePath, redact).replace(assignment, redact)
      : t('issueMissing')
    switch (format) {
      case 'github': {
        // Keep literal Markdown, HTML and user-supplied backticks inside the block.
        let length = 3
        for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1)
        const fence = '`'.repeat(length)
        return ['## ' + label, fence, text, fence].join('\n')
      }
      case 'jira': return 'h2. ' + label + '\n' + text
      case 'zentao': return '[' + label + ']\n' + text
    }
  }
  return [
    section(t('issueSummary'), fields.title),
    section(t('reportSteps'), fields.steps),
    section(t('issueExpected'), fields.expected),
    section(t('issueActual'), [fields.failure, fields.actual].filter(Boolean).join('\n')),
    ...(fields.environment?.length ? [section(t('issueContext'), fields.environment.join('\n'))] : []),
    section(t('issueAttachments'), attachments.join('\n') || t('issueNoAttachments')),
  ].join('\n\n')
}
