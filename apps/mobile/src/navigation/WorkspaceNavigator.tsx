import {
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';

import type {
  WorkspaceTabParamList,
} from '../types/navigation';

import DashboardScreen from '../screens/DashboardScreen';
import ProfileNavigator from './ProfileNavigator';

const Tab =
  createBottomTabNavigator<WorkspaceTabParamList>();

type PlaceholderProps = {
  title: string;
  description: string;
};

function PlaceholderScreen({
  title,
  description,
}: PlaceholderProps) {
  return (
    <View style={styles.placeholder}>
      <Text style={styles.eyebrow}>
        COMING SOON
      </Text>

      <Text style={styles.title}>
        {title}
      </Text>

      <Text style={styles.description}>
        {description}
      </Text>

      <Text style={styles.helper}>
        This feature is not yet available.
      </Text>
    </View>
  );
}

function DiscoverScreen() {
  return (
    <PlaceholderScreen
      title="Discover"
      description="Explore professionals, creatives,
      entrepreneurs and brands."
    />
  );
}

function NetworkScreen() {
  return (
    <PlaceholderScreen
      title="Network"
      description="Build meaningful professional
      relationships and collaborations."
    />
  );
}

function MessagesScreen() {
  return (
    <PlaceholderScreen
      title="Messages"
      description="Connect and communicate with
      your professional network."
    />
  );
}

const tabSymbols: Record<
  keyof WorkspaceTabParamList,
  string
> = {
  Home: '⌂',
  Discover: '⌕',
  Network: '◎',
  Messages: '✉',
  Profile: '○',
};

export default function WorkspaceNavigator() {
  return (
    <Tab.Navigator
      initialRouteName="Home"
      backBehavior="history"
      screenOptions={({ route }) => ({
        headerShown: false,

        tabBarActiveTintColor: '#183e2e',
        tabBarInactiveTintColor: '#526258',

        tabBarHideOnKeyboard: true,

        tabBarStyle: {
          backgroundColor: '#ffffff',
          borderTopColor: '#d3d8d0',
          borderTopWidth: 1,
          paddingTop: 6,
        },

        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          marginBottom: 4,
        },

        tabBarIcon: ({ color, focused }) => (
          <View
            style={[
              styles.tabIcon,
              focused && styles.activeTabIcon,
            ]}
          >
            <Text
              style={[
                styles.iconText,
                { color },
              ]}
            >
              {tabSymbols[route.name]}
            </Text>
          </View>
        ),
      })}
    >
      <Tab.Screen
        name="Home"
        component={DashboardScreen}
      />

      <Tab.Screen
        name="Discover"
        component={DiscoverScreen}
      />

      <Tab.Screen
        name="Network"
        component={NetworkScreen}
      />

      <Tab.Screen
        name="Messages"
        component={MessagesScreen}
      />

      <Tab.Screen
        name="Profile"
        component={ProfileNavigator}
      />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    flex: 1,
    backgroundColor: '#f6f5ef',
    justifyContent: 'center',
    padding: 32,
  },
  eyebrow: {
    color: '#435b4c',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginBottom: 18,
  },
  title: {
    color: '#18241e',
    fontSize: 38,
    fontWeight: '600',
    letterSpacing: -1.2,
    marginBottom: 16,
  },
  description: {
    color: '#526258',
    fontSize: 16,
    lineHeight: 25,
  },
  helper: {
    color: '#526258',
    fontSize: 13,
    marginTop: 24,
  },
  tabIcon: {
    width: 42,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTabIcon: {
    backgroundColor: '#e4ebe3',
  },
  iconText: {
    fontSize: 24,
    fontWeight: '600',
  },
});