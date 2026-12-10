import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from '@react-navigation/native-stack';

import type {
  ProfileStackParamList,
} from '../types/navigation';

import ProfileScreen from '../screens/ProfileScreen';
import PortfolioScreen from '../screens/PortfolioScreen';
import PortfolioEditorScreen from '../screens/PortfolioEditorScreen';
import PortfolioMediaScreen from '../screens/PortfolioMediaScreen';
import PublicProfileScreen from '../screens/PublicProfileScreen';

const Stack =
  createNativeStackNavigator<ProfileStackParamList>();

type ProfileHomeProps = NativeStackScreenProps<
  ProfileStackParamList,
  'MyProfile'
>;

type EditProfileProps = NativeStackScreenProps<
  ProfileStackParamList,
  'EditProfile'
>;

function ProfileHome({
  navigation,
}: ProfileHomeProps) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
    >
      <Text style={styles.eyebrow}>
        YOUR PROFESSIONAL IDENTITY
      </Text>

      <Text style={styles.title}>
        My profile
      </Text>

      <Text style={styles.description}>
        Manage your professional presence,
        showcase your work and define your value.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardHeading}>
          Professional profile
        </Text>

        <Text style={styles.description}>
          Manage your personal information,
          biography, professional classifications
          and profile visibility.
        </Text>

        <Pressable
          accessibilityRole="button"
          style={styles.primaryButton}
          onPress={() =>
            navigation.navigate('EditProfile')
          }
        >
          <Text style={styles.primaryButtonText}>
            Edit profile
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardHeading}>
          Portfolio
        </Text>

        <Text style={styles.description}>
          Showcase your professional projects,
          creative work and achievements.
        </Text>

        <Pressable
          accessibilityRole="button"
          style={styles.primaryButton}
          onPress={() =>
            navigation.navigate('Portfolio')
          }
        >
          <Text style={styles.primaryButtonText}>
            Manage portfolio
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.comingSoon}>
          COMING SOON
        </Text>

        <Text style={styles.cardHeading}>
          Profile images
        </Text>

        <Text style={styles.description}>
          Manage your profile picture
          and professional cover image.
        </Text>
      </View>
    </ScrollView>
  );
}

function EditProfileRoute({
  navigation,
}: EditProfileProps) {
  return (
    <ProfileScreen
      onBack={() => {
        if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.navigate('MyProfile');
        }
      }}
    />
  );
}

export default function ProfileNavigator() {
  return (
    <Stack.Navigator
      initialRouteName="MyProfile"
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: '#f6f5ef',
        },
      }}
    >
      <Stack.Screen
        name="MyProfile"
        component={ProfileHome}
      />

      <Stack.Screen
        name="EditProfile"
        component={EditProfileRoute}
      />
      <Stack.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
      />
      <Stack.Screen
        name="Portfolio"
        component={PortfolioScreen}
      />

      <Stack.Screen
        name="PortfolioEditor"
        component={PortfolioEditorScreen}
      />
      <Stack.Screen
        name="PortfolioMedia"
        component={PortfolioMediaScreen}
      />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#f6f5ef',
  },
  content: {
    padding: 24,
    paddingTop: 24,
    paddingBottom: 36,
  },
  eyebrow: {
    color: '#435b4c',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  title: {
    color: '#18241e',
    fontSize: 38,
    fontWeight: '600',
    letterSpacing: -1.2,
    marginVertical: 16,
  },
  description: {
    color: '#526258',
    fontSize: 15,
    lineHeight: 23,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d3d8d0',
    borderRadius: 16,
    padding: 22,
    marginTop: 24,
  },
  cardHeading: {
    color: '#18241e',
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 12,
  },
  primaryButton: {
    backgroundColor: '#183e2e',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    marginTop: 22,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  comingSoon: {
    color: '#526258',
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 1.2,
    marginBottom: 14,
  },
});