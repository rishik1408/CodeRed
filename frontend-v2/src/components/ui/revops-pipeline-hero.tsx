"use client";

import * as React from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { motion, MotionConfig } from "framer-motion";
import {
  ChevronDown,
  Database,
  Menu,
  Plug,
  RefreshCw,
  X,
} from "lucide-react";

export const TWENTY_FIRST_REFERRAL_URL = "#";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface NavLinkItem {
  label: string;
  href: string;
  hasSparkle?: boolean;
}

export interface PipelineNode {
  id: string;
  name: string;
  role: "source" | "destination";
  status: string;
  category: string;
  icon: React.ReactNode;
}

export interface QueryContact {
  id: string;
  name: string;
  company: string;
  lastSeen: string;
  avatar: React.ReactNode;
  dimmed?: boolean;
}

export interface QuerySegment {
  text: string;
  bold?: boolean;
}

export interface QueryPreset {
  id: string;
  label: string;
  segments: QuerySegment[];
  contacts: QueryContact[];
  activeSourceIds: string[];
  activeDestinationIds: string[];
}

export interface PartnerLogo {
  id: string;
  name: string;
  logo: React.ReactNode;
}

export interface RevopsPipelineHeroProps {
  brandName?: string;
  navLinks?: NavLinkItem[];
  signInLabel?: string;
  signInHref?: string;
  bookDemoLabel?: string;
  bookDemoHref?: string;
  headline?: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaHref?: string;
  connectLabel?: string;
  syncLabel?: string;
  presets?: QueryPreset[];
  defaultPresetId?: string;
  sources?: PipelineNode[];
  destinations?: PipelineNode[];
  backedByLabel?: string;
  partners?: PartnerLogo[];
  showNavbar?: boolean;
  showPartnerStrip?: boolean;
  showHeaderCopy?: boolean;
  showCenterCard?: boolean;
  syncEntrance?: boolean;
  pipelineHeightClass?: string;
  animatePulses?: boolean;
  onBookDemo?: () => void;
  onSignIn?: () => void;
  onPresetChange?: (preset: QueryPreset) => void;
  onNodeSelect?: (node: PipelineNode | null) => void;
  className?: string;
}

function SignalLogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      className={cn("h-6 w-6 shrink-0", className)}
      aria-hidden="true"
    >
      <path d="M12.5 3.5L21.5 12.5L18.5 15.5L9.5 6.5L12.5 3.5Z" className="fill-cove-plum" />
      <path d="M8 8L17 17L14 20L5 11L8 8Z" className="fill-cove-mauve" />
      <path d="M15.5 11.5L23.5 19.5L20.5 22.5L12.5 14.5L15.5 11.5Z" className="fill-cove-sand" />
      <path d="M11 16L17 22L14 25L8 19L11 16Z" className="fill-cove-noir" />
    </svg>
  );
}

function SparkleGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className={cn("h-4 w-4 shrink-0", className)}
      aria-hidden="true"
    >
      <path
        d="M8.5 2.5L9.9 6.6L14 8L9.9 9.4L8.5 13.5L7.1 9.4L3 8L7.1 6.6L8.5 2.5Z"
        className="fill-cove-plum"
      />
      <path
        d="M15 11.5L15.8 13.7L18 14.5L15.8 15.3L15 17.5L14.2 15.3L12 14.5L14.2 13.7L15 11.5Z"
        className="fill-cove-mauve"
      />
    </svg>
  );
}

interface PathSpec {
  id: string;
  d: string;
  slotIndices: number[];
  side: "left" | "right";
}

const LEFT_PATH_SPECS: PathSpec[] = [
  {
    id: "left-0",
    d: "M 114 41.6 L 205 41.6 Q 225 41.6 240 60 L 298 142 Q 308 160 315 160",
    slotIndices: [0],
    side: "left",
  },
  {
    id: "left-1",
    d: "M 168 99.2 L 224 99.2 Q 240 99.2 254 114 L 296 148 Q 306 160 315 160",
    slotIndices: [1],
    side: "left",
  },
  {
    id: "left-2",
    d: "M 114 160 L 315 160",
    slotIndices: [2],
    side: "left",
  },
  {
    id: "left-3",
    d: "M 168 220.8 L 224 220.8 Q 240 220.8 254 206 L 296 172 Q 306 160 315 160",
    slotIndices: [3],
    side: "left",
  },
  {
    id: "left-4",
    d: "M 114 278.4 L 205 278.4 Q 225 278.4 240 260 L 298 178 Q 308 160 315 160",
    slotIndices: [4],
    side: "left",
  },
];

const CENTER_BRIDGE_LEFT = "M 315 160 L 408 160";
const CENTER_BRIDGE_RIGHT = "M 792 160 L 885 160";

const RIGHT_PATH_SPECS: PathSpec[] = [
  {
    id: "right-1",
    d: "M 885 160 L 936 160 Q 956 160 956 140 L 956 61.6 Q 956 41.6 976 41.6 L 1068 41.6",
    slotIndices: [0],
    side: "right",
  },
  {
    id: "right-2",
    d: "M 885 160 L 936 160 Q 956 160 956 140 L 956 136 Q 956 120 972 120 L 1068 120",
    slotIndices: [1],
    side: "right",
  },
  {
    id: "right-3",
    d: "M 885 160 L 936 160 Q 956 160 956 180 L 956 184 Q 956 200 972 200 L 1068 200",
    slotIndices: [2],
    side: "right",
  },
  {
    id: "right-4",
    d: "M 885 160 L 936 160 Q 956 160 956 180 L 956 258.4 Q 956 278.4 976 278.4 L 1068 278.4",
    slotIndices: [3],
    side: "right",
  },
];

const LEFT_COORDS: Array<{ left: string; top: string }> = [
  { left: "9.5%", top: "13%" },
  { left: "14%", top: "31%" },
  { left: "9.5%", top: "50%" },
  { left: "14%", top: "69%" },
  { left: "9.5%", top: "87%" },
];

const RIGHT_COORDS: Array<{ left: string; top: string }> = [
  { left: "89%", top: "13%" },
  { left: "89%", top: "37.5%" },
  { left: "89%", top: "62.5%" },
  { left: "89%", top: "87%" },
];

function PipelineTrack({
  d,
  highlighted,
  animatePulses,
  duration = 2.4,
}: {
  d: string;
  highlighted: boolean;
  animatePulses: boolean;
  dashArray?: string;
  dashSpan?: number;
  duration?: number;
}) {
  return (
    <g>
      <path
        d={d}
        fill="none"
        vectorEffect="non-scaling-stroke"
        strokeDasharray="6 6"
        strokeWidth={highlighted ? "2" : "1.25"}
        style={
          highlighted
            ? { filter: "drop-shadow(0 0 6px rgba(76, 50, 75, 0.55))" }
            : undefined
        }
        className={cn(
          "transition-all duration-300",
          highlighted ? "stroke-cove-plum" : "stroke-cove-mauve/40"
        )}
      />
      {animatePulses && highlighted && (
        <motion.path
          d={d}
          fill="none"
          vectorEffect="non-scaling-stroke"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeDasharray="10 14"
          initial={{ strokeDashoffset: 48 }}
          animate={{ strokeDashoffset: 0 }}
          transition={{
            duration,
            repeat: Infinity,
            ease: "linear",
          }}
          style={{ filter: "drop-shadow(0 0 8px rgba(76, 50, 75, 0.75))" }}
          className="stroke-cove-plum"
        />
      )}
    </g>
  );
}

export function RevopsPipelineHero({
  brandName = "Cove",
  navLinks = [],
  signInLabel = "Sign in",
  signInHref = TWENTY_FIRST_REFERRAL_URL,
  bookDemoLabel = "Patient portal",
  bookDemoHref = TWENTY_FIRST_REFERRAL_URL,
  headline = "Hospital data pipelines built for live care",
  subtitle = "Connect hospital systems, query patient context, and sync updates across every care desk.",
  ctaLabel = "Sign in",
  ctaHref = TWENTY_FIRST_REFERRAL_URL,
  connectLabel = "Connect",
  syncLabel = "Sync",
  presets = [],
  defaultPresetId,
  sources = [],
  destinations = [],
  backedByLabel = "",
  partners = [],
  showNavbar = false,
  showPartnerStrip = false,
  showHeaderCopy = true,
  showCenterCard = true,
  syncEntrance = false,
  pipelineHeightClass = "h-[320px]",
  animatePulses = true,
  onBookDemo,
  onSignIn,
  onPresetChange,
  onNodeSelect,
  className,
}: RevopsPipelineHeroProps) {
  const safePresets = presets;
  const [activePresetId, setActivePresetId] = React.useState<string>(
    defaultPresetId || safePresets[0]?.id || ""
  );
  const [presetMenuOpen, setPresetMenuOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [hoveredNodeId, setHoveredNodeId] = React.useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null);
  const [hoveredStage, setHoveredStage] = React.useState<"connect" | "sync" | null>(null);
  const [pulseIndex, setPulseIndex] = React.useState(0);

  React.useEffect(() => {
    const total = sources.length + destinations.length;
    if (!animatePulses || total === 0) return;
    const timer = window.setInterval(() => {
      setPulseIndex((i) => (i + 1) % total);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [animatePulses, sources.length, destinations.length]);

  React.useEffect(() => {
    if (defaultPresetId && safePresets.some((p) => p.id === defaultPresetId)) {
      setActivePresetId(defaultPresetId);
    }
  }, [defaultPresetId, safePresets]);

  const activePreset =
    safePresets.find((preset) => preset.id === activePresetId) ?? safePresets[0];

  const allNodes = React.useMemo(
    () => [...sources, ...destinations],
    [sources, destinations]
  );

  const focusedNodeId = hoveredNodeId ?? selectedNodeId;
  const focusedNode = React.useMemo(
    () => allNodes.find((node) => node.id === focusedNodeId) ?? null,
    [allNodes, focusedNodeId]
  );

  if (!activePreset) return null;

  const handleSelectPreset = (preset: QueryPreset) => {
    setActivePresetId(preset.id);
    setPresetMenuOpen(false);
    onPresetChange?.(preset);
  };

  const handleCyclePreset = () => {
    const idx = safePresets.findIndex((p) => p.id === activePreset.id);
    const next = safePresets[(idx + 1) % safePresets.length];
    handleSelectPreset(next);
  };

  const handleNodeClick = (node: PipelineNode) => {
    const nextId = selectedNodeId === node.id ? null : node.id;
    setSelectedNodeId(nextId);
    onNodeSelect?.(nextId ? node : null);
  };

  const activeAutoId = allNodes[pulseIndex % Math.max(1, allNodes.length)]?.id ?? null;

  const isPathHighlighted = (spec: PathSpec): boolean => {
    if (hoveredStage === "connect") return spec.side === "left";
    if (hoveredStage === "sync") return spec.side === "right";
    const list = spec.side === "left" ? sources : destinations;
    const mappedIds = spec.slotIndices
      .map((idx) => list[idx]?.id)
      .filter((id): id is string => Boolean(id));
    if (focusedNodeId) return mappedIds.includes(focusedNodeId);
    if (animatePulses) {
      return Boolean(activeAutoId && mappedIds.includes(activeAutoId));
    }
    if (spec.side === "left") {
      return mappedIds.some((id) => activePreset.activeSourceIds.includes(id));
    }
    return mappedIds.some((id) => activePreset.activeDestinationIds.includes(id));
  };

  const isNodeActive = (node: PipelineNode): boolean => {
    if (hoveredStage === "connect" && node.role === "source") return true;
    if (hoveredStage === "sync" && node.role === "destination") return true;
    if (focusedNodeId === node.id) return true;
    if (animatePulses && !focusedNodeId) {
      return node.id === activeAutoId;
    }
    if (node.role === "source") return activePreset.activeSourceIds.includes(node.id);
    return activePreset.activeDestinationIds.includes(node.id);
  };

  const isExternalHref = (href: string) => href.startsWith("http");

  const handleDemoAction = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onBookDemo) {
      e.preventDefault();
      onBookDemo();
    }
  };

  const handleSignInAction = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onSignIn) {
      e.preventDefault();
      onSignIn();
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-label="Hospital data pipeline"
        className={cn(
          "relative w-full overflow-x-clip text-cove-noir",
          className
        )}
      >
        {showNavbar && (
          <header className="relative z-30 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
            <a
              href={ctaHref}
              onClick={handleDemoAction}
              className="inline-flex items-center gap-2 rounded-md text-cove-noir"
            >
              <SignalLogoMark />
              <span className="text-[15px] font-bold tracking-tight">{brandName}</span>
            </a>

            <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
              {navLinks.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-xs font-medium text-cove-mauve transition-colors hover:text-cove-noir"
                >
                  {item.hasSparkle && <SparkleGlyph className="h-3.5 w-3.5" />}
                  <span>{item.label}</span>
                </a>
              ))}
            </nav>

            <div className="hidden items-center gap-4 md:flex">
              <a
                href={signInHref}
                onClick={handleSignInAction}
                className="rounded-md px-2 py-1 text-xs font-medium text-cove-mauve transition-colors hover:text-cove-noir"
              >
                {signInLabel}
              </a>
              <a
                href={bookDemoHref}
                onClick={handleDemoAction}
                className="inline-flex items-center justify-center rounded-lg bg-cove-plum px-3.5 py-2 text-xs font-medium text-cove-ivory shadow-sm transition-colors hover:bg-cove-plum-light"
              >
                {bookDemoLabel}
              </a>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-cove-mauve/25 bg-white text-cove-noir md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </header>
        )}

        {showNavbar && mobileMenuOpen && (
          <div className="relative z-30 mx-4 mb-4 rounded-xl border border-cove-mauve/25 bg-white p-4 shadow-md md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-2">
              {navLinks.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-cove-mauve hover:bg-cove-ivory hover:text-cove-noir"
                >
                  {item.hasSparkle && <SparkleGlyph className="h-3.5 w-3.5" />}
                  <span>{item.label}</span>
                </a>
              ))}
              <div className="mt-2 flex items-center gap-2 border-t border-cove-mauve/20 pt-3">
                <a
                  href={signInHref}
                  onClick={handleSignInAction}
                  className="flex-1 rounded-lg border border-cove-mauve/25 px-3 py-2 text-center text-xs font-medium text-cove-noir"
                >
                  {signInLabel}
                </a>
                <a
                  href={bookDemoHref}
                  onClick={handleDemoAction}
                  className="flex-1 rounded-lg bg-cove-plum px-3 py-2 text-center text-xs font-medium text-cove-ivory"
                >
                  {bookDemoLabel}
                </a>
              </div>
            </nav>
          </div>
        )}

        {showHeaderCopy && (
          <div className="relative z-10 mx-auto max-w-4xl px-4 text-center sm:px-6">
            <p className="font-mono text-[11px] text-cove-mauve">Live care pipeline</p>
            <h2 className="mx-auto mt-3 max-w-2xl font-display text-3xl font-bold tracking-[-0.025em] text-cove-noir sm:text-[40px] sm:leading-[1.1]">
              {headline}
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-sm font-light leading-relaxed text-cove-noir/75 sm:text-[16px]">
              {subtitle}
            </p>
            {ctaLabel && (
              <div className="mt-6 flex items-center justify-center">
                <a
                  href={ctaHref}
                  target={isExternalHref(ctaHref) ? "_blank" : undefined}
                  rel={isExternalHref(ctaHref) ? "noopener noreferrer" : undefined}
                  onClick={handleDemoAction}
                  className="inline-flex items-center justify-center rounded-[6px] bg-cove-plum px-5 py-2.5 text-xs font-medium text-cove-ivory shadow-sm transition-colors hover:bg-cove-plum-light sm:text-sm"
                >
                  {ctaLabel}
                </a>
              </div>
            )}
          </div>
        )}

        {/* Desktop Interactive SVG Pipeline Diagram */}
        <motion.div
          initial={syncEntrance ? { opacity: 0, scale: 0.985 } : false}
          animate={syncEntrance ? { opacity: 1, scale: 1 } : undefined}
          transition={syncEntrance ? { duration: 1.75, ease: [0.22, 1, 0.36, 1] } : undefined}
          className={cn(
            "relative mx-auto hidden w-full max-w-screen-2xl lg:block",
            showCenterCard ? "mt-10" : "mt-0",
            pipelineHeightClass
          )}
          aria-label="Interactive hospital data pipeline diagram"
        >
          <svg
            viewBox="0 0 1200 320"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full [mask-image:linear-gradient(to_right,transparent,black_4%,black_96%,transparent)]"
            aria-hidden="true"
          >
            {LEFT_PATH_SPECS.map((spec) => (
              <PipelineTrack
                key={spec.id}
                d={spec.d}
                highlighted={isPathHighlighted(spec)}
                animatePulses={animatePulses}
              />
            ))}

            {showCenterCard ? (
              <>
                <PipelineTrack
                  d={CENTER_BRIDGE_LEFT}
                  highlighted={true}
                  animatePulses={animatePulses}
                  dashArray="20 96"
                  dashSpan={116}
                  duration={1.6}
                />

                <PipelineTrack
                  d={CENTER_BRIDGE_RIGHT}
                  highlighted={true}
                  animatePulses={animatePulses}
                  dashArray="20 96"
                  dashSpan={116}
                  duration={1.6}
                />
              </>
            ) : (
              <PipelineTrack
                d="M 315 160 L 885 160"
                highlighted={true}
                animatePulses={animatePulses}
                dashArray="52 380"
                dashSpan={432}
                duration={2.1}
              />
            )}

            {RIGHT_PATH_SPECS.map((spec) => (
              <PipelineTrack
                key={spec.id}
                d={spec.d}
                highlighted={isPathHighlighted(spec)}
                animatePulses={animatePulses}
                duration={2.9}
              />
            ))}
          </svg>

          {/* Left 5 Rectangular Icon + Text Source Cards */}
          {sources.slice(0, 5).map((node, index) => {
            const coord = LEFT_COORDS[index] ?? { left: "10%", top: "50%" };
            const active = isNodeActive(node);
            const selected = selectedNodeId === node.id;
            const glowing = active || selected;
            return (
              <button
                key={node.id}
                type="button"
                aria-pressed={selected}
                aria-label={`${node.name} source, ${node.status}`}
                onClick={() => handleNodeClick(node)}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                style={{ left: coord.left, top: coord.top }}
                className={cn(
                  "group absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2.5 rounded-[3px] border bg-cove-ivory/95 px-2.5 py-1.5 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cove-plum",
                  glowing
                    ? "border-cove-plum shadow-[4px_4px_0_#1B0B1E,0_0_20px_rgba(76,50,75,0.3)] scale-[1.03]"
                    : "border-cove-noir/25 opacity-85 hover:opacity-100 hover:border-cove-plum/60"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] transition-colors duration-300",
                    glowing
                      ? "bg-cove-plum text-cove-ivory [&>svg]:!text-cove-ivory"
                      : "bg-cove-ivory-dark text-cove-plum"
                  )}
                >
                  {node.icon}
                </span>
                <span
                  className={cn(
                    "whitespace-nowrap font-mono text-[10px] font-medium uppercase tracking-[0.08em] transition-colors duration-300",
                    glowing ? "text-cove-plum" : "text-cove-noir"
                  )}
                >
                  {node.name}
                </span>
              </button>
            );
          })}

          {/* Connect Pill Node */}
          <button
            type="button"
            onMouseEnter={() => setHoveredStage("connect")}
            onMouseLeave={() => setHoveredStage(null)}
            onClick={() =>
              setHoveredStage((prev) => (prev === "connect" ? null : "connect"))
            }
            aria-label={`${connectLabel} pipeline stage`}
            style={{ left: "26.25%", top: "50%" }}
            className="absolute z-20 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full bg-cove-noir px-3 py-1.5 text-xs font-medium text-cove-ivory shadow-sm transition-all duration-150 hover:bg-cove-plum active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cove-plum"
          >
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cove-ivory/15">
              <Plug className="h-2.5 w-2.5" aria-hidden="true" />
            </span>
            <span>{connectLabel}</span>
          </button>

          {/* Center Query & Results Preview Card */}
          {showCenterCard && (
          <div
            style={{ left: "34%", width: "32%", top: "44px", height: "220px" }}
            className="absolute z-10 rounded-2xl border border-cove-mauve/25 bg-white shadow-[0_12px_36px_-18px_rgba(27,11,30,0.16)]"
          >
            <div className="flex h-full flex-col justify-between overflow-hidden rounded-2xl px-4 pb-5 pt-3.5">
              <div className="mx-auto h-1.5 w-14 rounded-full bg-cove-mauve/25" aria-hidden="true" />

              {/* Contact Result Pills */}
              <div
                aria-live="polite"
                className="relative z-10 mt-12 flex flex-col items-center gap-2.5"
              >
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {activePreset.contacts.slice(0, 3).map((contact) => (
                    <div
                      key={contact.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-cove-mauve/25 bg-cove-ivory/80 px-2.5 py-1.5 text-xs font-medium text-cove-noir shadow-xs"
                    >
                      {contact.avatar}
                      <span className="whitespace-nowrap">{contact.name}</span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 opacity-65">
                  {activePreset.contacts.slice(3, 5).map((contact) => (
                    <div
                      key={contact.id}
                      className="inline-flex items-center gap-2 rounded-lg border border-cove-mauve/20 bg-cove-ivory/60 px-2.5 py-1.5 text-xs font-medium text-cove-plum shadow-xs"
                    >
                      {contact.avatar}
                      <span className="whitespace-nowrap">{contact.name}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="h-2" aria-hidden="true" />
            </div>

            {/* Concentric Sonar Ripples */}
            <div
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
              aria-hidden="true"
            >
              <div className="absolute bottom-0 left-1/2 h-16 w-16 -translate-x-1/2 translate-y-1/2 rounded-full border border-cove-mauve/25 bg-cove-ivory/50" />
              <div className="absolute bottom-0 left-1/2 h-28 w-28 -translate-x-1/2 translate-y-1/2 rounded-full border border-cove-mauve/20" />
              <div className="absolute bottom-0 left-1/2 h-40 w-40 -translate-x-1/2 translate-y-1/2 rounded-full border border-cove-mauve/15" />
              <div className="absolute bottom-0 left-1/2 h-52 w-52 -translate-x-1/2 translate-y-1/2 rounded-full border border-cove-mauve/10" />
            </div>

            {/* Floating Prompt Bar + Preset Query Switcher */}
            <div className="absolute left-1/2 top-[28px] z-30 w-[116%] max-w-xl -translate-x-1/2">
              <div className="relative flex items-center justify-between gap-2 rounded-xl border border-cove-mauve/30 bg-white px-3.5 py-2.5 shadow-[0_10px_28px_-10px_rgba(27,11,30,0.16)]">
                <button
                  type="button"
                  onClick={handleCyclePreset}
                  title="Switch sample query"
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left text-[12px] leading-snug text-cove-mauve transition-colors hover:text-cove-noir focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cove-plum xl:text-[12.5px]"
                >
                  <SparkleGlyph />
                  <span className="truncate">
                    {activePreset.segments.map((segment, index) => (
                      <span
                        key={index}
                        className={
                          segment.bold
                            ? "font-semibold text-cove-noir"
                            : "font-normal text-cove-plum/80"
                        }
                      >
                        {segment.text}
                      </span>
                    ))}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPresetMenuOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={presetMenuOpen}
                  aria-label="Choose query preset"
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-cove-mauve/30 bg-cove-ivory px-1.5 text-[10px] font-medium text-cove-plum tabular-nums transition-colors hover:bg-cove-sand/40 hover:text-cove-noir"
                >
                  <span>
                    {safePresets.findIndex((p) => p.id === activePreset.id) + 1}/{safePresets.length}
                  </span>
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                </button>

                {presetMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Pipeline query presets"
                    className="absolute right-0 top-full z-40 mt-2 w-72 rounded-xl border border-cove-mauve/25 bg-white p-1.5 text-cove-noir shadow-lg"
                  >
                    {safePresets.map((preset) => {
                      const isCurrent = preset.id === activePreset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          onClick={() => handleSelectPreset(preset)}
                          className={cn(
                            "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors",
                            isCurrent
                              ? "bg-cove-ivory font-medium text-cove-noir"
                              : "text-cove-plum/80 hover:bg-cove-ivory/60 hover:text-cove-noir"
                          )}
                        >
                          <span>{preset.label}</span>
                          <span className="text-[11px] text-cove-mauve tabular-nums">
                            {preset.contacts.length} hits
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Central Bottom Database Badge */}
            <div className="absolute bottom-0 left-1/2 z-20 flex h-11 w-11 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border border-cove-mauve/25 bg-white shadow-md">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-cove-noir text-cove-ivory">
                <Database className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>

            {/* Active Node Inspection Pill */}
            {focusedNode && (
              <div
                aria-live="polite"
                className="absolute -bottom-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-cove-mauve/25 bg-white px-3 py-1 text-[11px] font-medium text-cove-noir shadow-sm"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-cove-success" aria-hidden="true" />
                <span>{focusedNode.name}</span>
                <span className="text-cove-mauve">{focusedNode.category}</span>
                <span className="text-cove-plum tabular-nums">{focusedNode.status}</span>
              </div>
            )}
          </div>
          )}

          {/* Sync Pill Node */}
          <button
            type="button"
            onMouseEnter={() => setHoveredStage("sync")}
            onMouseLeave={() => setHoveredStage(null)}
            onClick={() => setHoveredStage((prev) => (prev === "sync" ? null : "sync"))}
            aria-label={`${syncLabel} pipeline stage`}
            style={{ left: "73.75%", top: "50%" }}
            className="absolute z-20 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full bg-cove-noir px-3 py-1.5 text-xs font-medium text-cove-ivory shadow-sm transition-all duration-150 hover:bg-cove-plum active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cove-plum"
          >
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-cove-ivory/15">
              <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
            </span>
            <span>{syncLabel}</span>
          </button>

          {/* Right 4 Rectangular Icon + Text Destination Cards */}
          {destinations.slice(0, 4).map((node, index) => {
            const coord = RIGHT_COORDS[index] ?? { left: "89%", top: "50%" };
            const active = isNodeActive(node);
            const selected = selectedNodeId === node.id;
            const glowing = active || selected;
            return (
              <button
                key={node.id}
                type="button"
                aria-pressed={selected}
                aria-label={`${node.name} destination, ${node.status}`}
                onClick={() => handleNodeClick(node)}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
                style={{ left: coord.left, top: coord.top }}
                className={cn(
                  "group absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2.5 rounded-[3px] border bg-cove-ivory/95 px-2.5 py-1.5 transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cove-plum",
                  glowing
                    ? "border-cove-plum shadow-[4px_4px_0_#1B0B1E,0_0_20px_rgba(76,50,75,0.3)] scale-[1.03]"
                    : "border-cove-noir/25 opacity-85 hover:opacity-100 hover:border-cove-plum/60"
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] transition-colors duration-300",
                    glowing
                      ? "bg-cove-plum text-cove-ivory [&>svg]:!text-cove-ivory"
                      : "bg-cove-ivory-dark text-cove-plum"
                  )}
                >
                  {node.icon}
                </span>
                <span
                  className={cn(
                    "whitespace-nowrap font-mono text-[10px] font-medium uppercase tracking-[0.08em] transition-colors duration-300",
                    glowing ? "text-cove-plum" : "text-cove-noir"
                  )}
                >
                  {node.name}
                </span>
              </button>
            );
          })}
        </motion.div>

        {/* Mobile and Tablet Responsive Stacked Pipeline */}
        {showCenterCard && (
        <div className="mx-auto mt-10 flex max-w-lg flex-col items-center px-4 lg:hidden">
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {sources.slice(0, 5).map((node) => {
              const selected = selectedNodeId === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${node.name} source`}
                  onClick={() => handleNodeClick(node)}
                  className={cn(
                    "flex h-10 w-10 items-center justify-center rounded-full border bg-white text-cove-plum shadow-sm transition-colors",
                    selected ? "border-cove-plum ring-2 ring-cove-plum/25" : "border-cove-mauve/25"
                  )}
                >
                  {node.icon}
                </button>
              );
            })}
          </div>

          <div className="h-5 w-px bg-cove-mauve/30" aria-hidden="true" />
          <div className="inline-flex items-center gap-1.5 rounded-full bg-cove-noir px-3 py-1 text-xs font-medium text-cove-ivory shadow-sm">
            <Plug className="h-3 w-3" aria-hidden="true" />
            <span>{connectLabel}</span>
          </div>
          <div className="h-5 w-px bg-cove-mauve/30" aria-hidden="true" />

          <div className="relative w-full rounded-2xl border border-cove-mauve/25 bg-white p-4 pb-8 shadow-sm">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-cove-mauve/25 bg-cove-ivory/60 px-3 py-2.5">
              <button
                type="button"
                onClick={handleCyclePreset}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left text-xs text-cove-mauve"
              >
                <SparkleGlyph />
                <span className="leading-snug">
                  {activePreset.segments.map((segment, index) => (
                    <span
                      key={index}
                      className={
                        segment.bold
                          ? "font-semibold text-cove-noir"
                          : "font-normal text-cove-plum/80"
                      }
                    >
                      {segment.text}
                    </span>
                  ))}
                </span>
              </button>
              <span className="shrink-0 rounded-md border border-cove-mauve/25 bg-white px-1.5 py-0.5 text-[10px] font-medium text-cove-plum tabular-nums">
                {safePresets.findIndex((p) => p.id === activePreset.id) + 1}/{safePresets.length}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {activePreset.contacts.slice(0, 3).map((contact) => (
                <div
                  key={contact.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cove-mauve/20 bg-cove-ivory/70 px-2.5 py-1.5 text-xs font-medium text-cove-noir"
                >
                  {contact.avatar}
                  <span>{contact.name}</span>
                </div>
              ))}
            </div>

            <div className="absolute bottom-0 left-1/2 flex h-10 w-10 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border border-cove-mauve/25 bg-white shadow-md">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-cove-noir text-cove-ivory">
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </div>
          </div>

          <div className="mt-5 h-5 w-px bg-cove-mauve/30" aria-hidden="true" />
          <div className="inline-flex items-center gap-1.5 rounded-full bg-cove-noir px-3 py-1 text-xs font-medium text-cove-ivory shadow-sm">
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>{syncLabel}</span>
          </div>
          <div className="h-5 w-px bg-cove-mauve/30" aria-hidden="true" />

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {destinations.slice(0, 4).map((node) => {
              const selected = selectedNodeId === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${node.name} destination`}
                  onClick={() => handleNodeClick(node)}
                  className={cn(
                    "flex h-10 w-10 items-center justify-center rounded-full border bg-white text-cove-plum shadow-sm transition-colors",
                    selected ? "border-cove-plum ring-2 ring-cove-plum/25" : "border-cove-mauve/25"
                  )}
                >
                  {node.icon}
                </button>
              );
            })}
          </div>

          {focusedNode && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-cove-mauve/25 bg-white px-3 py-1 text-xs text-cove-noir shadow-xs">
              <span className="font-medium">{focusedNode.name}</span>
              <span className="text-cove-mauve">{focusedNode.status}</span>
            </div>
          )}
        </div>
        )}

        {showPartnerStrip && partners.length > 0 && (
          <div className="mx-auto mt-10 max-w-6xl px-4 pb-10 text-center sm:px-6 lg:mt-9 lg:px-8">
            <p className="text-xs font-medium text-cove-mauve">{backedByLabel}</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-8 gap-y-4 sm:gap-x-12">
              {partners.map((partner) => (
                <div
                  key={partner.id}
                  className="text-cove-mauve/70 transition-colors hover:text-cove-noir"
                >
                  {partner.logo}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </MotionConfig>
  );
}

export default RevopsPipelineHero;
