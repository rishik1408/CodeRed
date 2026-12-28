'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw } from 'lucide-react';

export interface SmoothTabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  skeletonVariant?: 'console' | 'analytics' | 'cards' | 'default';
  content?: React.ReactNode;
}

export interface SmoothTabBarProps {
  tabs: SmoothTabItem[];
  activeTab: string;
  onChange: (id: string) => void;
  layoutId?: string;
  theme?: 'light' | 'dark';
  className?: string;
}

export function SmoothTabBar({
  tabs,
  activeTab,
  onChange,
  layoutId = 'activeTabShadow',
  theme = 'light',
  className = '',
}: SmoothTabBarProps) {
  const isDark = theme === 'dark';

  return (
    <div
      role="tablist"
      aria-label="Workspace views"
      className={`inline-flex items-center p-1 rounded-full border ${
        isDark
          ? 'bg-cove-noir-subtle border-cove-plum/50'
          : 'bg-white/85 border-cove-mauve/25 shadow-sm'
      } ${className}`}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`relative px-4 py-1.5 rounded-full text-[13px] transition-colors flex items-center gap-2 select-none focus-visible:outline-none focus-visible:ring-2 ${
              isDark
                ? 'focus-visible:ring-cove-sand/60'
                : 'focus-visible:ring-cove-plum/50'
            } ${
              isActive
                ? isDark
                  ? 'text-cove-noir font-semibold'
                  : 'text-cove-ivory font-semibold'
                : isDark
                  ? 'text-cove-ivory/75 hover:text-cove-ivory'
                  : 'text-cove-plum/75 hover:text-cove-noir'
            }`}
          >
            {isActive && (
              <>
                {/* Trailing soft blur halo */}
                <motion.span
                  layoutId={`${layoutId}-halo`}
                  aria-hidden="true"
                  transition={{
                    type: 'spring',
                    stiffness: 320,
                    damping: 30,
                    mass: 1.05,
                  }}
                  className={`absolute inset-0 rounded-full blur-md pointer-events-none ${
                    isDark ? 'bg-cove-sand/35' : 'bg-cove-plum/30'
                  }`}
                />
                {/* Crisp sliding active pill */}
                <motion.span
                  layoutId={layoutId}
                  aria-hidden="true"
                  transition={{
                    type: 'spring',
                    stiffness: 380,
                    damping: 32,
                    mass: 0.9,
                  }}
                  className={`absolute inset-0 rounded-full shadow-md pointer-events-none ${
                    isDark
                      ? 'bg-cove-sand shadow-black/25'
                      : 'bg-cove-plum shadow-cove-plum/25'
                  }`}
                />
              </>
            )}
            <span className="relative z-10 inline-flex items-center gap-2">
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 text-[10px] rounded-full font-mono ${
                    isActive
                      ? isDark
                        ? 'bg-cove-noir/15 text-cove-noir'
                        : 'bg-white/20 text-cove-ivory'
                      : isDark
                        ? 'bg-cove-plum/40 text-cove-sand'
                        : 'bg-cove-sand/40 text-cove-plum'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function ShimmerBar({ className = '', isDark = false }: { className?: string; isDark?: boolean }) {
  return (
    <div
      className={`relative overflow-hidden rounded-lg ${
        isDark ? 'bg-white/10' : 'bg-cove-mauve/15'
      } ${className}`}
    >
      <motion.div
        aria-hidden="true"
        initial={{ x: '-100%' }}
        animate={{ x: '100%' }}
        transition={{ repeat: Infinity, duration: 1.05, ease: 'easeInOut' }}
        className={`absolute inset-0 bg-gradient-to-r from-transparent ${
          isDark ? 'via-white/15' : 'via-white/75'
        } to-transparent`}
      />
    </div>
  );
}

export function TabContentSkeleton({
  variant = 'default',
  theme = 'light',
}: {
  variant?: 'console' | 'analytics' | 'cards' | 'default';
  theme?: 'light' | 'dark';
}) {
  const isDark = theme === 'dark';
  const cardSurface = isDark
    ? 'bg-cove-noir-subtle border border-cove-plum/40'
    : 'bg-white/90 border border-cove-mauve/15 shadow-sm';

  if (variant === 'console') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 h-full min-h-[420px]">
        <div className={`lg:col-span-6 rounded-2xl p-5 flex flex-col gap-4 ${cardSurface}`}>
          <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/15">
            <div className="flex items-center gap-2.5">
              <ShimmerBar className="w-8 h-8 rounded-full" isDark={isDark} />
              <ShimmerBar className="w-36 h-4" isDark={isDark} />
            </div>
            <ShimmerBar className="w-24 h-6 rounded-full" isDark={isDark} />
          </div>
          <div className="space-y-3 flex-1">
            <ShimmerBar className="w-3/4 h-12 rounded-2xl" isDark={isDark} />
            <ShimmerBar className="w-2/3 h-12 rounded-2xl ml-auto" isDark={isDark} />
            <ShimmerBar className="w-4/5 h-16 rounded-2xl" isDark={isDark} />
          </div>
          <ShimmerBar className="w-full h-11 rounded-xl" isDark={isDark} />
        </div>
        <div className={`lg:col-span-6 rounded-2xl p-5 flex flex-col gap-4 ${cardSurface}`}>
          <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/15">
            <ShimmerBar className="w-44 h-4" isDark={isDark} />
            <ShimmerBar className="w-20 h-5 rounded-full" isDark={isDark} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <ShimmerBar className="h-24 rounded-xl" isDark={isDark} />
            <ShimmerBar className="h-24 rounded-xl" isDark={isDark} />
          </div>
          <ShimmerBar className="w-full h-36 rounded-xl" isDark={isDark} />
          <ShimmerBar className="w-full h-24 rounded-xl" isDark={isDark} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 min-h-[360px]">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className={`rounded-2xl p-4 space-y-2.5 ${cardSurface}`}>
            <ShimmerBar className="w-24 h-3" isDark={isDark} />
            <ShimmerBar className="w-16 h-7" isDark={isDark} />
            <ShimmerBar className="w-32 h-3" isDark={isDark} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`rounded-2xl p-5 space-y-3 ${cardSurface}`}>
          <ShimmerBar className="w-40 h-4" isDark={isDark} />
          <ShimmerBar className="w-full h-44 rounded-xl" isDark={isDark} />
        </div>
        <div className={`rounded-2xl p-5 space-y-3 ${cardSurface}`}>
          <ShimmerBar className="w-40 h-4" isDark={isDark} />
          <ShimmerBar className="w-full h-44 rounded-xl" isDark={isDark} />
        </div>
      </div>
    </div>
  );
}

export interface SmoothTabNavigationProps {
  tabs: SmoothTabItem[];
  defaultTabId?: string;
  activeTabId?: string;
  onTabChange?: (id: string) => void;
  loadingDurationMs?: number;
  theme?: 'light' | 'dark';
  showSimulateReload?: boolean;
  className?: string;
}

export default function SmoothTabNavigation({
  tabs,
  defaultTabId,
  activeTabId,
  onTabChange,
  loadingDurationMs = 500,
  theme = 'light',
  showSimulateReload = true,
  className = '',
}: SmoothTabNavigationProps) {
  const [internalTab, setInternalTab] = useState(defaultTabId ?? tabs[0]?.id ?? '');
  const currentId = activeTabId ?? internalTab;
  const [isLoading, setIsLoading] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const triggerTransition = (nextId: string) => {
    if (activeTabId === undefined) {
      setInternalTab(nextId);
    }
    onTabChange?.(nextId);
    setIsLoading(true);
  };

  useEffect(() => {
    if (!isLoading) return;
    const timer = window.setTimeout(() => {
      setIsLoading(false);
    }, loadingDurationMs);
    return () => window.clearTimeout(timer);
  }, [isLoading, loadingDurationMs, currentId, reloadNonce]);

  const activeItem = tabs.find((t) => t.id === currentId) ?? tabs[0];
  const isDark = theme === 'dark';

  return (
    <div className={`flex flex-col gap-4 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SmoothTabBar
          tabs={tabs}
          activeTab={currentId}
          onChange={triggerTransition}
          theme={theme}
        />

        {showSimulateReload && (
          <button
            type="button"
            onClick={() => {
              setReloadNonce((n) => n + 1);
              setIsLoading(true);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              isDark
                ? 'bg-cove-noir-subtle border-cove-plum/50 text-cove-sand hover:bg-cove-plum/40'
                : 'bg-white border-cove-mauve/25 text-cove-plum hover:bg-cove-sand/30'
            }`}
          >
            <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
            Simulate Reload
          </button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {isLoading ? (
          <motion.div
            key={`skeleton-${currentId}-${reloadNonce}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            <TabContentSkeleton
              variant={activeItem?.skeletonVariant ?? 'default'}
              theme={theme}
            />
          </motion.div>
        ) : (
          <motion.div
            key={`content-${currentId}-${reloadNonce}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            {activeItem?.content}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
