import React from 'react'

export type DsButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'sand'
export type DsButtonSize = 'sm' | 'md' | 'lg'
export type DsButtonShape = 'default' | 'rounded' | 'square'

interface DsButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: DsButtonVariant
  size?: DsButtonSize
  shape?: DsButtonShape
  loading?: boolean
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
}

const VARIANT_CLASSES: Record<DsButtonVariant, string> = {
  primary:
    'bg-cove-noir text-cove-ivory hover:bg-cove-plum active:bg-cove-noir-subtle focus-visible:ring-2 focus-visible:ring-cove-plum/50 shadow-sm disabled:opacity-45 disabled:pointer-events-none',
  secondary:
    'bg-cove-plum/10 text-cove-plum hover:bg-cove-plum/20 active:bg-cove-plum/25 focus-visible:ring-2 focus-visible:ring-cove-plum/40 disabled:opacity-45 disabled:pointer-events-none',
  outline:
    'bg-white text-cove-noir border border-cove-mauve/40 hover:border-cove-plum hover:bg-cove-ivory/60 focus-visible:ring-2 focus-visible:ring-cove-plum/30 disabled:opacity-45 disabled:pointer-events-none',
  ghost:
    'bg-transparent text-cove-noir/80 hover:text-cove-noir hover:bg-cove-mauve/15 focus-visible:ring-2 focus-visible:ring-cove-mauve/30 disabled:opacity-45 disabled:pointer-events-none',
  danger:
    'bg-cove-alert text-white hover:bg-red-700 active:bg-red-800 focus-visible:ring-2 focus-visible:ring-cove-alert/40 shadow-sm disabled:opacity-45 disabled:pointer-events-none',
  sand:
    'bg-cove-sand text-cove-noir hover:bg-cove-sand-light active:bg-cove-sand focus-visible:ring-2 focus-visible:ring-cove-sand/60 font-semibold shadow-sm disabled:opacity-45 disabled:pointer-events-none',
}

const SIZE_CLASSES: Record<DsButtonSize, string> = {
  sm: 'h-[30px] px-3 text-xs gap-1.5',
  md: 'h-[40px] px-5 text-[13px] gap-2',
  lg: 'h-[48px] px-6 text-sm gap-2.5',
}

const SHAPE_CLASSES: Record<DsButtonShape, string> = {
  default: 'rounded-[6px]',
  rounded: 'rounded-[40px]',
  square: 'rounded-[4px]',
}

export const DsButton: React.FC<DsButtonProps> = ({
  variant = 'primary',
  size = 'md',
  shape = 'default',
  loading = false,
  leftIcon,
  rightIcon,
  className = '',
  children,
  disabled,
  ...rest
}) => {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium transition-all duration-150 active:scale-[0.98] whitespace-nowrap select-none outline-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${SHAPE_CLASSES[shape]} ${className}`}
      {...rest}
    >
      {loading ? (
        <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
      ) : (
        leftIcon
      )}
      {children}
      {!loading && rightIcon}
    </button>
  )
}
