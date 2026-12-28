// SPDX-License-Identifier: MIT
export interface ProjectPreview {
  id: string
  manifest: string
  scripts: { name: string; file: string; text: string }[]
}

export type ProjectFileCommand =
  | { command: 'project-preview-export'; folder: string; scripts: { name: string; mappings: boolean }[] }
  | { command: 'project-preview-import' }
  | { command: 'project-save-export' | 'project-discard'; id: string }
  | { command: 'project-save-import'; id: string; folder: string; names: string[] }
