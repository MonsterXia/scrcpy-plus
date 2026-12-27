// SPDX-License-Identifier: MIT
import castPath from '@scrcpy-plus/utilities/castPath'
import strTpl from '@scrcpy-plus/utilities/strTpl'
import { observable, runInAction } from 'mobx'
import english from './langs/en-US.json'
import chinese from './langs/zh-CN.json'

type Dictionary = Record<string, any>
type Key = string | string[]

const englishLocale = 'en-US'
const selected = observable.box(englishLocale)
const catalogs = new Map<string, Dictionary>()

function addEntries(locale: string, entries: Dictionary) {
  catalogs.set(locale, { ...catalogs.get(locale), ...entries })
}

export function init(languages: Record<string, Dictionary>) {
  for (const [locale, entries] of Object.entries(languages)) addEntries(locale, entries)
}

init({ [englishLocale]: english, 'zh-CN': chinese })

export function hasLocale(locale: string) {
  return catalogs.has(locale)
}

export function resolveLocale(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const locale = value.trim().replace(/_/g, '-').toLowerCase()
  for (const registered of catalogs.keys()) {
    if (registered.toLowerCase() === locale) return registered
  }
  switch (locale.split('-')[0]) {
    case 'zh': return 'zh-CN'
    case 'en': return englishLocale
  }
}

export function getLocale() {
  return selected.get()
}

function lookup(locale: string, key: Key, data?: Dictionary): string {
  const catalog = catalogs.get(locale)
  if (!catalog) return ''
  let entry: any = catalog
  for (const part of castPath(key, catalog)) {
    if (!entry || !Object.hasOwn(entry, part)) return ''
    entry = entry[part]
  }
  if (typeof entry === 'string') return data ? strTpl(entry, data) : entry
  if (typeof entry === 'function' && data) return entry(data)
  return ''
}

export const i18n = {
  locale(language: string) {
    runInAction(() => selected.set(language))
  },
  set: addEntries,
  t(key: Key, data?: Dictionary) {
    return lookup(getLocale(), key, data)
  },
}

export function t(key: Key, data?: Dictionary): string {
  const translated = i18n.t(key, data) || lookup(englishLocale, key, data)
  return translated || (typeof key === 'string' ? key : key.join('.'))
}
