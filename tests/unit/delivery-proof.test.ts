import { describe, expect, it } from 'vitest';
import { AppError } from '@/lib/errors';
import { assertDeliveryProof, DEFAULT_DELIVERY_PROOF_POLICY } from '@/domain/delivery-proof';

describe('configurable delivery proof enforcement', () => {
  it('requires recipient name by default', () => {
    expect(() => assertDeliveryProof(DEFAULT_DELIVERY_PROOF_POLICY, {})).toThrowError(AppError);
  });
  it('rejects media unless enabled', () => {
    expect(() => assertDeliveryProof(DEFAULT_DELIVERY_PROOF_POLICY, { recipientName: 'A Customer', signatureData: 'data:image/png;base64,AAAA' })).toThrowError(/disabled/i);
  });
  it('enforces enabled required signature and note', () => {
    const policy = { ...DEFAULT_DELIVERY_PROOF_POLICY, noteRequired: true, signatureEnabled: true, signatureRequired: true };
    expect(() => assertDeliveryProof(policy, { recipientName: 'A Customer' })).toThrowError(/note/i);
    expect(() => assertDeliveryProof(policy, { recipientName: 'A Customer', note: 'Left at reception' })).toThrowError(/signature/i);
    expect(() => assertDeliveryProof(policy, { recipientName: 'A Customer', note: 'Left at reception', signatureData: 'data:image/png;base64,AAAA' })).not.toThrow();
  });
});
