import React, { useId } from 'react'

interface CoveLogoProps {
  theme?: 'dark' | 'light'
  size?: 'sm' | 'md' | 'lg'
  showTagline?: boolean
  showEthos?: boolean
}

export default function CoveLogo({
  theme = 'dark',
  size = 'md',
  showTagline = true,
  showEthos = false,
}: CoveLogoProps) {
  const uid = useId().replace(/:/g, '')

  // Dimensions
  const iconSizes = {
    sm: { w: 34, h: 27 },
    md: { w: 46, h: 37 },
    lg: { w: 64, h: 51 },
  }

  const { w, h } = iconSizes[size]

  // Color schemes
  const isDark = theme === 'dark'
  const textColor = isDark ? 'text-cove-ivory' : 'text-cove-noir'
  const taglineColor = isDark ? 'text-cove-sand' : 'text-cove-plum'
  const starColor = isDark ? '#FAF4EC' : '#3A223B'

  return (
    <div className="flex items-center gap-3 select-none">
      {/* Cove Vector Brand Mark (Shelter Arc + Wave + 4-Point Star) */}
      <svg
        width={w}
        height={h}
        viewBox="0 0 120 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="flex-shrink-0"
      >
        <defs>
          <linearGradient id={`coveArc-${uid}`} x1="12" y1="78" x2="105" y2="18" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isDark ? '#FAF4EC' : '#1B0B1E'} />
            <stop offset="58%" stopColor={isDark ? '#E6C8B2' : '#4C324B'} />
            <stop offset="100%" stopColor={isDark ? '#FAF4EC' : '#8A6C86'} />
          </linearGradient>
          <linearGradient id={`coveWave-${uid}`} x1="14" y1="78" x2="112" y2="70" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isDark ? '#E6C8B2' : '#1B0B1E'} />
            <stop offset="55%" stopColor={isDark ? '#FAF4EC' : '#4C324B'} />
            <stop offset="100%" stopColor={isDark ? '#E6C8B2' : '#8A6C86'} />
          </linearGradient>
        </defs>
        {/* Upper Shelter Arc Crest */}
        <path
          d="M12 78C10 42 36 14 68 14C92 14 108 30 112 52C102 36 88 28 70 28C44 28 24 46 18 72L12 78Z"
          fill={`url(#coveArc-${uid})`}
        />
        {/* Lower Gentle Wave / Petal */}
        <path
          d="M12 78C26 56 44 48 64 56C82 64 96 72 114 66C106 82 88 86 70 80C50 74 34 62 14 78H12Z"
          fill={`url(#coveWave-${uid})`}
        />
        {/* Four-Point Sparkle / Guidance Star */}
        <path
          d="M90 36L93 45L102 48L93 51L90 60L87 51L78 48L87 45L90 36Z"
          fill={starColor}
        />
      </svg>

      {/* Typography */}
      <div className="flex flex-col justify-center">
        <div className="flex items-baseline gap-2">
          <span
            className={`font-sans font-bold tracking-tight leading-none ${textColor} ${
              size === 'sm' ? 'text-xl' : size === 'md' ? 'text-2xl' : 'text-3xl'
            }`}
          >
            Cove
          </span>
        </div>

        {showTagline && (
          <span
            className={`font-sans tracking-tagline font-medium uppercase mt-1 leading-none ${taglineColor} ${
              size === 'sm' ? 'text-[8px]' : 'text-[9.5px]'
            }`}
          >
            Care That Feels Closer.
          </span>
        )}

        {showEthos && (
          <span className="text-[8px] font-sans font-semibold tracking-ethos text-cove-mauve mt-1 uppercase">
            Trust &bull; Care &bull; Guidance &bull; Together
          </span>
        )}
      </div>
    </div>
  )
}
