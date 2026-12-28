import { SESSION_BINDING_HEADER } from '@bidplace/contracts';

// A successful simulated identity response obeys the same header contract as HTTP.
// This fixed UUID is synthetic and never used by the real-session browser scenarios.
export const mockSessionHeaders = {
  [SESSION_BINDING_HEADER]: '99999999-9999-4999-8999-999999999999',
  'Access-Control-Expose-Headers': SESSION_BINDING_HEADER,
};
