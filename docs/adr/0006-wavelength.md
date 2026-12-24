# 0006. Use waved as an optional wallet provider

**Status** Experimental on public signet and testnet3 with
[Wavelength v0.3.0](https://github.com/lightninglabs/wavelength/releases/tag/v0.3.0).

## Wallet ownership

Run waved alongside SwissKnife. Use its built-in lwwallet with the public
[network presets](https://github.com/lightninglabs/wavelength/blob/v0.3.0/docs/signet.md).
Esplora provides chain data. The daemon manages Bitcoin keys and Ark funds
under one recovery seed. SwissKnife needs neither a BDK wallet nor a second
seed. A hosted instance still controls one provider wallet shared by its
accounts. The SwissKnife database records who owns each balance.

Back up the SwissKnife database and the waved data directory separately.
Keep the seed, optional seed passphrase and wallet unlock password safe.
[Seed recovery](https://github.com/lightninglabs/wavelength/blob/v0.3.0/docs/seed_restore_recovery.md)
cannot reconstruct the SwissKnife ledger or every outstanding payment.
Leave optional Ark channels off during this pilot.

## Transport and scope

Initialize and unlock the daemon separately. Set `ln_provider = "wavelength"`,
`invoice_expiry = "provider"` and configure the TLS endpoint, trust anchor
and macaroon under `[wavelength_config]`. Use a server leaf certificate
with CA=false and a matching DNS name or IP. The default self-signed CA
certificate can fail standard Rust TLS endpoint checks. Keep verification
enabled and restrict access to the macaroon.

The standalone `wavelength-client` crate generates tonic bindings from
the published wallet and swap protobufs. It handles authenticated RPCs.
SwissKnife owns fee authorization, proof validation, reconciliation and
accounting. No embedded daemon or additional SDK is required. Tests wrap
checksum-pinned public Linux binaries for both amd64 and arm64. A published
image would simplify installation if it includes the wallet and swap RPCs.

Use whole-satoshi BOLT11 invoices with a signed amount. The daemon selects
receive expiry. SwissKnife uses the invoice ID as the request ID. The RPC
supports lookup by that ID after restart. Operator credit requires opt-in.
Top-ups and channel payment quotes are rejected. Ambiguous sends retain
their reservation while SwissKnife reconciles them.

## Remaining gaps

- LNURL receive needs a signed description hash and a way to verify internally
  paid invoices. The current receive RPC cannot supply those semantics or a
  custom expiry. Ordinary invoice cancellation also remains unavailable.
- Treat a boarding deposit as pending until funds are spendable. Track the
  credited amount, fees, outpoint and any reversal against a specific wallet.
  A boarding address alone cannot satisfy the deposit contract.
- A cooperative leave is asynchronous. The public batch exit API accepts
  selected VTXOs and can report partial results. SwissKnife needs a recoverable
  amount-based withdrawal with an enforced fee bound, final transaction and
  confirmation tracking. The current on-chain send path does not provide
  those guarantees. Keep on-chain operations disabled with this provider.

Revisit the default only after funded replay, external Lightning, recovery
and on-chain accounting pass. See [the compatibility checklist](https://github.com/bitcoin-numeraire/swissknife/issues/392).
