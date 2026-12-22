import tls from 'node:tls';

export const name = 'classic-tls';

// The Electron 44 / Node 24 TLS stack in the DSH Host offers the post-quantum
// hybrid X25519MLKEM768 by default. Some filtering networks reset TLS
// connections carrying that larger key share. Restrict the DSH Host to
// well-established classical groups while leaving TLS 1.3, cipher suites, SNI,
// and certificate verification unchanged.
const CLASSICAL_GROUPS = 'X25519:P-256:P-384';

export function apply(ctx) {
  const previous = tls.DEFAULT_ECDH_CURVE;
  ctx.effect(() => {
    tls.DEFAULT_ECDH_CURVE = CLASSICAL_GROUPS;
    return () => {
      if (tls.DEFAULT_ECDH_CURVE === CLASSICAL_GROUPS) {
        tls.DEFAULT_ECDH_CURVE = previous;
      }
    };
  });
}
