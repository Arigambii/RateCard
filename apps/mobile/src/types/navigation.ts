import type {
  NavigatorScreenParams,
} from '@react-navigation/native';

// Profile workspace navigation.

export type ProfileStackParamList = {
  MyProfile: undefined;
  PublicProfile: {
    handle: string;
    returnTo?: 'Home';
  };
  EditProfile: undefined;
  Portfolio: undefined;
  PortfolioEditor: {
    projectId?: string;
  };
  PortfolioMedia: {
    projectId: string;
  };
  IdentityMedia: undefined;
};

// Main authenticated workspace navigation.

export type WorkspaceTabParamList = {
  Home: undefined;
  Discover: undefined;
  Network: undefined;
  Messages: undefined;
  Profile: NavigatorScreenParams<ProfileStackParamList> | undefined;
};

// Root application navigation.

export type RootStackParamList = {
  Authentication: undefined;
  Workspace: NavigatorScreenParams<WorkspaceTabParamList> | undefined;
};