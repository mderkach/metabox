import { describe, expect, it } from 'vitest';

import { API_FAILURE, ApiError } from '@shared/api';

import { toDataplane } from '../model/Dataplane.adapter';
import { isDataplaneUnavailable } from '../model/Dataplane.availability';
import { DATAPLANE_FIXTURE } from './Dataplane.fixture';

describe('dataplane availability', () => {
  it('recognizes explicit unsupported runtime and older missing endpoints', () => {
    expect(
      isDataplaneUnavailable(
        new ApiError(API_FAILURE.Response, 'missing UCI', { status: 501, code: 'dataplane_unavailable' })
      )
    ).toBe(true);
    expect(isDataplaneUnavailable(new ApiError(API_FAILURE.Response, 'not found', { status: 404 }))).toBe(true);
  });

  it('keeps transient and unrelated failures retryable', () => {
    expect(
      isDataplaneUnavailable(
        new ApiError(API_FAILURE.Response, 'read failed', { status: 500, code: 'dataplane_read_failed' })
      )
    ).toBe(false);
    expect(
      isDataplaneUnavailable(new ApiError(API_FAILURE.Response, 'other unsupported operation', { status: 501 }))
    ).toBe(false);
    expect(
      isDataplaneUnavailable(
        new ApiError(API_FAILURE.Response, 'config missing', { status: 404, code: 'config_missing' })
      )
    ).toBe(false);
    expect(isDataplaneUnavailable(new Error('network'))).toBe(false);
  });

  it('preserves missing firewall observation separately from configured and observed states', () => {
    const dataplane = toDataplane({
      body: { ...DATAPLANE_FIXTURE, applied: false, applied_reason: 'nft_unavailable' },
      etag: 'revision',
    });
    expect(dataplane).toMatchObject({
      applied: false,
      appliedReason: 'nft_unavailable',
      etag: 'revision',
      model: { enabled: true },
    });
  });
});
