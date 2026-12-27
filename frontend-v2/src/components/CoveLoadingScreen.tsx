import React from 'react'
import CoveLogo from './CoveLogo'
import Shuffle from './Shuffle'

interface CoveLoadingScreenProps {
  kicker?: string
  title: string
  subtitle?: string
}

export const CoveLoadingScreen: React.FC<CoveLoadingScreenProps> = ({
  kicker = 'Cove Session',
  title,
  subtitle = 'Preparing your workspace…',
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-cove-ivory editorial-grain flex flex-col items-center justify-center p-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="space-y-6 max-w-md w-full flex flex-col items-center">
        <CoveLogo theme="light" size="md" showTagline={false} />

        <div className="space-y-2">
          <p className="font-mono text-[11px] uppercase tracking-wider text-cove-mauve">
            {kicker}
          </p>
          <Shuffle
            text={title}
            tag="h2"
            className="font-display text-2xl sm:text-3xl font-bold text-cove-noir tracking-tight"
            effect="slide"
            shuffleDirection="right"
            duration={0.54}
            animationMode="evenodd"
            shuffleTimes={1}
            stagger={0.034}
            threshold={0}
            rootMargin="0px"
            triggerOnce={true}
            triggerOnHover={false}
            accentColor="#4C324B"
          />
        </div>

        <div className="w-48 h-1 rounded-full bg-cove-mauve/20 overflow-hidden">
          <div className="h-full bg-cove-plum rounded-full animate-pulse w-2/3" />
        </div>

        <p className="font-mono text-[11px] text-cove-mauve">
          {subtitle}
        </p>
      </div>
    </div>
  )
}
