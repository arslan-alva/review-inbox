import type { NotifySettings } from '../types'

export const DEFAULT_NOTIFY: NotifySettings = {
  isNewEnabled: true,
  isDigestEnabled: true,
  fromHour: 9,
  toHour: 18,
}

export const DIGEST_MINUTES = 60

export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, '0')}:00`,
}))

export const isActiveHour = (hour: number, settings: NotifySettings): boolean => {
  const { fromHour, toHour } = settings

  if (fromHour === toHour) {
    return true
  }

  return fromHour < toHour ? hour >= fromHour && hour < toHour : hour >= fromHour || hour < toHour
}
