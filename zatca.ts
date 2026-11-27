/**
 * Generates a standard ZATCA (Saudi E-Invoicing Phase 1) TLV Base64 QR code payload.
 * Tags:
 * 1: Seller Name
 * 2: VAT Registration Number
 * 3: Timestamp (ISO-8601)
 * 4: Invoice Total (with VAT)
 * 5: VAT Total
 */
function encodeTlvField(tag: number, value: string): Uint8Array {
  const encoder = new TextEncoder();
  const valueBytes = encoder.encode(value);
  // TLV length byte supports up to 255 bytes per field
  const length = Math.min(valueBytes.length, 255);
  const result = new Uint8Array(2 + length);
  result[0] = tag;
  result[1] = length;
  result.set(valueBytes.subarray(0, length), 2);
  return result;
}

export function generateZatcaQrBase64(params: {
  sellerName: string;
  vatNumber: string;
  timestamp: string;
  totalWithVat: number;
  vatTotal: number;
}): string {
  const fields = [
    encodeTlvField(1, params.sellerName || 'سوبر ماركت'),
    encodeTlvField(2, params.vatNumber || '300000000000003'),
    encodeTlvField(3, params.timestamp),
    encodeTlvField(4, params.totalWithVat.toFixed(2)),
    encodeTlvField(5, params.vatTotal.toFixed(2)),
  ];

  const totalLen = fields.reduce((acc, chunk) => acc + chunk.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const field of fields) {
    merged.set(field, offset);
    offset += field.length;
  }

  // Convert Uint8Array to base64 safely in both browser and Node.js
  let binary = '';
  for (let i = 0; i < merged.length; i++) {
    binary += String.fromCharCode(merged[i]);
  }
  return btoa(binary);
}
