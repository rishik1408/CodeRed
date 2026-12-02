import React from 'react'

interface DsSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
  size?: 'sm' | 'md'
}

export const DsSwitch: React.FC<DsSwitchProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  size = 'md',
}) => {
  const trackSize = size === 'sm' ? 'w-8 h-[18px]' : 'w-10 h-[22px]'
  const thumbSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'
  const thumbTranslate = size === 'sm' ? 'translate-x-3.5' : 'translate-x-[18px]'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`inline-flex items-center gap-2 select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      <span
        className={`relative inline-flex items-center rounded-full p-0.5 transition-colors duration-200 ${trackSize} ${
          checked ? 'bg-cove-plum' : 'bg-cove-mauve/35'
        }`}
      >
        <span
          className={`inline-block rounded-full bg-white shadow-sm transform transition-transform duration-200 ${thumbSize} ${
            checked ? thumbTranslate : 'translate-x-0'
          }`}
        />
      </span>
      {label && <span className="text-xs font-medium text-cove-noir/85">{label}</span>}
    </button>
  )
}
