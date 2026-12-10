import { useCallback, useSyncExternalStore } from 'react'

/** true mientras se cumpla la media query. */
export function useMedia(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const m = matchMedia(query)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches)
}
