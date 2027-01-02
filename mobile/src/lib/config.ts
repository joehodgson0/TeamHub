import Constants from 'expo-constants';

const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL;
const developmentApiUrl =
  Constants.expoConfig?.extra?.apiUrl ||
  'https://82e7b365-1a35-4433-9dd4-e760ea332ce1-00-ogty0682wx0s.janeway.replit.dev';
const productionApiUrl =
  Constants.expoConfig?.extra?.productionApiUrl ||
  'https://teamhubuk.net';

// Keep preview/dev clients on the workspace API, and store builds on production.
export const API_BASE_URL = __DEV__
  ? configuredApiUrl || developmentApiUrl
  : configuredApiUrl || productionApiUrl;

export const WEB_APP_URL = process.env.EXPO_PUBLIC_WEB_URL || 'https://teamhubuk.net';
