import pins from "../../scripts/pins.json" with { type: "json" }

export const distros = ["debian", "alpine"] as const
export type Distro = (typeof distros)[number]
export const names = { debian: "Debian", alpine: "Alpine" }
export const versions = { debian: pins.distro.split("-")[1], alpine: pins.alpine.distro.split("-")[1] }
export const imageSizes = { debian: pins.size, alpine: pins.alpine.size }
export const GiB = 1024 ** 3
export type Resources = { cpus: number; memoryMiB: number; diskGiB: number }
export const cpuChoices = Array.from({ length: 16 }, (_, i) => i + 1)
export const memoryChoices = [512, 768, 1024, 1280, 1536, 1792, 2048, 2560, 3072, 3584, 4096]
export const diskChoices = [4, 8, 16, 32, 64, 128, 256]
export const defaultResources: Resources = { cpus: 2, memoryMiB: 1536, diskGiB: 4 }
export function validateResources(value: Resources) {
  if (
    !cpuChoices.includes(value.cpus) ||
    !memoryChoices.includes(value.memoryMiB) ||
    !diskChoices.includes(value.diskGiB)
  )
    throw Error("지원하지 않는 자원 설정입니다.")
  return value
}
export function kernelResources(value: Resources) {
  const { cpus, memoryMiB } = validateResources(value)
  return { cpus, memoryMiB, memoryFallbackMiB: [2048, 1536, 1024, 768, 512].filter((n) => n < memoryMiB) }
}
export function memoryLabel(mib: number) {
  return mib < 1024 ? mib + " MiB" : mib / 1024 + " GiB"
}
