import React from 'react';
import {
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps,
  type TextProps,
} from 'react-native';

const HAS_FONT = /(^|\s)font-/;
const HAS_COLOR = /(^|\s)text-(noir|plum|mauve|sand|ivory|alert|success|warning|white|telegram)/;

/** React Native text does not inherit a font, so every Text gets the brand font and colour here. */
export function Text({ className = '', ...rest }: TextProps & { className?: string }) {
  const font = HAS_FONT.test(className) ? '' : 'font-sans ';
  const color = HAS_COLOR.test(className) ? '' : 'text-noir ';
  return <RNText maxFontSizeMultiplier={1.4} {...rest} className={`${font}${color}${className}`} />;
}

/** Text nested inside another Text: it keeps the parent's font and colour. */
export function Span({ className, ...rest }: TextProps & { className?: string }) {
  return <RNText {...rest} className={className} />;
}

export function Kicker({ className = '', ...rest }: TextProps & { className?: string }) {
  const color = HAS_COLOR.test(className) ? '' : 'text-mauve-text ';
  return (
    <RNText
      maxFontSizeMultiplier={1.3}
      {...rest}
      className={`font-mono text-[11px] uppercase tracking-[1.4px] ${color}${className}`}
    />
  );
}

export function TextInput({ className = '', ...rest }: TextInputProps & { className?: string }) {
  return (
    <RNTextInput
      placeholderTextColor="#8A6C86"
      selectionColor="#8A6C86"
      maxFontSizeMultiplier={1.4}
      {...rest}
      className={`font-sans text-[15px] text-noir ${className}`}
    />
  );
}
