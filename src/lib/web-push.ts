/**
 * Web Push (RFC 8030 delivery, RFC 8291 encryption, RFC 8292 VAPID).
 *
 * Phone notifications without any third-party service: the browser's push
 * service accepts an encrypted blob we produce ourselves with WebCrypto,
 * so this runs identically in Cloudflare Workers and Node. Byte-exact
 * correctness is proven against the official RFC 8291 Appendix A test
 * vector — see scripts/push-vector-test.ts.
 *
 * Why hand-rolled: node-only libs (web-push) don't run on Workers, and we
 * keep the whole stack Cloudflare-only. The RFCs are small and stable.
 */
const enc = new TextEncoder();

function b64urlToBytes(s: string): Uint8Array {
  const normalized = s.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
  const bin = atob(normalized);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key as unknown as ArrayBuffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data as unknown as ArrayBuffer));
}

/**
 * RFC 8291 §3.4 — CEK + nonce derivation, written out as raw HMAC steps.
 * Exported so the official test vector can verify every stage.
 */
export async function deriveEncryptKeys(
  ecdhSecret: Uint8Array,
  uaPublic: Uint8Array,
  asPublic: Uint8Array,
  authSecret: Uint8Array,
  salt: Uint8Array,
): Promise<{ cek: Uint8Array; nonce: Uint8Array }> {
  // Combine the ECDH secret with the auth secret (HKDF, "WebPush: info")
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode("WebPush: info"), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  // RFC 8188 extract with the header salt, then the two expands
  const prk = await hmac(salt, ikm);
  const cekInfo = concat(enc.encode("Content-Encoding: aes128gcm"), new Uint8Array([0]), new Uint8Array([1]));
  const cek = (await hmac(prk, cekInfo)).slice(0, 16);
  const nonceInfo = concat(enc.encode("Content-Encoding: nonce"), new Uint8Array([0]), new Uint8Array([1]));
  const nonce = (await hmac(prk, nonceInfo)).slice(0, 12);
  return { cek, nonce };
}

async function importEcdhPublic(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as unknown as ArrayBuffer, { name: "ECDH", namedCurve: "P-256" }, false, []);
}

export type EncryptedPush = { body: Uint8Array; asPublic: Uint8Array };

/**
 * Encrypt one push payload for a subscription's keys (aes128gcm, RFC 8291).
 * `inject` allows fixed keys so the RFC test vector can pin the output.
 */
export async function encryptPayload(
  payload: string,
  uaPublicKeyB64url: string,
  authSecretB64url: string,
  inject?: { salt?: Uint8Array; asPrivateKey?: CryptoKey; asPublic?: Uint8Array },
): Promise<EncryptedPush> {
  if (payload.length > 3000) throw new Error("push_payload_too_large");
  const uaPublic = b64urlToBytes(uaPublicKeyB64url);
  const auth = b64urlToBytes(authSecretB64url);
  const salt = inject?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  let asPrivate = inject?.asPrivateKey;
  let asPublic = inject?.asPublic;
  if (!asPrivate || !asPublic) {
    const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    asPrivate = kp.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  }
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: await importEcdhPublic(uaPublic) }, asPrivate, 256),
  );
  const { cek, nonce } = await deriveEncryptKeys(ecdhSecret, uaPublic, asPublic, auth, salt);
  const cekKey = await crypto.subtle.importKey("raw", cek as unknown as ArrayBuffer, { name: "AES-GCM", length: 128 }, false, ["encrypt"]);
  // RFC 8291 §4: single record, plaintext + 0x02 padding delimiter, then AES-GCM
  const plaintext = concat(enc.encode(payload), new Uint8Array([2]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as unknown as ArrayBuffer, tagLength: 128 }, cekKey, plaintext as unknown as ArrayBuffer),
  );
  // aes128gcm binary header: salt(16) || rs(4, big-endian) || idlen(1) || as_public(65)
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  const header = concat(salt, rs, new Uint8Array([asPublic.length]), asPublic);
  return { body: concat(header, ciphertext), asPublic };
}

export type VapidKeys = {
  /** base64url of the 65-byte raw P-256 public key (goes to browsers). */
  publicKeyB64url: string;
  /** base64url of the private-key JWK JSON — a Worker secret. */
  privateKeyJwkB64url: string;
  /** contact, e.g. mailto:support@studyforge.xyz */
  subject: string;
};

async function importVapidPrivate(jwkB64url: string): Promise<CryptoKey> {
  const jwk = JSON.parse(new TextDecoder().decode(b64urlToBytes(jwkB64url))) as JsonWebKey;
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** RFC 8292 — the VAPID Authorization header for one endpoint (ES256 JWT). */
export async function vapidHeaders(endpoint: string, keys: VapidKeys): Promise<Record<string, string>> {
  const priv = await importVapidPrivate(keys.privateKeyJwkB64url);
  const head = bytesToB64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64url(
    enc.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: keys.subject,
      }),
    ),
  );
  const unsigned = `${head}.${claims}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, enc.encode(unsigned)));
  return { Authorization: `vapid t=${unsigned}.${bytesToB64url(sig)}, k=${keys.publicKeyB64url}` };
}

export type PushSendResult = { ok: boolean; gone: boolean; status: number };

/** POST one encrypted push message to the browser's push service. */
export async function sendWebPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: Record<string, unknown>,
  keys: VapidKeys,
): Promise<PushSendResult> {
  const { body } = await encryptPayload(JSON.stringify(payload), sub.p256dh, sub.auth);
  const headers = await vapidHeaders(sub.endpoint, keys);
  headers["TTL"] = "86400";
  headers["Content-Encoding"] = "aes128gcm";
  headers["Content-Type"] = "application/octet-stream";
  headers["Urgency"] = "normal";
  try {
    const res = await fetch(sub.endpoint, { method: "POST", headers, body: body as unknown as BodyInit });
    // 200/201 = accepted for delivery; 404/410 = subscription is dead
    return { ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410, status: res.status };
  } catch {
    return { ok: false, gone: false, status: 0 };
  }
}
