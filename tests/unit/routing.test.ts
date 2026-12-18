import { describe, expect, it } from 'vitest';
import { receiptStatus } from '@/domain/routing';

describe('manifest leg receipt routing', () => {
  it('records intermediate stops as transit-hub receipts', () => {
    expect(receiptStatus('destination-branch', 'transit-hub')).toBe('received_at_transit_hub');
  });
  it('records the final leg as destination-branch receipt', () => {
    expect(receiptStatus('destination-branch', 'destination-branch')).toBe('received_at_destination_branch');
  });
});
