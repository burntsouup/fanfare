import type { HotkeyStatus } from '@shared/types'

const LABELS = {
  active: 'Hotkey ready',
  disabled: 'Reaction off',
  paused: 'Hotkeys paused',
  unset: 'No hotkey set',
  conflict: 'Hotkey conflict',
  unavailable: 'Hotkey unavailable'
} satisfies Record<HotkeyStatus['code'], string>

export function HotkeyStatusLine({
  status
}: {
  status: HotkeyStatus | undefined
}): JSX.Element {
  if (!status) {
    return <div className="mt-1.5 text-xs text-paper/60">Checking shortcut…</div>
  }

  const color =
    status.code === 'active'
      ? 'text-emerald-300'
      : status.code === 'conflict'
        ? 'text-amber-300'
        : status.code === 'unavailable'
          ? 'text-red-300'
          : 'text-paper/60'
  const showMessage = ['conflict', 'unavailable'].includes(status.code)

  return (
    <div className="mt-1.5 text-xs" aria-live="polite">
      <div className={`font-medium ${color}`}>
        <span aria-hidden="true">
          {status.code === 'active' ? '●' : status.code === 'unavailable' ? '!' : '○'}
        </span>{' '}
        {LABELS[status.code]}
      </div>
      {showMessage && <div className="mt-0.5 text-paper/65">{status.message}</div>}
    </div>
  )
}
