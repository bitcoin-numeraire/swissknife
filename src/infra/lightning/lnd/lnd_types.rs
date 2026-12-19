use base64::{prelude::BASE64_STANDARD, Engine};
use chrono::{TimeZone, Utc};
use lightning_invoice::Bolt11Invoice;
use serde::{Deserialize, Serialize};
use serde_with::{serde_as, DisplayFromStr};
use std::collections::HashMap;

use super::lnrpc;
use crate::application::errors::LightningError;
use crate::domains::{
    bitcoin::{BtcTransaction, BtcTransactionOutput},
    event::LnInvoicePaidEvent,
    payment::LnPayment,
};
use std::str::FromStr;

use crate::{
    application::composition::Ledger,
    domains::{
        invoice::{Invoice, InvoiceStatus},
        payment::Payment,
    },
};

#[derive(Debug, Serialize, Default)]
pub struct InvoiceRequest {
    pub memo: String,
    pub expiry: u64,
    pub value_msat: u64,
    pub description_hash: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r_preimage: Option<String>,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct AddInvoiceResponse {
    pub payment_request: String,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct InvoiceResponse {
    pub payment_request: String,
    pub r_hash: String,
    pub state: String,
    #[serde_as(as = "DisplayFromStr")]
    pub amt_paid_msat: u64,
    #[serde_as(as = "DisplayFromStr")]
    pub settle_date: i64,
    #[serde(default)]
    is_amp: bool,
    #[serde(default)]
    htlcs: Vec<InvoiceHtlc>,
}

#[serde_as]
#[derive(Debug, Deserialize)]
struct InvoiceHtlc {
    state: String,
    #[serde_as(as = "DisplayFromStr")]
    amt_msat: u64,
}

// Since LND 0.22, even a settled invoice's aggregate can include pending
// duplicates. Only AMP retains the aggregate's release-time semantics.
fn settled_amount_msat(mut amounts: impl Iterator<Item = u64>) -> Result<u64, LightningError> {
    amounts
        .try_fold(0u64, u64::checked_add)
        .filter(|total| *total > 0)
        .ok_or_else(|| LightningError::Invoice("Invalid or missing settled HTLC amount".into()))
}

impl lnrpc::Invoice {
    pub(super) fn settled_amount_msat(&self) -> Result<u64, LightningError> {
        if self.is_amp {
            return settled_amount_msat(u64::try_from(self.amt_paid_msat).into_iter());
        }
        settled_amount_msat(
            self.htlcs
                .iter()
                .filter(|htlc| htlc.state() == lnrpc::InvoiceHtlcState::Settled)
                .map(|htlc| htlc.amt_msat),
        )
    }
}

impl InvoiceResponse {
    fn settled_amount_msat(&self) -> Result<u64, LightningError> {
        if self.is_amp {
            return settled_amount_msat(std::iter::once(self.amt_paid_msat));
        }
        settled_amount_msat(
            self.htlcs
                .iter()
                .filter(|htlc| htlc.state == "SETTLED")
                .map(|htlc| htlc.amt_msat),
        )
    }
}

#[derive(Debug, Serialize)]
pub struct PayRequest {
    pub payment_request: String,
    pub fee_limit_msat: u64,
    pub amt_msat: Option<u64>,
    pub timeout_seconds: u32,
    pub no_inflight_updates: bool,
}

#[derive(Debug, Serialize)]
pub struct RouteFeeRequest {
    pub dest: String,
    pub amt_sat: String,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct RouteFeeResponse {
    #[serde_as(as = "DisplayFromStr")]
    pub routing_fee_msat: u64,
}

#[derive(Debug, Deserialize)]
pub struct StreamTrackPaymentResponse {
    pub result: Option<TrackPaymentResponse>,
    pub error: Option<ErrorResponse>,
}

#[derive(Debug, Serialize)]
pub struct CancelInvoiceRequest {
    pub payment_hash: String,
}

#[derive(Debug, Deserialize)]
pub struct CancelInvoiceResponse {}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct TrackPaymentResponse {
    pub payment_hash: String,
    pub payment_preimage: String,
    #[serde_as(as = "Option<DisplayFromStr>")]
    pub value_msat: Option<u64>,
    #[serde_as(as = "Option<DisplayFromStr>")]
    pub fee_msat: Option<u64>,
    #[serde_as(as = "Option<DisplayFromStr>")]
    pub creation_time_ns: Option<i64>,
    #[serde_as(as = "Option<DisplayFromStr>")]
    pub payment_time_ns: Option<i64>,
    pub status: String,
    #[serde(default)]
    pub failure_reason: String,
}

#[derive(Deserialize)]
pub struct StreamPayResponse {
    pub result: Option<PayResponse>,
    pub error: Option<ErrorResponse>,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct PayResponse {
    pub payment_preimage: String,
    pub payment_hash: String,
    #[serde_as(as = "DisplayFromStr")]
    pub value_msat: u64,
    #[serde_as(as = "DisplayFromStr")]
    pub creation_time_ns: i64,
    #[serde_as(as = "DisplayFromStr")]
    pub fee_msat: u64,
    pub status: String,
    pub failure_reason: String,
}

#[derive(Debug, Deserialize)]
pub struct DeleteCanceledInvoiceResponse {}

#[derive(Debug, Deserialize)]
pub struct GetinfoResponse {
    pub chains: Option<Vec<Chain>>,
}

#[derive(Debug, Deserialize)]
pub struct Chain {
    pub network: Option<String>,
}

impl From<PayResponse> for Payment {
    fn from(val: PayResponse) -> Self {
        Payment {
            ledger: Ledger::Lightning,
            amount_msat: val.value_msat,
            fee_msat: Some(val.fee_msat),
            payment_time: Some(Utc.timestamp_nanos(val.creation_time_ns)),
            lightning: Some(LnPayment {
                payment_hash: val.payment_hash,
                payment_preimage: Some(val.payment_preimage),
                ..Default::default()
            }),
            ..Default::default()
        }
    }
}

impl From<AddInvoiceResponse> for Invoice {
    fn from(val: AddInvoiceResponse) -> Self {
        crate::infra::lightning::types::invoice_from_bolt11(
            Bolt11Invoice::from_str(&val.payment_request).expect("should be valid BOLT11"),
        )
    }
}

impl TryFrom<InvoiceResponse> for Invoice {
    type Error = LightningError;

    fn try_from(val: InvoiceResponse) -> Result<Self, Self::Error> {
        let bolt11 =
            Bolt11Invoice::from_str(&val.payment_request).map_err(|e| LightningError::Invoice(e.to_string()))?;
        let mut invoice: Invoice = crate::infra::lightning::types::invoice_from_bolt11(bolt11);

        match val.state.as_str() {
            "SETTLED" => {
                invoice.status = InvoiceStatus::Settled;
                invoice.payment_time = Some(Utc.timestamp_opt(val.settle_date, 0).unwrap());
                invoice.amount_received_msat = Some(val.settled_amount_msat()?);
            }
            "OPEN" | "ACCEPTED" | "PENDING_SETTLE" => {
                invoice.status = InvoiceStatus::Pending;
            }
            "CANCELED" => {
                invoice.status = InvoiceStatus::Expired;
            }
            _ => {}
        };

        Ok(invoice)
    }
}

impl TryFrom<InvoiceResponse> for LnInvoicePaidEvent {
    type Error = LightningError;

    fn try_from(val: InvoiceResponse) -> Result<Self, Self::Error> {
        Ok(LnInvoicePaidEvent {
            payment_hash: hex_from_base64(&val.r_hash),
            amount_received_msat: val.settled_amount_msat()?,
            fee_msat: 0,
            payment_time: Utc.timestamp_opt(val.settle_date, 0).unwrap(),
        })
    }
}

fn hex_from_base64(s: &str) -> String {
    hex::encode(BASE64_STANDARD.decode(s).expect("should be valid base64"))
}

#[derive(Debug, Deserialize)]
pub struct ErrorResponse {
    pub message: String,
}

#[derive(Debug, Deserialize)]
pub struct NewAddressResponse {
    pub address: String,
}

#[derive(Debug, Serialize, Default)]
pub struct FundPsbtRequest {
    pub raw: TxTemplate,
    pub sat_per_vbyte: Option<u32>,
    pub min_confs: u32,
    pub spend_unconfirmed: bool,
    pub target_conf: Option<u32>,
}

#[derive(Debug, Serialize, Default)]
pub struct TxTemplate {
    pub outputs: HashMap<String, u64>,
}

#[derive(Debug, Deserialize)]
pub struct FundPsbtResponse {
    pub funded_psbt: String,
    #[serde(default)]
    pub locked_utxos: Vec<UtxoLease>,
}

#[serde_as]
#[derive(Debug, Serialize)]
pub struct FinalizePsbtRequest {
    pub funded_psbt: String,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct FinalizePsbtResponse {
    pub raw_final_tx: String,
}

#[serde_as]
#[derive(Debug, Serialize)]
pub struct PublishTransactionRequest {
    pub tx_hex: String,
}

#[derive(Debug, Deserialize)]
pub struct PublishTransactionResponse {
    #[serde(default)]
    pub publish_error: String,
}

#[derive(Debug, Serialize)]
pub struct ReleaseOutputRequest {
    pub id: String,
    pub outpoint: OutPoint,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
pub struct ReleaseOutputResponse {
    pub status: String,
}

#[derive(Debug, Deserialize)]
pub struct UtxoLease {
    pub id: String,
    pub outpoint: OutPoint,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct OutPoint {
    pub txid_str: Option<String>,
    pub output_index: Option<i64>,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct TransactionResponse {
    pub tx_hash: String,
    pub block_height: u32,
    pub output_details: Vec<OutputDetailResponse>,
    #[serde(default)]
    pub previous_outpoints: Vec<PreviousOutpointResponse>,
}

#[derive(Debug, Deserialize)]
pub struct GetTransactionsResponse {
    pub transactions: Vec<TransactionResponse>,
}

#[serde_as]
#[derive(Debug, Deserialize)]
pub struct OutputDetailResponse {
    #[serde_as(as = "DisplayFromStr")]
    pub output_index: u32,
    #[serde_as(as = "DisplayFromStr")]
    pub amount: u64,
    pub address: String,
    pub is_our_address: bool,
}

#[derive(Debug, Deserialize)]
pub struct PreviousOutpointResponse {
    pub is_our_output: bool,
}

impl From<TransactionResponse> for BtcTransaction {
    fn from(val: TransactionResponse) -> Self {
        let is_outgoing = val.previous_outpoints.iter().any(|o| o.is_our_output);

        let outputs = val
            .output_details
            .into_iter()
            .map(|detail| BtcTransactionOutput {
                output_index: detail.output_index,
                address: detail.address,
                amount_sat: detail.amount,
                is_ours: detail.is_our_address,
            })
            .collect();

        BtcTransaction {
            txid: val.tx_hash,
            block_height: Some(val.block_height),
            outputs,
            is_outgoing,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bitcoin::{
        hashes::Hash,
        secp256k1::{Secp256k1, SecretKey},
    };
    use lightning_invoice::{Currency, InvoiceBuilder, PaymentSecret};
    use serde_json::json;

    fn rest_invoice(state: &str) -> InvoiceResponse {
        let key = SecretKey::from_slice(&[1; 32]).unwrap();
        let bolt11 = InvoiceBuilder::new(Currency::Regtest)
            .description("LND settlement".to_string())
            .payment_hash(bitcoin::hashes::sha256::Hash::from_byte_array([42; 32]))
            .payment_secret(PaymentSecret([43; 32]))
            .duration_since_epoch(std::time::Duration::from_secs(1_791_000_000))
            .min_final_cltv_expiry_delta(18)
            .amount_milli_satoshis(1_000)
            .build_signed(|hash| Secp256k1::new().sign_ecdsa_recoverable(hash, &key))
            .unwrap();

        serde_json::from_value(json!({
            "payment_request": bolt11.to_string(),
            "r_hash": BASE64_STANDARD.encode([42; 32]),
            "state": state,
            "settle_date": "1791000001",
            "amt_paid_msat": "2200",
            "htlcs": [
                {"state": "SETTLED", "amt_msat": "500"},
                {"state": "SETTLED", "amt_msat": "600"},
                {"state": "PENDING_SETTLE", "amt_msat": "1100"},
                {"state": "FAILED", "amt_msat": "1100"}
            ]
        }))
        .unwrap()
    }

    #[test]
    fn pending_settlement_is_not_a_paid_invoice() {
        let invoice = Invoice::try_from(rest_invoice("PENDING_SETTLE")).unwrap();
        assert_eq!(invoice.status, InvoiceStatus::Pending);
        assert_eq!(invoice.amount_received_msat, None);
        assert_eq!(invoice.payment_time, None);
    }

    #[test]
    fn rest_lookup_and_subscription_count_only_finalized_parts() {
        let invoice = Invoice::try_from(rest_invoice("SETTLED")).unwrap();
        let event = LnInvoicePaidEvent::try_from(rest_invoice("SETTLED")).unwrap();
        assert_eq!(invoice.amount_received_msat, Some(1_100));
        assert_eq!(event.amount_received_msat, 1_100);
    }

    #[test]
    fn grpc_ignores_pending_duplicates_and_rejects_missing_or_overflowing_totals() {
        use lnrpc::{InvoiceHtlc, InvoiceHtlcState};
        let part = |state: InvoiceHtlcState, amt_msat| InvoiceHtlc {
            state: state.into(),
            amt_msat,
            ..Default::default()
        };
        let mut invoice = lnrpc::Invoice {
            state: lnrpc::invoice::InvoiceState::Settled.into(),
            amt_paid_msat: 2_200,
            htlcs: vec![
                part(InvoiceHtlcState::PendingSettle, 1_100),
                part(InvoiceHtlcState::Failed, 1_100),
            ],
            ..Default::default()
        };
        assert!(invoice.settled_amount_msat().is_err());
        invoice.htlcs.push(part(InvoiceHtlcState::Settled, 1_100));
        assert_eq!(invoice.settled_amount_msat().unwrap(), 1_100);
        invoice.htlcs.push(part(InvoiceHtlcState::Settled, u64::MAX));
        assert!(invoice.settled_amount_msat().is_err());
    }
}
