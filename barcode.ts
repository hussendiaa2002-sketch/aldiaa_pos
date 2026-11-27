// EAN-13 digit encoding tables
const L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];

const G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];

const R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];

const FIRST_DIGIT_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

export function computeEan13CheckDigit(first12: string): string {
  const digits = first12.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = Number(digits[i]);
    sum += i % 2 === 0 ? d : d * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

export function generateRandomEan13(): string {
  // Prefix 628 is GS1 Saudi Arabia / retail standard prefix
  let base = '628';
  for (let i = 0; i < 9; i++) {
    base += Math.floor(Math.random() * 10).toString();
  }
  return base + computeEan13CheckDigit(base);
}

/**
 * Produces a binary bar pattern ('1' = black bar, '0' = space) for EAN-13
 * or fallback deterministic stripe pattern for non-13-digit codes.
 */
export function encodeBarcodePattern(code: string): string {
  const digits = code.replace(/\D/g, '');
  if (digits.length === 13) {
    const first = Number(digits[0]);
    const parity = FIRST_DIGIT_PARITY[first];
    let bits = '101'; // Start guard
    for (let i = 1; i <= 6; i++) {
      const d = Number(digits[i]);
      bits += parity[i - 1] === 'L' ? L_CODES[d] : G_CODES[d];
    }
    bits += '01010'; // Center guard
    for (let i = 7; i <= 12; i++) {
      const d = Number(digits[i]);
      bits += R_CODES[d];
    }
    bits += '101'; // End guard
    return bits;
  }

  // Fallback Code-like deterministic bar encoding for custom SKUs/short barcodes
  let bits = '1010';
  for (let i = 0; i < code.length; i++) {
    const charCode = code.charCodeAt(i);
    const bin = (charCode % 64).toString(2).padStart(6, '0');
    bits += '1' + bin + '0';
  }
  bits += '101';
  return bits;
}
