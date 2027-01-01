import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Text, View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../constants/theme';

import LoginScreen from '../screens/Auth/LoginScreen';
import RegisterScreen from '../screens/Auth/RegisterScreen';
import ProfileSetupScreen from '../screens/Profile/ProfileSetupScreen';
import HomeScreen from '../screens/HomeScreen';
import MatchesScreen from '../screens/Matches/MatchesScreen';
import ChatScreen from '../screens/Chat/ChatScreen';
// import VideoCallScreen from '../screens/VideoCall/VideoCallScreen';
import ExperiencesScreen from '../screens/Experiences/ExperiencesScreen';
import CafeRoomScreen from '../screens/Experiences/CafeRoomScreen';
import ProfileScreen from '../screens/Profile/ProfileScreen';
import ViewProfileScreen from '../screens/Profile/ViewProfileScreen';
import SettingsScreen from '../screens/Settings/SettingsScreen';
import NotificationsScreen from '../screens/Settings/NotificationsScreen';
import PrivacyScreen from '../screens/Settings/PrivacyScreen';
import ModerationScreen from '../screens/Settings/ModerationScreen';
import PrivacyPolicyScreen from '../screens/Legal/PrivacyPolicyScreen';
import TermsOfServiceScreen from '../screens/Legal/TermsOfServiceScreen';
import GuidelinesGate from '../components/GuidelinesGate';
import AgeGate from '../components/AgeGate';

// pivot/circles — new screens
import CircleScreen from '../screens/Circles/CircleScreen';
import CircleMembersScreen from '../screens/Circles/CircleMembersScreen';
import ExploreScreen from '../screens/Explore/ExploreScreen';
import SessionScreen from '../screens/Sessions/SessionScreen';
import CirclesScreen from '../screens/CirclesScreen';
import PromptsScreen from '../screens/PromptsScreen';

const Stack = createNativeStackNavigator();
const AuthStack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// pivot/circles — tab labels updated for Circles pivot (Prototype D)
const TAB_LABELS = { Home: 'Home', Matches: 'Circles', Experiences: 'Café', Profile: 'Me' };

function TabIcon({ label, focused }) {
  const icons = { Home: '🏠', Matches: '⭕', Experiences: '☕', Profile: '👤' };
  return (
    <View style={styles.tabItem}>
      <View>
        <Text style={styles.tabIcon}>{icons[label]}</Text>
      </View>
      <Text
        style={[styles.tabLabel, focused && styles.tabLabelActive]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {TAB_LABELS[label] || label}
      </Text>
    </View>
  );
}

function MainTabs() {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 12);

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: [styles.tabBar, { height: 56 + bottomInset, paddingBottom: bottomInset }],
        tabBarShowLabel: false,
        tabBarIcon: ({ focused }) => (
          <TabIcon label={route.name} focused={focused} />
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Matches" component={CirclesScreen} />
      <Tab.Screen name="Experiences" component={ExperiencesScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

/**
 * AuthenticatedStack — wraps ALL post-login screens (tabs AND Chat/Settings)
 * inside a single AgeGate + GuidelinesGate so there is no navigation path
 * that bypasses 18+ verification or community-guidelines acceptance,
 * including direct navigations to Chat via deep-link or programmatic
 * navigate(), a fresh signup, a returning login, or a restored session on
 * cold start — this is the one place all of those paths converge (see
 * AppNavigator below: every route to "Main" passes through here).
 * AgeGate is outermost: age verification is the more fundamental compliance
 * requirement and gates even the guidelines screen itself.
 */
function AuthenticatedStack() {
  return (
    <AgeGate>
      <GuidelinesGate>
        <AuthStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.bg } }}>
          <AuthStack.Screen name="Main" component={MainTabs} />
          <AuthStack.Screen name="Chat" component={ChatScreen} />
          <AuthStack.Screen name="ViewProfile" component={ViewProfileScreen} />
          {/* <AuthStack.Screen name="VideoCall" component={VideoCallScreen} options={{ presentation: 'fullScreenModal' }} /> */}
          <AuthStack.Screen name="CafeRoom" component={CafeRoomScreen} />
          <AuthStack.Screen name="Settings" component={SettingsScreen} />
          <AuthStack.Screen name="Notifications" component={NotificationsScreen} />
          <AuthStack.Screen name="Privacy" component={PrivacyScreen} />
          <AuthStack.Screen name="Moderation" component={ModerationScreen} />
          <AuthStack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
          <AuthStack.Screen name="TermsOfService" component={TermsOfServiceScreen} />

          {/* pivot/circles — new screens */}
          <AuthStack.Screen name="Circle" component={CircleScreen} />
          <AuthStack.Screen name="CircleMembers" component={CircleMembersScreen} />
          <AuthStack.Screen name="Explore" component={ExploreScreen} />
          <AuthStack.Screen name="Session" component={SessionScreen} />
          <AuthStack.Screen name="Circles" component={CirclesScreen} />
          <AuthStack.Screen name="Prompts" component={PromptsScreen} />
        </AuthStack.Navigator>
      </GuidelinesGate>
    </AgeGate>
  );
}

export default function AppNavigator({ initialRoute }) {
  return (
    <Stack.Navigator
      initialRouteName={initialRoute}
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: COLORS.bg } }}
    >
      {/* Unauthenticated screens — no GuidelinesGate needed */}
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
      <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} />

      {/* All authenticated screens — GuidelinesGate is enforced here */}
      <Stack.Screen name="Main" component={AuthenticatedStack} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: COLORS.bgLight,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 10,
  },
  tabItem: { alignItems: 'center', gap: 4 },
  tabIcon: { fontSize: 22 },
  tabLabel: { fontSize: 10, color: COLORS.textMuted },
  tabLabelActive: { color: COLORS.primary, fontWeight: '600' },
});
