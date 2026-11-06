export class ChatProviderError extends Error {
  constructor(public readonly code: 'PROVIDER_FAILED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_INVALID') {
    super('Vector provider could not complete this turn.');
  }
}
