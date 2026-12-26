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

export function productName(version?: string) {
  return versionParts(version) ? "Padux v" + version : "Padux"
}

export type GitHubInfo = { version: string; ready: boolean }
