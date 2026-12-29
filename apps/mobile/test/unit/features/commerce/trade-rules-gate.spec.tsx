/** @vitest-environment jsdom */
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { useTradeRulesGate } from '../../../../src/features/commerce/use-trade-rules-gate';
import { authKeys, advanceAuthEpoch } from '../../../../src/lib/query-cache';
import { waitFor } from '../../../../src/testing/dom';
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const state = vi.hoisted(() => ({
  get: vi.fn(),
  accept: vi.fn(),
  accepted: vi.fn(),
  refresh: vi.fn(),
  version: null as string | null,
}));
vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'buyer', acceptedRulesVersion: state.version },
    refreshSession: state.refresh,
  }),
}));
vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({
    auth: { getRules: state.get, acceptRules: state.accept },
  }),
}));
vi.mock('../../../../src/components/ui', () => ({
  AppDialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <section>{children}</section> : null,
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  PrimaryButton: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled: boolean;
  }) => (
    <button onClick={onPress} disabled={disabled}>
      {label}
    </button>
  ),
  SecondaryButton: ({
    label,
    onPress,
  }: {
    label: string;
    onPress: () => void;
  }) => <button onClick={onPress}>{label}</button>,
}));
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
function Frame() {
  const gate = useTradeRulesGate(true, () => {}, state.accepted);
  return <>{gate.proof ? 'available' : gate.dialog}</>;
}
async function boot(version = 'new') {
  client.setQueryData(authKeys.session, { id: 'buyer' });
  state.get.mockResolvedValue({
    rules: {
      version,
      text: 'Published proof text',
      owner: 'Owner',
      contact: 'Contact',
    },
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Frame />
      </QueryClientProvider>,
    ),
  );
}
afterEach(() => {
  act(() => root.unmount());
  client.clear();
  host.remove();
  vi.clearAllMocks();
  state.version = null;
});
it('shows revised terms and does not create consent from reading; only explicit acceptance releases the form', async () => {
  state.version = 'old';
  state.accept.mockResolvedValue({ user: { id: 'buyer' } });
  await boot();
  await waitFor(() =>
    expect(host.textContent).toContain('Published proof text'),
  );
  expect(state.accept).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain('available');
  act(() => host.querySelector('button')!.click());
  await waitFor(() => expect(host.textContent).toContain('available'));
  expect(state.accept).toHaveBeenCalledWith({ rulesVersion: 'new' });
  expect(state.accepted).toHaveBeenCalledTimes(1);
});
it('a response returning after the user switched sessions cannot unlock a form', async () => {
  let finish: (value: unknown) => void = () => {};
  state.accept.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await boot();
  await waitFor(() => expect(host.querySelector('button')).not.toBeNull());
  act(() => host.querySelector('button')!.click());
  await waitFor(() => expect(state.accept).toHaveBeenCalledTimes(1));
  await act(async () => {
    advanceAuthEpoch(client);
    finish({ user: { id: 'buyer' } });
  });
  expect(state.accepted).not.toHaveBeenCalled();
  expect(state.refresh).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain('available');
});
