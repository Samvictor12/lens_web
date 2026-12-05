import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '@prisma/client';

const mockRequest = vi.fn();

vi.mock('../../services/api.js', () => ({
  default: {
    request: mockRequest,
  },
}));

const { apiClient, extractApiErrorMessage } = await import('../../services/apiClient.js');
const { createSaleOrder } = await import('../../services/saleOrder.js');
const { errorHandler, APIError, isKnownAppError } = await import('../middleware/errorHandler.js');

describe('Frontend API error propagation', () => {
  beforeEach(() => {
    mockRequest.mockReset();
  });

  it('preserves exact backend message (e.g. credit limit exceeded) in createSaleOrder', async () => {
    const backendMsg = 'Credit limit exceeded. Limit: ₹5000, Current exposure: ₹4500.00, New SO amount: ₹1000.00';
    mockRequest.mockRejectedValue({
      response: {
        status: 400,
        data: {
          status: 'error',
          code: 'CREDIT_LIMIT_EXCEEDED',
          message: backendMsg,
        },
      },
    });

    await expect(createSaleOrder({ customerId: 1 })).rejects.toMatchObject({
      message: backendMsg,
      code: 'CREDIT_LIMIT_EXCEEDED',
      status: 400,
    });
  });

  it('combines DTO validation errors array into readable message', async () => {
    mockRequest.mockRejectedValue({
      response: {
        status: 400,
        data: {
          success: false,
          message: 'Validation failed',
          errors: [
            { field: 'customerRefNo', message: 'Customer Ref No is required' },
            { field: 'rightAxis', message: 'Right eye Axis is required' },
          ],
        },
      },
    });

    await expect(apiClient('post', '/sale-orders', { data: {} })).rejects.toMatchObject({
      message: 'Validation failed: Customer Ref No is required; rightAxis: Right eye Axis is required',
      status: 400,
    });
  });

  it('extracts Zod validation details cleanly', () => {
    const msg = extractApiErrorMessage({
      status: 'error',
      code: 'VALIDATION_ERROR',
      message: 'Invalid request data.',
      details: [{ field: 'quantity', message: 'Expected number, received string' }],
    });
    expect(msg).toBe('Invalid request data.: quantity: Expected number, received string');
  });

  it('normalizes network errors without response into an Error object', async () => {
    mockRequest.mockRejectedValue(new Error('Network Error'));

    await expect(createSaleOrder({ customerId: 1 })).rejects.toThrow('Network Error');
  });
});

describe('Backend errorHandler & isKnownAppError', () => {
  it('formats Prisma P2002 with duplicate target field names', () => {
    const err = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '5.0.0',
      meta: { target: ['orderNo'] },
    });
    expect(isKnownAppError(err)).toBe(true);

    let statusCode;
    let body;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };

    errorHandler(err, {}, res, () => {});
    expect(statusCode).toBe(409);
    expect(body.message).toBe('A record with this orderNo already exists.');
  });

  it('recognizes APIError in isKnownAppError and returns exact message', () => {
    const err = new APIError('Credit limit exceeded', 400, 'CREDIT_LIMIT_EXCEEDED');
    expect(isKnownAppError(err)).toBe(true);

    let statusCode;
    let body;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };

    errorHandler(err, {}, res, () => {});
    expect(statusCode).toBe(400);
    expect(body.message).toBe('Credit limit exceeded');
    expect(body.code).toBe('CREDIT_LIMIT_EXCEEDED');
  });
});
