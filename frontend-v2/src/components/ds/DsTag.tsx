import React from 'react'

export type DsTagVariant = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'disabled' | 'sand'

interface DsTagProps {
  variant?: DsTagVariant
  border?: boolean
  dot?: boolean
  icon?: React.ReactNode
  className?: string
  children: React.ReactNode
}

const TAG_STYLE: Record<DsTagVariant, { bg: string; text: string; border: string; dot: string }> = {
  primary: {
    bg: 'bg-cove-plum/10',
    text: 'text-cove-plum',
    border: 'border-cove-plum/30',
    dot: 'bg-cove-plum',
  },
  sand: {
    bg: 'bg-cove-sand/40',
    text: 'text-cove-noir',
    border: 'border-cove-sand',
    dot: 'bg-cove-noir',
  },
  success: {
    bg: 'bg-cove-success-bg',
    text: 'text-cove-success',
    border: 'border-cove-success/35',
    dot: 'bg-cove-success',
  },
  warning: {
    bg: 'bg-cove-warning-bg',
    text: 'text-cove-warning',
    border: 'border-cove-warning/35',
    dot: 'bg-cove-warning',
  },
  danger: {
    bg: 'bg-cove-alert-bg',
    text: 'text-cove-alert',
    border: 'border-cove-alert/35',
    dot: 'bg-cove-alert',
  },
  info: {
    bg: 'bg-cove-mauve/15',
    text: 'text-cove-noir/80',
    border: 'border-cove-mauve/30',
    dot: 'bg-cove-mauve',
  },
  disabled: {
    bg: 'bg-gray-100',
    text: 'text-gray-500',
    border: 'border-gray-200',
    dot: 'bg-gray-400',
  },
}

export const DsTag: React.FC<DsTagProps> = ({
  variant = 'primary',
  border = true,
  dot = false,
  icon,
  className = '',
  children,
}) => {
  const s = TAG_STYLE[variant]
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-[24px] px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap ${s.bg} ${s.text} ${
        border ? `border ${s.border}` : ''
      } ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />}
      {icon}
      {children}
    </span>
  )
}
