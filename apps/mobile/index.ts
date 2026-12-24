import "./src/setup";
import { registerRootComponent, requireOptionalNativeModule } from "expo";
import type { ComponentType } from "react";

// Margin needs its own native code (modules/margin-native), which Expo Go
// doesn't have. There, explain instead of crashing on the first import.
const hasNative = requireOptionalNativeModule("MarginNative") !== null;
const Root: ComponentType = hasNative
  ? (require("./src/App") as { default: ComponentType }).default
  : (require("./src/NeedsDevBuild") as { default: ComponentType }).default;

registerRootComponent(Root);
