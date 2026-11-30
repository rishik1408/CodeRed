import React from 'react'

interface DsCardProps {
  variant?: 'default' | 'dark' | 'subtle'
  padding?: 'none' | 'sm' | 'md' | 'lg'
  className?: string
  children: React.ReactNode
}

const VARIANT = {
  default: 'bg-white border border-cove-mauve/20 shadow-[0px_4px_18px_-2px_rgba(27,11,30,0.07)]',
  dark: 'bg-cove-noir text-cove-ivory border border-cove-plum/50 shadow-[0px_12px_32px_-4px_rgba(27,11,30,0.22)]',
  subtle: 'bg-cove-ivory/70 border border-cove-mauve/25',
}

const PAD = {
  none: '',
  sm: 'p-3.5',
  md: 'p-5',
  lg: 'p-7',
}

export const DsCard: React.FC<DsCardProps> = ({
  variant = 'default',
  padding = 'md',
  className = '',
  children,
}) => {
  return (
    <div className={`rounded-[10px] transition-all ${VARIANT[variant]} ${PAD[padding]} ${className}`}>
      {children}
    </div>
  )
}
