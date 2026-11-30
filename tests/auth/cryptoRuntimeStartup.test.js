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
});