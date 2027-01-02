import { type ReactNode } from 'react';
import { TouchableOpacity, Text, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import { useTheme } from '@/context/ThemeContext';

/**
 * Icon-only button with a 44×44 touch area (the accessibility minimum) and a
 * required screen-reader label. `icon` is an emoji/glyph string or a node.
 * Use for ✕ close, 🗑 delete, ‹ › arrows and similar.
 */
export default function IconButton({ icon, label, onPress, size = 18, color, style, textStyle, disabled }: {
  icon: ReactNode;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  disabled?: boolean;
}) {
  const { theme: c } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={[{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }, style]}
    >
      {typeof icon === 'string'
        ? <Text style={[{ fontSize: size, color: color ?? c.textMuted }, textStyle]}>{icon}</Text>
        : icon}
    </TouchableOpacity>
  );
}
