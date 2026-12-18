import { SimulatorProvider } from './simulatorProvider.js';

/**
 * Provider Adapter Interface (SRS 8.3 & 9.5)
 * Business logic MUST depend only on this contract, never on simulator-specific internals.
 */
export function getProviderAdapter(providerName = 'simulator') {
  if (providerName === 'simulator') {
    return new SimulatorProvider();
  }
  throw new Error(`Unsupported payment provider adapter: ${providerName}`);
}
