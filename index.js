import { registerRootComponent } from 'expo';
import {
  CRYPTO_RUNTIME_INIT_TIMEOUT_MS,
  initializeCryptoRuntimeAdapter,
} from './src/lib/cryptoRuntimeAdapter';

let rootRegistered = false;

async function bootstrap() {
  try {
    await initializeCryptoRuntimeAdapter({ timeoutMs: CRYPTO_RUNTIME_INIT_TIMEOUT_MS });
  } catch {
    // Keep ordinary application startup available; PKCE remains fail-closed.
  }
  if (rootRegistered) return;
  const App = require('./App').default;
  if (rootRegistered) return;
  rootRegistered = true;
  registerRootComponent(App);
}

void bootstrap();