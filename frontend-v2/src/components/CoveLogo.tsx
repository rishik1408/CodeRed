import React from 'react'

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
  // Dimensions
  const iconSizes = {
    sm: { w: 32, h: 26 },
    md: { w: 46, h: 38 },
    lg: { w: 64, h: 52 },
  }

  const { w, h } = iconSizes[size]

  // Color schemes
  const isDark = theme === 'dark'
  const textColor = isDark ? 'text-cove-ivory' : 'text-cove-noir'
  const taglineColor = isDark ? 'text-cove-sand' : 'text-cove-plum'
  const crestColor = isDark ? '#FAF4EC' : '#1B0B1E'
  const waveColor = isDark ? '#E6C8B2' : '#4C324B'
  const starColor = isDark ? '#FAF4EC' : '#1B0B1E'

  return (
    <div className="flex items-center gap-3 select-none">
      {/* Cove Vector Brand Mark (Shelter Arc + Wave + 4-Point Star) */}
      <svg
        width={w}
        height={h}
        viewBox="0 0 100 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="flex-shrink-0"
      >
        {/* Upper Shelter Arc Crest */}
        <path
          d="M 12 68 C 10 32 36 8 82 18 C 66 18 36 28 26 62 Z"
          fill={crestColor}
        />
        {/* Lower Gentle Wave / Petal */}
        <path
          d="M 16 70 C 38 46 64 62 88 64 C 74 74 46 76 16 70 Z"
          fill={waveColor}
          opacity={isDark ? 0.95 : 0.85}
        />
        {/* Four-Point Sparkle / Guidance Star */}
        <path
          d="M 72 26 Q 72 35 63 35 Q 72 35 72 44 Q 72 35 81 35 Q 72 35 72 26 Z"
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
