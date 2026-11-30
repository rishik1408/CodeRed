// Ambient animated dots – Synthesis-inspired background decoration
import React, { useMemo } from 'react'

interface Dot { x: number; y: number; r: number; color: string; delay: number; dur: number }

const COLORS = ['#E8422C', '#4A90E2', '#5DBF8F', '#F5A623', '#E84F9B', '#8B5CF6']

export default function AmbientDots({ count = 14, className = '' }: { count?: number; className?: string }) {
  const dots = useMemo<Dot[]>(() => Array.from({ length: count }, (_, i) => ({
    x:     10 + Math.random() * 80,
    y:     5  + Math.random() * 90,
    r:     4  + Math.random() * 18,
    color: COLORS[i % COLORS.length],
    delay: Math.random() * 4,
    dur:   5  + Math.random() * 5,
  })), [count])

  return (
    <div className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`} aria-hidden>
      {dots.map((d, i) => (
        <div
          key={i}
          className="absolute rounded-full"
          style={{
            left:  `${d.x}%`,
            top:   `${d.y}%`,
            width:  d.r * 2,
            height: d.r * 2,
            background: d.color,
            opacity: 0.07 + Math.random() * 0.08,
            animation: `dotDrift ${d.dur}s ${d.delay}s ease-in-out infinite`,
          }}
        />
      ))}
    </div>
  )
}
