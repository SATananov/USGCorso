test('keeps one Supabase client and the global flow implicit while Google Auth is disabled', () => {
  jest.resetModules();
  const createClient = jest.fn(() => ({ auth: {} }));
  jest.doMock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {} }));
  jest.doMock('@supabase/supabase-js', () => ({ createClient }));
  jest.doMock('react-native-url-polyfill/auto', () => ({}));
  jest.doMock('../../src/auth/googleAuth', () => ({ GOOGLE_AUTH_ENABLED: false }));

  const { supabase, SUPABASE_AUTH_FLOW_TYPE } = require('../../src/lib/supabase');
  expect(SUPABASE_AUTH_FLOW_TYPE).toBe('implicit');
  expect(createClient).toHaveBeenCalledTimes(1);
  expect(createClient.mock.calls[0][2].auth.flowType).toBe('implicit');
  expect(supabase).toBeTruthy();
});