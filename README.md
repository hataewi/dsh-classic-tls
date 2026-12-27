# dsh-classic-tls

A small host plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) that makes the DSH Host use classical TLS key-exchange groups. It works around networks that reset connections carrying Node's default post-quantum hybrid handshake.

## Symptoms

Use this plugin only if a provider or subscription that works in another client fails **inside DSH** with transport errors such as:

```text
Retried model request (1/5) ...
Failure reason: Connection error.: read ECONNRESET
This turn failed: Connection error.: read ECONNRESET
```

Typical signs:

- The provider or subscription and its credentials work in another client or on another network.
- Official DeepSeek may work while a third-party API gateway (for example AiTunnel) or the OpenCode Go subscription provided by the OpenCode platform keeps resetting.
- Small requests or session-title generation can succeed, while a full agent turn with tools repeatedly fails.
- Each attempt stalls for roughly 19 seconds and then ends with `read ECONNRESET`.

It does **not** fix authentication errors, quota/rate limits, invalid model names, or ordinary service outages.

## What causes this

The DSH Host runs on Electron `44.11.5` with Node `24.22.3` (checked on DSH `0.3.0-rc.4` and `0.4.0-rc.1`). Its default TLS stack advertises the post-quantum hybrid group `X25519MLKEM768` and sends it as the TLS key share by default. Some network paths drop, stall, or reset connections using that larger handshake. This has already been documented for other clients on Russian ISP networks, for example in [OpenCode PR #64572](https://github.com/anomalyco/opencode/pull/64572).

When a full DSH request is sent with that default handshake on an affected connection, the request often fails after about 19 seconds with `read ECONNRESET`. A long stream can also be reset after roughly 70 seconds. Changing the endpoint URL, credentials, model name, prompt size, or retry count does not fix it.

The plugin changes one process-wide Node TLS default in the DSH Host:

```js
tls.DEFAULT_ECDH_CURVE = 'X25519:P-256:P-384';
```

Future Host TLS connections then advertise classical groups instead of `X25519MLKEM768`. In testing, the same captured DSH request body that repeatedly failed with Node's default was accepted by both affected services — AiTunnel and the OpenCode Go subscription — after this change, including on cold prompts with no server-side prompt cache.

## Should you install it?

DSH users on unaffected networks do not need it. The DSH default is appropriate there and has stronger protection against future quantum attacks on recorded traffic.

Consider it if:

- you are on a network that interferes with post-quantum TLS (observed on some Russian ISP/DPI networks and plausible behind other restrictive middleboxes or TLS-inspecting proxies);
- DSH shows the symptoms above while the provider or subscription works in another client;
- switching networks makes DSH work.

The plugin does not change provider or subscription settings or credentials. It cannot fix service-side failures that also occur in other clients on the same network.

## Requirements

- DeepSeek Harness with `engines.dsh` matching `^0.3.0-rc.4 || ^0.4.0-rc.1` (DSH 0.3.0-rc.4 and 0.4.0-rc.1 or later within those minor releases). Tested on DSH Desktop `0.3.0-rc.4` and `0.4.0-rc.1` on Windows.
- The code only uses Node's built-in `node:tls` API and can run wherever the DSH Host runs.
- This is a Host plugin. It affects TLS connections made by the DSH Host process that use Node's default TLS curve. It does not change other applications, browser connections, or spawned shell commands.

## Install from a local clone

```sh
git clone https://github.com/hataewi/dsh-classic-tls.git
```

Then:

1. Open DSH and go to **Plugins**.
2. Choose **Add plugin** and select the cloned `dsh-classic-tls` directory. The repository root is the plugin package.
3. Make sure **Classical TLS compatibility** is enabled.
4. Fully quit DSH (including the tray/background process) and start it again. An already-running DSH Host may not reload its TLS default reliably.
5. Open a new session and use the affected provider or subscription. If it completes without repeated `ECONNRESET` retries, the workaround is active.

The plugin is installed as a local dependency of the DSH profile. Keep the cloned folder in place after installation.

## How it works

```js
import tls from 'node:tls';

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
```

The setting is process-wide in the Host. It leaves TLS 1.3, cipher suites, SNI, and certificate verification enabled. It only removes the post-quantum hybrid key share from the default group list.

## Security trade-off

`X25519`, `P-256`, and `P-384` are classical elliptic-curve groups and remain strong against current attacks. Removing `X25519MLKEM768` does mean that traffic recorded today loses the hybrid post-quantum protection that Node enables by default. Use the workaround only while your network requires it, and disable it when the network path is fixed.

## Uninstall

In **Plugins**, disable or remove **Classical TLS compatibility**. After a restart, new Host TLS connections use Node's default groups again.

Closing DSH and starting it normally without any custom launcher is sufficient; this plugin does not require environment variables or command-line flags.

## Notes for reproducing/research

The diagnosis was made by capturing the exact DSH request context (system prompt, user/runtime messages, and tool definitions) and replaying the same payload through `pi-ai` with a custom `undici` Agent versus Node's default fetch:

- default fetch: TLS key share `X25519MLKEM768 (4588)`; repeated `Connection error.: read ECONNRESET` about 19 seconds after sending;
- with `ecdhCurve: 'X25519:P-256:P-384'` or `tls.DEFAULT_ECDH_CURVE = 'X25519:P-256:P-384'`: HTTP 200 and a normal streamed response from both AiTunnel and the OpenCode Go subscription.

Related: [OpenCode PR #64572 — fall back to the classical TLS handshake on networks that drop the post-quantum one](https://github.com/anomalyco/opencode/pull/64572).

## Коротко по-русски

Плагин помогает, если DSH на некоторых сетях (в частности, у части российских интернет-провайдеров) получает `Connection error.: read ECONNRESET` при работе через API AiTunnel или по подписке OpenCode Go от платформы OpenCode, хотя в других клиентах всё работает. DSH использует Node 24 с постквантовым TLS-рукопожатием `X25519MLKEM768`, которое такая сеть может сбрасывать. Плагин оставляет классические группы `X25519`, `P-256`, `P-384`; TLS 1.3 и проверка сертификатов продолжают работать.

Плагин совместим с DSH Desktop `0.3.0-rc.4` и `0.4.0-rc.1`. Установите его из локальной копии репозитория через **Plugins → Add plugin**, включите и полностью перезапустите DSH. Если у вас нет таких обрывов, плагин не нужен. Он снижает постквантовую защиту записанного трафика, поэтому это обход для совместимости, а не постоянная настройка для всех.

## License

[MIT](LICENSE)
