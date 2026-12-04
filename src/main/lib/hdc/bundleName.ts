export function isHarmonyBundleName(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_.]{0,254}$/.test(value)
}
