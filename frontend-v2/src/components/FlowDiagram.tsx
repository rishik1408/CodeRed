// Interactive SVG flow diagram matching the visual prep screens
import React from 'react'

export interface FlowNode {
  id: string
  label: string
  sublabel?: string
  type: 'standard' | 'decision' | 'escalation'
  active?: boolean
  muted?: boolean
}

export interface FlowEdge {
  from: string
  to: string
  dashed?: boolean
  dir?: 'fwd' | 'back'
}

interface Props {
  nodes: FlowNode[]
  edges: FlowEdge[]
  layout: { id: string; x: number; y: number }[]
}

const W = 160, H = 70, DW = 90, DH = 70   // node & diamond sizes

function nodeColor(n: FlowNode) {
  if (n.active && n.type === 'escalation') return { fill: '#7a1210', stroke: '#E8422C', sw: 2.5 }
  if (n.active) return { fill: '#1e2a5e', stroke: '#4A90E2', sw: 2 }
  if (n.type === 'escalation') return { fill: '#3a1010', stroke: '#7a2020', sw: 1.5 }
  if (n.muted) return { fill: '#1a1a1a', stroke: '#333', sw: 1 }
  return { fill: '#1e1e1e', stroke: '#3a3a3a', sw: 1 }
}

function DiamondShape({ cx, cy, w, h, fill, stroke, sw }: { cx: number; cy: number; w: number; h: number; fill: string; stroke: string; sw: number }) {
  const pts = `${cx},${cy - h / 2} ${cx + w / 2},${cy} ${cx},${cy + h / 2} ${cx - w / 2},${cy}`
  return <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={sw} />
}

export default function FlowDiagram({ nodes, edges, layout }: Props) {
  const pos = Object.fromEntries(layout.map(l => [l.id, { x: l.x, y: l.y }]))
  const viewW = Math.max(...layout.map(l => l.x)) + W + 60
  const viewH = Math.max(...layout.map(l => l.y)) + H + 60

  return (
    <svg viewBox={`0 0 ${viewW} ${viewH}`} className="w-full h-auto" style={{ maxHeight: 320 }}>
      {/* Edges */}
      {edges.map((e, i) => {
        const a = pos[e.from], b = pos[e.to]
        if (!a || !b) return null
        const x1 = a.x + W / 2, y1 = a.y + H / 2
        const x2 = b.x + W / 2, y2 = b.y + H / 2
        return (
          <g key={i}>
            <line
              x1={x1} y1={y1} x2={x2} y2={y2}
              stroke="rgba(255,255,255,0.18)"
              strokeWidth={1.5}
              strokeDasharray={e.dashed ? '5 4' : undefined}
              markerEnd={e.dir !== 'back' ? 'url(#arrow)' : undefined}
              markerStart={e.dir === 'back' ? 'url(#arrow-rev)' : undefined}
            />
          </g>
        )
      })}

      {/* Arrow markers */}
      <defs>
        <marker id="arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
          <path d="M0,0 L0,6 L8,3 Z" fill="rgba(255,255,255,0.3)" />
        </marker>
        <marker id="arrow-rev" markerWidth="8" markerHeight="8" refX="2" refY="3" orient="auto-start-reverse">
          <path d="M8,0 L8,6 L0,3 Z" fill="rgba(255,255,255,0.3)" />
        </marker>
      </defs>

      {/* Nodes */}
      {nodes.map(n => {
        const p = pos[n.id]; if (!p) return null
        const { fill, stroke, sw } = nodeColor(n)
        const cx = p.x + W / 2, cy = p.y + H / 2
        const textOpacity = n.muted ? 0.4 : 1

        if (n.type === 'decision') {
          return (
            <g key={n.id} className={n.active ? 'flow-node-active' : ''}>
              <DiamondShape cx={cx} cy={cy} w={DW * 1.4} h={DH} fill={fill} stroke={stroke} sw={sw} />
              <text x={cx} y={cy - 8} textAnchor="middle" fill={`rgba(255,255,255,${textOpacity})`} fontSize={12} fontFamily="Bricolage Grotesque" fontWeight="600">{n.label}</text>
              {n.sublabel && <text x={cx} y={cy + 10} textAnchor="middle" fill={`rgba(255,255,255,${textOpacity * 0.55})`} fontSize={9} fontFamily="Bricolage Grotesque" fontWeight="500">{n.sublabel}</text>}
            </g>
          )
        }

        const isEsc = n.type === 'escalation'
        return (
          <g key={n.id} className={n.active ? 'flow-node-active' : ''}>
            <rect x={p.x} y={p.y} width={W} height={H} rx={isEsc ? H / 2 : 10} fill={fill} stroke={stroke} strokeWidth={sw} />
            <text x={cx} y={cy - 6} textAnchor="middle" fill={`rgba(255,255,255,${textOpacity})`} fontSize={12} fontFamily="Bricolage Grotesque" fontWeight="600">{n.label}</text>
            {n.sublabel && <text x={cx} y={cy + 10} textAnchor="middle" fill={`rgba(255,255,255,${textOpacity * 0.55})`} fontSize={9} fontFamily="Bricolage Grotesque" fontWeight="500">{n.sublabel}</text>}
          </g>
        )
      })}
    </svg>
  )
}
