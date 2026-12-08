const expoConfig = require('./app.json').expo;

const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const googleSignInPlugin = iosClientId
  ? [
      'react-native-nitro-google-signin',
      {
        iosUrlScheme: `com.googleusercontent.apps.${iosClientId.replace(
          '.apps.googleusercontent.com',
          '',
        )}`,
      },
    ]
  : null;

if (iosClientId && !iosClientId.endsWith('.apps.googleusercontent.com')) {
  throw new Error('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID is not a valid Google OAuth client ID.');
}

module.exports = {
  ...expoConfig,
  ios: {
    ...expoConfig.ios,
    bundleIdentifier: 'com.partnerko.app',
  },
  android: {
    ...expoConfig.android,
    package: 'com.partnerko.app',
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON || './google-services.json',
  },
  plugins: [
    ...expoConfig.plugins.filter(
      (plugin) =>
        (Array.isArray(plugin) ? plugin[0] : plugin) !==
        'react-native-nitro-google-signin',
    ),
    ...(googleSignInPlugin ? [googleSignInPlugin] : []),
  ],

  
};
