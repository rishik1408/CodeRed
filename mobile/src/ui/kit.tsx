import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  View,
  type ViewProps,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { X, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Kicker, Text, TextInput } from './Text';

export { Kicker, Span, Text, TextInput } from './Text';

export function tapFeedback() {
  void Haptics.selectionAsync().catch(() => undefined);
}

/** Bottom sheets sit above tab screens; content is centred on tablets. */
export const CONTENT = 'w-full max-w-[720px] self-center';

export function Card({ className = '', ...rest }: ViewProps & { className?: string }) {
  return (
    <View
      {...rest}
      className={`rounded-2xl border border-mauve/20 bg-white p-4 ${className}`}
      style={[{ boxShadow: '0px 8px 28px -6px rgba(27, 11, 30, 0.07)' }, rest.style]}
    />
  );
}

export function CardHeader({
  icon: Icon,
  title,
  kicker,
  right,
  tone = '#4C324B',
}: {
  icon?: LucideIcon;
  title: string;
  kicker?: string;
  right?: React.ReactNode;
  tone?: string;
}) {
  return (
    <View className="mb-3 flex-row items-center justify-between gap-3 border-b border-mauve/15 pb-3">
      <View className="flex-1 flex-row items-center gap-2">
        {Icon ? <Icon size={17} color={tone} /> : null}
        <View className="flex-1">
          {kicker ? <Kicker>{kicker}</Kicker> : null}
          <Text className="font-display text-base">{title}</Text>
        </View>
      </View>
      {right}
    </View>
  );
}

type ButtonTone = 'primary' | 'plum' | 'sand' | 'ghost' | 'danger' | 'success' | 'glass';

const BUTTON: Record<ButtonTone, { box: string; text: string; icon: string }> = {
  primary: { box: 'bg-noir', text: 'text-ivory', icon: '#FAF4EC' },
  plum: { box: 'bg-plum', text: 'text-ivory', icon: '#FAF4EC' },
  sand: { box: 'bg-sand', text: 'text-noir', icon: '#1B0B1E' },
  ghost: { box: 'border border-mauve/35 bg-white', text: 'text-noir', icon: '#4C324B' },
  danger: { box: 'bg-alert', text: 'text-white', icon: '#FFFFFF' },
  success: { box: 'bg-success', text: 'text-white', icon: '#FFFFFF' },
  glass: { box: 'border border-white/15 bg-white/10', text: 'text-ivory', icon: '#FAF4EC' },
};

export function Button({
  label,
  onPress,
  icon: Icon,
  tone = 'primary',
  size = 'md',
  busy = false,
  disabled = false,
  className = '',
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  tone?: ButtonTone;
  size?: 'sm' | 'md';
  busy?: boolean;
  disabled?: boolean;
  className?: string;
  accessibilityLabel?: string;
}) {
  const t = BUTTON[tone];
  const off = disabled || busy;
  return (
    <Pressable
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      disabled={off}
      hitSlop={size === 'sm' ? 4 : 0}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
      className={`flex-row items-center justify-center gap-2 rounded-full active:opacity-80 ${
        size === 'sm' ? 'min-h-[40px] px-3.5 py-2' : 'min-h-[48px] px-5 py-3'
      } ${t.box} ${off ? 'opacity-50' : ''} ${className}`}
    >
      {busy ? (
        <ActivityIndicator size="small" color={t.icon} />
      ) : Icon ? (
        <Icon size={size === 'sm' ? 14 : 17} color={t.icon} />
      ) : null}
      <Text
        numberOfLines={1}
        className={`shrink font-semibold ${size === 'sm' ? 'text-[13px]' : 'text-[15px]'} ${t.text}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  dark = false,
  badge,
  disabled = false,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  dark?: boolean;
  badge?: number;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => {
        tapFeedback();
        onPress();
      }}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge}` : label}
      className={`h-10 w-10 items-center justify-center rounded-full border active:opacity-70 ${
        dark ? 'border-plum/60 bg-plum/40' : 'border-mauve/25 bg-ivory'
      } ${disabled ? 'opacity-40' : ''}`}
    >
      <Icon size={17} color={dark ? '#FAF4EC' : '#4C324B'} />
      {badge ? (
        <View className="absolute -right-1 -top-1 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-sand px-1">
          <Text className="font-mono-semibold text-[10px]" maxFontSizeMultiplier={1}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

type BadgeTone = 'neutral' | 'urgent' | 'success' | 'warning';
const BADGE: Record<BadgeTone, [string, string]> = {
  neutral: ['border-mauve/30 bg-mauve/15', 'text-plum'],
  urgent: ['border-alert/35 bg-alert/10', 'text-alert'],
  success: ['border-success/35 bg-success/10', 'text-success'],
  warning: ['border-warning/35 bg-warning/10', 'text-warning-text'],
};

export function Badge({
  label,
  tone = 'neutral',
  className = 'self-start',
}: {
  label: string;
  tone?: BadgeTone;
  /** How the pill sits in its row or column. */
  className?: string;
}) {
  const [box, text] = BADGE[tone];
  return (
    <View className={`rounded-full border px-2.5 py-0.5 ${box} ${className}`}>
      <Text className={`font-medium text-[11px] ${text}`}>{label}</Text>
    </View>
  );
}

export function statusTone(status: string): BadgeTone {
  const s = status.toUpperCase();
  if (/CRITICAL|CANCEL|OPEN|FAIL|OVERDUE|NO_SHOW/.test(s)) return 'urgent';
  if (/UNPAID|URGENT|PENDING|WAIT|PROCESS|CLAIMED|QUEUED|DUE/.test(s)) return 'warning';
  if (/BOOKED|READY|PAID|DONE|COMPLET|RESOLVED|DEESCALATED|SENT|DELIVER|CHECKED/.test(s)) {
    return 'success';
  }
  return 'neutral';
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  dark = false,
  label,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  dark?: boolean;
  label: string;
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      className={`flex-row rounded-full border p-1 ${
        dark ? 'border-white/15 bg-white/10' : 'border-mauve/25 bg-ivory'
      }`}
    >
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            onPress={() => {
              tapFeedback();
              onChange(o.id);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            className={`min-h-[36px] flex-1 items-center justify-center rounded-full px-2 ${
              on ? (dark ? 'bg-sand' : 'bg-plum') : ''
            }`}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              className={`text-[13px] ${on ? 'font-semibold' : 'font-medium'} ${
                dark
                  ? on
                    ? 'text-noir'
                    : 'text-ivory'
                  : on
                    ? 'text-ivory'
                    : 'text-mauve-text'
              }`}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="grow-0"
      contentContainerClassName="gap-2"
      keyboardShouldPersistTaps="handled"
    >
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            onPress={() => {
              tapFeedback();
              onChange(o.id);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            hitSlop={4}
            className={`min-h-[36px] justify-center rounded-full border px-3.5 ${
              on ? 'border-noir bg-noir' : 'border-mauve/25 bg-white'
            }`}
          >
            <Text className={`font-medium text-[13px] ${on ? 'text-ivory' : 'text-mauve-text'}`}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Field({
  label,
  error,
  className = '',
  ...input
}: React.ComponentProps<typeof TextInput> & { label: string; error?: string | null }) {
  return (
    <View className={className}>
      <Text className="mb-1.5 font-medium text-[13px]">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        {...input}
        className={`min-h-[48px] rounded-xl border bg-ivory px-3.5 py-2.5 ${
          error ? 'border-alert' : 'border-mauve/30'
        }`}
        style={input.multiline ? { minHeight: 88, textAlignVertical: 'top' } : undefined}
      />
      {error ? <Text className="mt-1 text-[13px] text-alert">{error}</Text> : null}
    </View>
  );
}

export function Notice({
  tone,
  text,
  onClose,
  action,
}: {
  tone: 'error' | 'success' | 'info';
  text: string;
  onClose?: () => void;
  action?: { label: string; onPress: () => void };
}) {
  const box = {
    error: 'border-alert/35 bg-alert/10',
    success: 'border-success/35 bg-success/10',
    info: 'border-mauve/25 bg-white',
  }[tone];
  const color = { error: 'text-alert', success: 'text-success', info: 'text-plum' }[tone];
  return (
    <View
      accessibilityLiveRegion="polite"
      className={`flex-row items-center gap-2 rounded-xl border px-3.5 py-2.5 ${box}`}
    >
      <Text className={`flex-1 text-[13px] leading-5 ${color}`}>{text}</Text>
      {action ? <Button label={action.label} onPress={action.onPress} tone="ghost" size="sm" /> : null}
      {onClose ? (
        <Pressable
          onPress={onClose}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Dismiss message"
        >
          <X size={16} color="#765A72" />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View className="items-center gap-3 py-10">
      <ActivityIndicator color="#4C324B" />
      <Text className="text-[13px] text-mauve-text">{label}</Text>
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return <Text className="px-2 py-6 text-center text-[14px] leading-5 text-mauve-text">{text}</Text>;
}

/** Shows a query's loading, error or empty state, and otherwise its children. */
export function QueryState({
  query,
  empty,
  children,
}: {
  query: { isPending: boolean; error: Error | null; data: unknown; refetch: () => unknown };
  empty?: string | false | null;
  children: React.ReactNode;
}) {
  if (query.data === undefined) {
    if (query.error) {
      return (
        <Notice
          tone="error"
          text={query.error.message}
          action={{ label: 'Try again', onPress: () => void query.refetch() }}
        />
      );
    }
    return <Loading />;
  }
  if (empty) return <Empty text={empty} />;
  return <>{children}</>;
}

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  scroll = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Turn off when the content is its own list. */
  scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={open}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-end">
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          className="absolute inset-0 bg-noir/60"
        />
        <View
          accessibilityViewIsModal
          className={`${CONTENT} max-h-[88%] rounded-t-3xl bg-white ${scroll ? '' : 'h-[88%]'}`}
          style={{ paddingBottom: Math.max(insets.bottom, 16) }}
        >
          <View className="flex-row items-center gap-3 border-b border-mauve/15 px-5 py-4">
            <View className="flex-1">
              <Text accessibilityRole="header" className="font-display text-lg">
                {title}
              </Text>
              {subtitle ? <Text className="mt-0.5 text-[13px] text-mauve-text">{subtitle}</Text> : null}
            </View>
            <IconButton icon={X} label="Close" onPress={onClose} />
          </View>
          {scroll ? (
            <ScrollView
              className="shrink"
              contentContainerClassName="gap-4 px-5 py-4"
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
          ) : (
            <View className="flex-1">{children}</View>
          )}
          {footer ? <View className="flex-row gap-3 px-5 pt-3">{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
