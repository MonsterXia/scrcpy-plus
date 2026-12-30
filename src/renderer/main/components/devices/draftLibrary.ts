// SPDX-License-Identifier: MIT
import { action, observable } from 'mobx'

// A window-local invalidation marker. Script contents stay in the library.
const revision = observable.box(0)
export const draftSaved = action(() => revision.set(revision.get() + 1))
export const draftRevision = () => revision.get()
