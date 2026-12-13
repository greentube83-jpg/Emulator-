import type { BottomTabBarButtonProps } from "expo-router/js-tabs";
import { PlatformPressable } from "expo-router/react-navigation";
import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

export function HapticTab(props: BottomTabBarButtonProps) {
  return (
    <PlatformPressable
      {...props}
      // React Native's Android `tab` role does not mark the view clickable in
      // accessibility/UIAutomator. Keep the selected state and use a native button.
      role={Platform.OS === "android" ? "button" : props.role}
      accessibilityLabel={props["aria-label"] ?? props.accessibilityLabel}
      onPressIn={(ev) => {
        if (Platform.OS === "ios") {
          // Add a soft haptic feedback when pressing down on the tabs.
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        }
        props.onPressIn?.(ev);
      }}
    />
  );
}
