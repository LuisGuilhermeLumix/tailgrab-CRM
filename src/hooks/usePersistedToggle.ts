import { useState } from 'react'

/**
 * Estado aberto/fechado lembrado no localStorage do navegador.
 * Se o localStorage não estiver disponível (modo privado, bloqueado), funciona só em memória.
 */
export function usePersistedToggle(key: string, defaultOpen = false): [boolean, () => void] {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(key)
      return saved === null ? defaultOpen : saved === '1'
    } catch {
      return defaultOpen
    }
  })

  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      window.localStorage.setItem(key, next ? '1' : '0')
    } catch {
      // sem localStorage: o estado vale só enquanto a página estiver aberta
    }
  }

  return [open, toggle]
}
