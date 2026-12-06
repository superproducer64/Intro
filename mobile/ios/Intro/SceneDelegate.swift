internal import Expo

// Required for iOS 27: apps must adopt the scene-based life cycle or they
// crash at launch (UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption).
// ExpoAppSceneDelegate creates the window, starts React Native with the factory
// AppDelegate builds, and forwards deep links / lifecycle events. Same as the
// Expo SDK 58 template.
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  // Extension point for config plugins.
}
