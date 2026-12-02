import React, { useState } from 'react'
import { CheckCircle2, AlertCircle, Eye, EyeOff } from 'lucide-react'

export type DsInputStatus = 'default' | 'success' | 'error'

interface DsInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string
  secondLabel?: string
  helperText?: string
  status?: DsInputStatus
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
  containerClassName?: string
}

export const DsInput: React.FC<DsInputProps> = ({
  label,
  secondLabel,
  helperText,
  status = 'default',
  type = 'text',
  leftIcon,
  rightIcon,
  containerClassName = '',
  className = '',
  ...rest
}) => {
  const [showPassword, setShowPassword] = useState(false)
  const isPassword = type === 'password'
  const effectiveType = isPassword ? (showPassword ? 'text' : 'password') : type

  const borderClasses =
    status === 'success'
      ? 'border-cove-success focus-within:ring-2 focus-within:ring-cove-success/20'
      : status === 'error'
      ? 'border-cove-alert focus-within:ring-2 focus-within:ring-cove-alert/20'
      : 'border-cove-mauve/45 hover:border-cove-mauve focus-within:border-cove-plum focus-within:ring-2 focus-within:ring-cove-plum/15'

  return (
    <div className={`flex flex-col gap-[5px] w-full ${containerClassName}`}>
      {(label || secondLabel) && (
        <div className="flex items-center justify-between px-[4px]">
          {label && (
            <label className="text-[13px] font-medium text-cove-noir tracking-tight">
              {label}
            </label>
          )}
          {secondLabel && (
            <span className="text-[11px] font-normal text-cove-mauve">
              {secondLabel}
            </span>
          )}
        </div>
      )}

      <div
        className={`bg-white border border-solid rounded-[8px] px-[14px] py-[11px] flex items-center gap-2.5 transition-all ${borderClasses} ${
          rest.disabled ? 'bg-cove-ivory/60 opacity-60 cursor-not-allowed' : ''
        }`}
      >
        {leftIcon && <span className="text-cove-mauve shrink-0">{leftIcon}</span>}

        <input
          type={effectiveType}
          className={`w-full bg-transparent text-[14px] text-cove-noir placeholder:text-cove-mauve/60 outline-none ${className}`}
          {...rest}
        />

        {isPassword ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPassword((p) => !p)}
            className="text-cove-mauve hover:text-cove-noir transition-colors shrink-0"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        ) : rightIcon ? (
          <span className="shrink-0">{rightIcon}</span>
        ) : status === 'success' ? (
          <CheckCircle2 className="w-4 h-4 text-cove-success shrink-0" />
        ) : status === 'error' ? (
          <AlertCircle className="w-4 h-4 text-cove-alert shrink-0" />
        ) : null}
      </div>

      {helperText && (
        <p
          className={`px-[4px] text-[11px] leading-snug ${
            status === 'error'
              ? 'text-cove-alert font-medium'
              : status === 'success'
              ? 'text-cove-success'
              : 'text-cove-mauve'
          }`}
        >
          {helperText}
        </p>
      )}
    </div>
  )
}
