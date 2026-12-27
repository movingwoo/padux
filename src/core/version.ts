// Product versions come from GitHub. Signed build numbers order installs on one host.
export function versionParts(version: unknown) {
  if (typeof version !== "string" || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) return
  const parts = version.split(".").map(Number)
  if (parts.every(Number.isSafeInteger)) return parts
}

export function newer(version: string, current?: string) {
  const target = versionParts(version)
  const installed = versionParts(current)
  if (!target) return false
  if (!installed) return true
  for (let i = 0; i < 3; i++) {
    if (target[i] !== installed[i]) return target[i] > installed[i]
  }
  return false
}

export function versionLabel(version?: string) {
  return versionParts(version) ? "v" + version : "개발용 빌드"
}

export function productName(version?: string) {
  return "Padux " + versionLabel(version)
}

export type GitHubInfo = { version: string; ready: boolean }
