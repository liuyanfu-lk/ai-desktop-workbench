import type { AppInfo } from './types'

declare global {
  interface Window {
    workbench?: {
      getInfo: () => Promise<AppInfo>
    }
  }
}

export {}
