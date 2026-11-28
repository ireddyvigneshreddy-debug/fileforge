import {
  PDFDocument,
  PDFDict,
  PDFArray,
  PDFName,
  PDFNumber,
  PDFHexString,
  PDFString,
  PDFRawStream,
  PDFRef,
  PDFWriter,
} from 'pdf-lib';

// PDF Standard Security Handler 32-byte padding string (ISO 32000-1 Section 7.6.3.3)
const PDF_PADDING = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

// Minimal RFC 1321 MD5 for PDF Standard Security Handler (WebCrypto does not expose MD5)
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
}

function md5(input: Uint8Array): Uint8Array {
  const origLen = input.length;
  const bitLen = origLen * 8;
  const paddedLen = (((origLen + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(input);
  buf[origLen] = 0x80;

  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, bitLen >>> 0, true);
  dv.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = dv.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      F = (F + A + MD5_K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const s = MD5_S[i];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, a0, true);
  outDv.setUint32(4, b0, true);
  outDv.setUint32(8, c0, true);
  outDv.setUint32(12, d0, true);
  return out;
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;

  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 0xff;
    const tmp = S[i];
    S[i] = S[j];
    S[j] = tmp;
  }

  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 0xff;
    j = (j + S[i]) & 0xff;
    const tmp = S[i];
    S[i] = S[j];
    S[j] = tmp;
    out[k] = data[k] ^ S[(S[i] + S[j]) & 0xff];
  }
  return out;
}

function padPassword(password: string): Uint8Array {
  const raw = new TextEncoder().encode(password);
  const padded = new Uint8Array(32);
  const copyLen = Math.min(32, raw.length);
  padded.set(raw.subarray(0, copyLen), 0);
  if (copyLen < 32) {
    padded.set(PDF_PADDING.subarray(0, 32 - copyLen), copyLen);
  }
  return padded;
}

function toHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function xorKey(key: Uint8Array, val: number): Uint8Array {
  const out = new Uint8Array(key.length);
  for (let i = 0; i < key.length; i++) {
    out[i] = key[i] ^ val;
  }
  return out;
}

function deriveObjectKey(fileKey: Uint8Array, ref: PDFRef): Uint8Array {
  const input = new Uint8Array(fileKey.length + 5);
  input.set(fileKey, 0);
  const objNum = ref.objectNumber;
  const genNum = ref.generationNumber;
  input[fileKey.length] = objNum & 0xff;
  input[fileKey.length + 1] = (objNum >> 8) & 0xff;
  input[fileKey.length + 2] = (objNum >> 16) & 0xff;
  input[fileKey.length + 3] = genNum & 0xff;
  input[fileKey.length + 4] = (genNum >> 8) & 0xff;
  return md5(input); // 16 bytes = min(16 + 5, 16)
}

function encryptStringsInObject(obj: unknown, objKey: Uint8Array): unknown {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    const rawBytes = obj.asBytes();
    const enc = rc4(objKey, rawBytes);
    return PDFHexString.of(toHex(enc));
  }
  if (obj instanceof PDFArray) {
    const len = obj.size();
    for (let i = 0; i < len; i++) {
      const child = obj.get(i);
      const replaced = encryptStringsInObject(child, objKey);
      if (replaced !== child) {
        obj.set(i, replaced as PDFHexString);
      }
    }
    return obj;
  }
  if (obj instanceof PDFDict) {
    for (const [key, val] of obj.entries()) {
      const replaced = encryptStringsInObject(val, objKey);
      if (replaced !== val) {
        obj.set(key, replaced as PDFHexString);
      }
    }
    return obj;
  }
  return obj;
}

/**
 * Encrypts a PDF with standard ISO 32000-1 RC4-128 (V=2, R=3) password security.
 * Output is a valid `.pdf` file natively supported by Chrome, Safari, Preview, Edge, Adobe Acrobat, and PDF.js.
 */
export async function encryptPdfStandard(
  pdfBytes: ArrayBuffer | Uint8Array,
  userPassword: string,
  options: {
    ownerPassword?: string;
    allowPrint?: boolean;
    allowCopy?: boolean;
  } = {}
): Promise<Uint8Array> {
  if (!userPassword) {
    throw new Error('Password cannot be empty.');
  }

  // First normalize PDF without Object Streams so every object is directly encryptable
  const preDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const plainBytes = await preDoc.save({
    useObjectStreams: false,
    addDefaultPage: false,
  });

  const pdf = await PDFDocument.load(plainBytes, { updateMetadata: false });
  // Ensure any internal caches are flushed before encrypting indirect objects
  await (pdf as unknown as { flush: () => Promise<void> }).flush();

  const id0 = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(id0);
  } else {
    for (let i = 0; i < 16; i++) id0[i] = Math.floor(Math.random() * 256);
  }

  const ownerPass = options.ownerPassword || `${userPassword}-owner-${toHex(id0.subarray(0, 4))}`;
  const paddedUser = padPassword(userPassword);
  const paddedOwner = padPassword(ownerPass);

  // Algorithm 3: Compute /O (32 bytes)
  let oHash = md5(paddedOwner);
  for (let i = 0; i < 50; i++) {
    oHash = md5(oHash);
  }
  let oValue: Uint8Array = new Uint8Array(paddedUser);
  for (let i = 0; i < 20; i++) {
    oValue = rc4(xorKey(oHash, i), oValue);
  }

  // Compute P permissions flag (signed 32-bit integer)
  // Base: -4 (0xFFFFFFFC) allows all; clear bit 3 (4) to disallow print, bit 5 (16) to disallow copy
  let perm = -4;
  if (options.allowPrint === false) perm &= ~0x0804; // bits 3 & 12
  if (options.allowCopy === false) perm &= ~0x0210; // bits 5 & 10

  const permBytes = new Uint8Array(4);
  new DataView(permBytes.buffer).setInt32(0, perm, true);

  // Algorithm 2: Compute 16-byte file encryption key
  const keyInput = new Uint8Array(32 + 32 + 4 + 16);
  keyInput.set(paddedUser, 0);
  keyInput.set(oValue, 32);
  keyInput.set(permBytes, 64);
  keyInput.set(id0, 68);
  let fileKey = md5(keyInput);
  for (let i = 0; i < 50; i++) {
    fileKey = md5(fileKey);
  }

  // Algorithm 5: Compute /U (32 bytes for R=3)
  const uInput = new Uint8Array(32 + 16);
  uInput.set(PDF_PADDING, 0);
  uInput.set(id0, 32);
  let uHash = md5(uInput);
  uHash = rc4(fileKey, uHash);
  for (let i = 1; i < 20; i++) {
    uHash = rc4(xorKey(fileKey, i), uHash);
  }
  const uValue = new Uint8Array(32);
  uValue.set(uHash, 0);

  // Encrypt all indirect objects before registering /Encrypt
  const indirectObjects = pdf.context.enumerateIndirectObjects();
  for (const [ref, obj] of indirectObjects) {
    const objKey = deriveObjectKey(fileKey, ref);
    if (obj instanceof PDFRawStream) {
      const encryptedStream = rc4(objKey, obj.contents);
      encryptStringsInObject(obj.dict, objKey);
      obj.dict.set(PDFName.of('Length'), PDFNumber.of(encryptedStream.length));
      const newStream = PDFRawStream.of(obj.dict, encryptedStream);
      pdf.context.assign(ref, newStream);
    } else {
      encryptStringsInObject(obj, objKey);
    }
  }

  // Register /Encrypt dictionary (unencrypted)
  const encryptDict = pdf.context.obj({
    Filter: PDFName.of('Standard'),
    V: PDFNumber.of(2),
    R: PDFNumber.of(3),
    Length: PDFNumber.of(128),
    P: PDFNumber.of(perm),
    O: PDFHexString.of(toHex(oValue)),
    U: PDFHexString.of(toHex(uValue)),
  });
  const encryptRef = pdf.context.register(encryptDict);
  pdf.context.trailerInfo.Encrypt = encryptRef;

  const idHex = PDFHexString.of(toHex(id0));
  const idArray = pdf.context.obj([idHex, idHex]);
  pdf.context.trailerInfo.ID = idArray;

  return await PDFWriter.forContext(pdf.context, 50).serializeToBuffer();
}

/**
 * Checks whether raw PDF bytes appear to contain a PDF /Encrypt dictionary.
 */
export function isPdfEncryptedBytes(bytes: Uint8Array): boolean {
  const sample = new TextDecoder('latin1').decode(
    bytes.length > 16384 ? bytes.subarray(bytes.length - 16384) : bytes
  );
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  return /\/Encrypt\s+\d+\s+\d+\s+R/.test(sample) || /\/Encrypt\s*<</.test(sample) || /\/Encrypt\s+\d+\s+\d+\s+R/.test(head);
}
