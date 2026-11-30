async function waitForBootstrap() {
  await new Promise((resolve) => setImmediate(resolve));
  await Promise.resolve();
}

function installBootstrapMocks(initializationPromise) {
  const mockRegisterRootComponent = jest.fn();
  const mockAppComponent = jest.fn();
  let mockAppFactoryEvaluations = 0;
  jest.doMock('expo', () => ({ registerRootComponent: mockRegisterRootComponent }));
  jest.doMock('../../src/lib/cryptoRuntimeAdapter', () => ({
    CRYPTO_RUNTIME_INIT_TIMEOUT_MS: 25,
    initializeCryptoRuntimeAdapter: jest.fn(() => initializationPromise),
  }));
  jest.doMock('../../App', () => {
    mockAppFactoryEvaluations += 1;
    return { __esModule: true, default: mockAppComponent };
  });
  return { mockRegisterRootComponent, mockAppComponent, getAppFactoryEvaluations: () => mockAppFactoryEvaluations };
}

describe('application crypto startup ordering', () => {
  afterEach(() => {
    jest.resetModules();
    jest.dontMock('expo');
    jest.dontMock('../../src/lib/cryptoRuntimeAdapter');
    jest.dontMock('../../App');
  });

  test('evaluates App only after successful initialization and registers root once', async () => {
    let finishInitialization;
    const initialization = new Promise((resolve) => { finishInitialization = resolve; });
    const mocks = installBootstrapMocks(initialization);
    require('../../index');
    require('../../index');
    expect(mocks.getAppFactoryEvaluations()).toBe(0);
    expect(mocks.mockRegisterRootComponent).not.toHaveBeenCalled();

    finishInitialization(true);
    await waitForBootstrap();
    await waitForBootstrap();
    expect(mocks.getAppFactoryEvaluations()).toBe(1);
    expect(mocks.mockRegisterRootComponent).toHaveBeenCalledTimes(1);
    expect(mocks.mockRegisterRootComponent).toHaveBeenCalledWith(mocks.mockAppComponent);
  });

  test('loads App and registers once after a readiness failure', async () => {
    let finishInitialization;
    const initialization = new Promise((resolve) => { finishInitialization = resolve; });
    const mocks = installBootstrapMocks(initialization);
    require('../../index');
    expect(mocks.getAppFactoryEvaluations()).toBe(0);
    finishInitialization(false);
    await waitForBootstrap();
    expect(mocks.getAppFactoryEvaluations()).toBe(1);
    expect(mocks.mockRegisterRootComponent).toHaveBeenCalledTimes(1);
  });

  test('loads App and registers once after rejected initialization without an unhandled rejection', async () => {
    let rejectInitialization;
    const initialization = new Promise((_resolve, reject) => { rejectInitialization = reject; });
    const mocks = installBootstrapMocks(initialization);
    require('../../index');
    expect(mocks.getAppFactoryEvaluations()).toBe(0);
    rejectInitialization(new Error('crypto initialization failed'));
    await waitForBootstrap();
    expect(mocks.getAppFactoryEvaluations()).toBe(1);
    expect(mocks.mockRegisterRootComponent).toHaveBeenCalledTimes(1);
  });

  test('continues startup after bounded timeout and ignores later completion', async () => {
    let finishInitialization;
    const initialization = new Promise((resolve) => { finishInitialization = resolve; });
    const mocks = installBootstrapMocks(initialization);
    require('../../index');
    expect(mocks.getAppFactoryEvaluations()).toBe(0);

    setTimeout(() => finishInitialization(false), 5);
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(mocks.getAppFactoryEvaluations()).toBe(1);
    expect(mocks.mockRegisterRootComponent).toHaveBeenCalledTimes(1);
    finishInitialization(true);
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(mocks.getAppFactoryEvaluations()).toBe(1);
    expect(mocks.mockRegisterRootComponent).toHaveBeenCalledTimes(1);
  });
  test('real adapter timeout releases App bootstrap and ignores a late native digest', async () => {
    jest.useFakeTimers();
    const previousCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    const partialCrypto = { marker: 'partial-runtime' };
    Object.defineProperty(globalThis, 'crypto', { configurable: true, enumerable: true, writable: true, value: partialCrypto });

    let finishDigest;
    const mockRegisterRootComponent = jest.fn();
    const mockAppComponent = jest.fn();
    let mockAppFactoryEvaluations = 0;
    jest.doMock('expo', () => ({ registerRootComponent: mockRegisterRootComponent }));
    jest.doMock('../../App', () => {
      mockAppFactoryEvaluations += 1;
      return { __esModule: true, default: mockAppComponent };
    });
    jest.doMock('expo-crypto', () => ({
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      getRandomValues: jest.fn((view) => { view.fill(0x5a); return view; }),
      digest: jest.fn(() => new Promise((resolve) => { finishDigest = resolve; })),
    }));

    try {
      const adapter = require('../../src/lib/cryptoRuntimeAdapter');
      require('../../index');
      await Promise.resolve();
      await Promise.resolve();
      expect(typeof finishDigest).toBe('function');
      expect(mockAppFactoryEvaluations).toBe(0);
      expect(mockRegisterRootComponent).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(adapter.CRYPTO_RUNTIME_INIT_TIMEOUT_MS);
      await Promise.resolve();
      await Promise.resolve();
      expect(mockAppFactoryEvaluations).toBe(1);
      expect(mockRegisterRootComponent).toHaveBeenCalledTimes(1);
      expect(adapter.isSecureCryptoRuntimeReady()).toBe(false);

      const sha256 = Uint8Array.from(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'.match(/../g),
        (byte) => parseInt(byte, 16)
      );
      finishDigest(sha256.buffer);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(globalThis.crypto).toBe(partialCrypto);
      expect(adapter.isSecureCryptoRuntimeReady()).toBe(false);
      expect(mockAppFactoryEvaluations).toBe(1);
      expect(mockRegisterRootComponent).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
      if (previousCryptoDescriptor) Object.defineProperty(globalThis, 'crypto', previousCryptoDescriptor);
      else Reflect.deleteProperty(globalThis, 'crypto');
    }
  }, 10000);
});
