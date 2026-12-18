import { AppError } from '@/lib/errors';
export type DeliveryProofPolicy = { recipientNameRequired: boolean; noteRequired: boolean; signatureEnabled: boolean; signatureRequired: boolean; photoEnabled: boolean; photoRequired: boolean };
export const DEFAULT_DELIVERY_PROOF_POLICY: DeliveryProofPolicy = { recipientNameRequired: true, noteRequired: false, signatureEnabled: false, signatureRequired: false, photoEnabled: false, photoRequired: false };
const imageData = new RegExp('^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$');
export function assertDeliveryProof(policy: DeliveryProofPolicy, proof: { recipientName?: string; note?: string; signatureData?: string; photoData?: string }) {
  if (policy.recipientNameRequired && !proof.recipientName?.trim()) throw new AppError('RECIPIENT_REQUIRED', 'Recipient name is required by delivery proof policy', 422);
  if (policy.noteRequired && !proof.note?.trim()) throw new AppError('DELIVERY_NOTE_REQUIRED', 'Delivery note is required by policy', 422);
  if (proof.signatureData && !policy.signatureEnabled) throw new AppError('SIGNATURE_DISABLED', 'Signature capture is disabled', 422);
  if (proof.photoData && !policy.photoEnabled) throw new AppError('PHOTO_DISABLED', 'Photo proof is disabled', 422);
  if (policy.signatureRequired && !proof.signatureData) throw new AppError('SIGNATURE_REQUIRED', 'Signature is required by proof policy', 422);
  if (policy.photoRequired && !proof.photoData) throw new AppError('PHOTO_REQUIRED', 'Photo is required by proof policy', 422);
  if (proof.signatureData && !imageData.test(proof.signatureData)) throw new AppError('SIGNATURE_INVALID', 'Signature must be a PNG or JPEG data image', 422);
  if (proof.photoData && !imageData.test(proof.photoData)) throw new AppError('PHOTO_INVALID', 'Photo must be a PNG or JPEG data image', 422);
}
