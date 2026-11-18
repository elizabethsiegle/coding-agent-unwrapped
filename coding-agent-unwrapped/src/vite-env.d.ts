/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_UNWRAPPED_HANDLE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
