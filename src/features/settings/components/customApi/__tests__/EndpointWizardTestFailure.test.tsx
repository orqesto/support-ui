/**
 * What a Test press says when OUR side fails (the save, or the test call itself), as opposed to
 * the admin's system. Same mocks and fixtures as EndpointWizard.test.tsx.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EndpointWizard } from '../EndpointWizard';
import type * as Svc from '@/features/custom-api';

type Connection = Svc.CustomApiConnection;

/**
 * ⛔ TYPED MOCKS, not `vi.fn()` with a spread of `unknown[]`. An untyped mock returns `any`, and
 * the spread hands `any` straight back to the caller — four `no-unsafe-return` errors, which is a
 * CI failure and not a style note. Typing them also means a test that calls one of these with the
 * wrong argument count fails at compile time rather than passing vacuously.
 */
const createEndpoint = vi.fn<(connectionId: number, input: unknown) => Promise<Connection>>();
const updateEndpoint =
  vi.fn<(connectionId: number, endpointId: number, input: unknown) => Promise<Connection>>();
const sendTest =
  vi.fn<
    (
      connectionId: number,
      endpointId: number,
      parameter?: string
    ) => Promise<Svc.EndpointTestResult>
  >();
const shapeSample =
  vi.fn<
    (connectionId: number, endpointId: number, sample: string) => Promise<Svc.EndpointTestResult>
  >();

vi.mock('@/features/custom-api/services/customApi.service', async () => {
  const actual = await vi.importActual<typeof Svc>(
    '@/features/custom-api/services/customApi.service'
  );
  return {
    ...actual,
    customApiService: {
      ...actual.customApiService,
      // The Cancel/unmount revert (H7) may remove a lookup a Test created; never over the network.
      removeEndpoint: () => Promise.resolve(),
      createEndpoint: (connectionId: number, input: unknown) => createEndpoint(connectionId, input),
      updateEndpoint: (connectionId: number, endpointId: number, input: unknown) =>
        updateEndpoint(connectionId, endpointId, input),
      sendTest: (connectionId: number, endpointId: number, parameter?: string) =>
        sendTest(connectionId, endpointId, parameter),
      shapeSample: (connectionId: number, endpointId: number, sample: string) =>
        shapeSample(connectionId, endpointId, sample),
    },
  };
});

/**
 * The availability cache the thread panel reads (F2, 2026-09-19). A spy rather than a real
 * QueryClient: what matters here is WHEN the form drops it — after a successful write, never
 * after a failed one. The hook itself is tested against a real client in its own file.
 */
const invalidate = vi.fn<() => void>();
vi.mock('@/features/custom-api/hooks/useCustomApiLookup', () => ({
  useInvalidateCustomApiAvailability: () => invalidate,
}));

const connection = (): Connection => ({
  id: 1,
  name: 'Militech',
  purpose: null,
  baseUrl: 'https://shop.example/index.php',
  enabled: true,
  authType: 'header',
  authHeaderName: 'X-Oc-Restadmin-Id',
  hasCredential: true,
  headers: {},
  timeoutMs: 10000,
  scopeMode: 'all',
  piiAcknowledgedBy: 7,
  piiAcknowledgedAt: '2026-09-19T10:00:00.000Z',
  departmentIds: [],
  endpoints: [],
  createdAt: '2026-09-19T10:00:00.000Z',
  updatedAt: '2026-09-19T10:00:00.000Z',
});

/**
 * The shape the API really returns when a lookup is created: the whole connection, with EVERY
 * field the contract declares.
 *
 * ⛔ Written out in full rather than cast past, because a fixture describing a row shape the API
 * cannot produce is what caused four defects in CA-3: the test and the code agreed with each
 * other and both disagreed with the vendor. TypeScript refused the short version, which is the
 * check working.
 */
const withNewEndpoint = (): Connection => ({
  ...connection(),
  endpoints: [
    {
      id: 99,
      connectionId: 1,
      label: "This customer's orders",
      path: '/rest/order',
      method: 'GET',
      parameterSource: 'manual',
      identityField: null,
      sourceEndpointId: null,
      sourceFieldPath: null,
      ownershipSourceEndpointId: null,
      noMatchHint: null,
      recordFormatPrefix: null,
      recordFormatLength: null,
      recordFormatCharset: null,
      headers: {},
      requestBodyTemplate: null,
      fieldPaths: [],
      resultShape: 'many',
      rowCap: 25,
      surface: 'both',
      // L2: every endpoint that predates categories has none, which stays valid.
      category: null,
      // L2 P2: no vocabulary yet, which every lookup that predates it has.
      statusLabels: {},
      seenStatuses: [],
      enabled: true,
      effectivelyEnabled: true,
      chainBroken: false,
      hasResponseSkeleton: false,
      skeletonSource: null,
      dataPath: null,
      templateKey: null,
      createdAt: '2026-09-19T10:00:00.000Z',
      updatedAt: '2026-09-19T10:00:00.000Z',
    },
  ],
});

const REAL_PATHS = [
  'order_id',
  'name',
  'status',
  'date_added',
  'products[].name',
  'total',
  'currency_code',
];

const noop = () => {};

const fill = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText(/What should agents call this/i), "Customer's orders");
  await user.type(screen.getByLabelText(/Address in your system/i), '/rest/order');
};

beforeEach(() => {
  createEndpoint.mockReset().mockResolvedValue(withNewEndpoint());
  updateEndpoint.mockReset().mockResolvedValue(withNewEndpoint());
  sendTest.mockReset().mockResolvedValue({ outcome: { status: 'ok' }, paths: REAL_PATHS });
  shapeSample.mockReset().mockResolvedValue({ outcome: { status: 'ok' }, paths: REAL_PATHS });
  invalidate.mockReset();
});

/**
 * Staging, 2026-12-16: the first Test on a new lookup said "Could not reach your system" for a
 * vendor that answered fine; the second press created the lookup (POST 201) and tested OK. A
 * vendor that cannot be reached never throws here — the backend answers 200 with a `failed`
 * outcome — so a press that throws failed on OUR side, and the text must say which half.
 */
describe('⛔ a failure of our own request never blames the admin’s system', () => {
  /** Shaped the way the api-client interceptor delivers a 5xx: masked message, status, body. */
  const serverError = (status: number) =>
    Object.assign(new Error('A server error occurred. Please try again later.'), {
      status,
      data: { error: 'Internal server error' },
    });

  it('a create that fails says the lookup was not saved, and the next press creates it', async () => {
    createEndpoint.mockRejectedValueOnce(serverError(500));
    const user = userEvent.setup();
    render(<EndpointWizard connection={connection()} onClose={noop} onSaved={noop} />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Test' }));

    expect(
      await screen.findByText(/Could not save this lookup, so it was not tested/)
    ).toBeInTheDocument();
    // RED: the old fallback named the vendor for a failure of our own save.
    expect(screen.queryByText(/Could not reach your system/)).toBeNull();
    expect(sendTest).not.toHaveBeenCalled();

    // The second press is the create again (nothing was saved), and then the test.
    await user.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(sendTest).toHaveBeenCalledTimes(1));
    expect(createEndpoint).toHaveBeenCalledTimes(2);
    expect(updateEndpoint).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText(/Could not save this lookup/)).toBeNull());
  });

  it('a test call that fails on our side says the test did not finish, and the next press does not create again', async () => {
    sendTest.mockRejectedValueOnce(serverError(502));
    const user = userEvent.setup();
    render(<EndpointWizard connection={connection()} onClose={noop} onSaved={noop} />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Test' }));

    expect(
      await screen.findByText('The test did not finish because Odly did not answer. Try again.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Could not reach your system/)).toBeNull();

    // The lookup exists now: the next press updates it, never a second create.
    await user.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(sendTest).toHaveBeenCalledTimes(2));
    expect(createEndpoint).toHaveBeenCalledTimes(1);
    expect(updateEndpoint).toHaveBeenCalledTimes(1);
  });

  it('a 4xx still shows the server’s own sentence', async () => {
    createEndpoint.mockRejectedValueOnce(
      Object.assign(new Error('Lookup not found'), {
        status: 404,
        data: { error: 'Lookup not found' },
      })
    );
    const user = userEvent.setup();
    render(<EndpointWizard connection={connection()} onClose={noop} onSaved={noop} />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('Lookup not found')).toBeInTheDocument();
  });

  it('a 404 from the SAVE before a paste is the lookup’s, not a missing paste route', async () => {
    updateEndpoint.mockRejectedValueOnce(
      Object.assign(new Error('Lookup not found'), {
        status: 404,
        data: { error: 'Lookup not found' },
      })
    );
    const user = userEvent.setup();
    render(<EndpointWizard connection={connection()} onClose={noop} onSaved={noop} />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Test' }));
    await waitFor(() => expect(sendTest).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: /paste a response instead/i }));
    await user.type(screen.getByLabelText(/Paste what your system returns/i), '{{"a":1}');
    await user.click(screen.getByRole('button', { name: 'Use this' }));
    expect(await screen.findByText('Lookup not found')).toBeInTheDocument();
    expect(screen.queryByText(/Pasting a response is not available/)).toBeNull();
    expect(shapeSample).not.toHaveBeenCalled();
  });
});
