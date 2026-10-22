import { registerRootComponent } from 'expo';
import App from './App'; // Primary application
import Preview from './Preview'; // Used for screen testing and development

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately.
// registerRootComponent(Preview);
registerRootComponent(App);
