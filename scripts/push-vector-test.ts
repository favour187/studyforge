/**
 * RFC 8291 Appendix A — the official Web Push encryption test vector.
 * Proves src/lib/web-push.ts is byte-exact before any phone depends on it.
 *
 * Run:  npx tsx scripts/push-vector-test.ts
 */
import { deriveEncryptKeys, encryptPayload, vapidHeaders, bytesToB64url } from "../src/lib/web-push";

const W = (s: string) => s.replace(/\s+/g, "");
const b = (s: string) => new Uint8Array(Buffer.from(W(s), "base64url"));

let failures = 0;
function eq(name: string, got: string, want: string) {
  const pass = got === want;
  if (!pass) failures++;
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${pass ? "" : `\n  got:  ${got}\n  want: ${want}`}`);
}

async function main() {
  const uaPublic = b(
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  );
  const asPublic = b(
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  );
  const auth = b("BTBZMqHH6r4Tts7J_aSIgg");
  const salt = b("DGv6ra1nlYgDCS1FRnbzlw");
  const plaintext = "When I grow up, I want to be a watermelon";

  // Import the RFC's sender private key: JWK needs x,y (from the raw public
  // point) plus d.
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: Buffer.from(asPublic.slice(1, 33)).toString("base64url"),
    y: Buffer.from(asPublic.slice(33, 65)).toString("base64url"),
    d: W("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
  };
  const asPrivate = await crypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);

  // 1. ECDH shared secret
  const uaPubKey = await crypto.subtle.importKey("raw", uaPublic as unknown as ArrayBuffer, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaPubKey }, asPrivate, 256));
  eq("ecdh_secret", bytesToB64url(ecdh), "kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs");

  // 2. CEK + nonce derivation stages
  const { cek, nonce } = await deriveEncryptKeys(ecdh, uaPublic, asPublic, auth, salt);
  eq("IKM->CEK", bytesToB64url(cek), "oIhVW04MRdy2XN9CiKLxTg");
  eq("NONCE", bytesToB64url(nonce), "4h_95klXJ5E_qnoN");

  // 3. The full aes128gcm body (§5 prints b64 of the WHOLE body — 192 chars)
  const uaPublicB64 = bytesToB64url(uaPublic);
  const authB64 = bytesToB64url(auth);
  const { body } = await encryptPayload(plaintext, uaPublicB64, authB64, {
    salt,
    asPrivateKey: asPrivate,
    asPublic,
  });
  eq(
    "body matches RFC §5 example",
    bytesToB64url(body),
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  );
  // Appendix A prints the ciphertext alone (own b64 alignment) — same bytes
  eq(
    "ciphertext matches RFC Appendix A",
    bytesToB64url(body.slice(86)),
    "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
  );

  // 4. VAPID: sign a JWT with a fresh key, verify the signature + claims
  const vapid = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const vPub = new Uint8Array(await crypto.subtle.exportKey("raw", vapid.publicKey));
  const vJwk = await crypto.subtle.exportKey("jwk", vapid.privateKey);
  const keys = {
    publicKeyB64url: bytesToB64url(vPub),
    privateKeyJwkB64url: bytesToB64url(enc2(JSON.stringify(vJwk))),
    subject: "mailto:support@studyforge.xyz",
  };
  const headers = await vapidHeaders("https://fcm.googleapis.com/fcm/send/abc123", keys);
  const t = /vapid t=([^,]+), k=(\S+)/.exec(headers.Authorization ?? "");
  if (!t) {
    console.log("FAIL vapid header format", headers.Authorization);
    failures++;
  } else {
    eq("vapid k = public key", t[2], keys.publicKeyB64url);
    const [h, p, sig] = t[1].split(".");
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    eq("vapid aud", claims.aud, "https://fcm.googleapis.com");
    eq("vapid sub", claims.sub, "mailto:support@studyforge.xyz");
    const vKey = await crypto.subtle.importKey(
      "raw",
      vPub as unknown as ArrayBuffer,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      vKey,
      new Uint8Array(Buffer.from(sig, "base64url")) as unknown as ArrayBuffer,
      enc2(`${h}.${p}`) as unknown as ArrayBuffer,
    );
    eq("vapid signature verifies", String(valid), "true");
  }

  console.log(failures ? `\n${failures} FAILURE(S)` : "\nRFC 8291 + RFC 8292 vectors: all pass");
  process.exit(failures ? 1 : 0);
}

function enc2(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
