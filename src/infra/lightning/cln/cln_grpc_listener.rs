use std::sync::Arc;

use async_trait::async_trait;
use tonic::transport::Channel;
use tracing::{trace, warn};

use super::{
    cln::{
        listchainmoves_chainmoves::ListchainmovesChainmovesPrimaryTag,
        listchainmoves_request::ListchainmovesIndex,
        listinvoices_invoices::ListinvoicesInvoicesStatus,
        listinvoices_request::ListinvoicesIndex,
        node_client::NodeClient,
        wait_request::{WaitIndexname, WaitSubsystem},
        ListchainmovesRequest, ListinvoicesRequest, WaitRequest,
    },
    cln_grpc_client::{ClnClientConfig, ClnGrpcClient},
};
use crate::{
    application::{composition::AppServices, errors::LightningError},
    domains::{
        bitcoin::{BitcoinWallet, OnchainSyncCursor},
        event::OnchainWithdrawalEvent,
    },
    infra::lightning::EventsListener,
};

pub struct ClnGrpcListener {
    client: NodeClient<Channel>,
    services: Arc<AppServices>,
    wallet: Arc<dyn BitcoinWallet>,
}

impl ClnGrpcListener {
    pub async fn new(
        config: ClnClientConfig,
        services: Arc<AppServices>,
        wallet: Arc<dyn BitcoinWallet>,
    ) -> Result<Self, LightningError> {
        let client = ClnGrpcClient::connect(&config).await?;

        Ok(Self {
            client,
            services,
            wallet,
        })
    }

    async fn listen_invoices(&self) -> Result<(), LightningError> {
        let mut next_index = 1_u64;

        loop {
            trace!(next_index, "Waiting for invoice update...");

            let response = self
                .client
                .clone()
                .wait(WaitRequest {
                    subsystem: WaitSubsystem::Invoices as i32,
                    indexname: WaitIndexname::Updated as i32,
                    nextvalue: next_index,
                })
                .await
                .map_err(|e| LightningError::Listener(e.to_string()))?
                .into_inner();

            let updated_index = response
                .updated
                .ok_or_else(|| LightningError::Listener("Invoice wait response missing updated index".into()))?;

            // `wait` is only a wake-up: its index can jump and its invoice
            // details are optional. Replay every update from our own cursor.
            let response = self
                .client
                .clone()
                .list_invoices(ListinvoicesRequest {
                    index: Some(ListinvoicesIndex::Updated as i32),
                    start: Some(next_index),
                    limit: Some(100),
                    ..Default::default()
                })
                .await
                .map_err(|e| LightningError::Listener(e.to_string()))?
                .into_inner();

            let mut processed_index: Option<u64> = None;
            for invoice in response.invoices {
                let index = invoice
                    .updated_index
                    .ok_or_else(|| LightningError::Listener("Listed invoice update missing updated index".into()))?;
                if invoice.status() == ListinvoicesInvoicesStatus::Paid {
                    self.services
                        .event
                        .invoice_paid(invoice.try_into()?)
                        .await
                        .map_err(|err| LightningError::EventProcessing(err.to_string()))?;
                }
                processed_index = Some(processed_index.map_or(index, |previous| previous.max(index)));
            }

            // A full page must not skip to the wait tip. Only an empty page
            // can advance over updates whose invoices have since been deleted.
            next_index = processed_index.unwrap_or(updated_index).saturating_add(1);
        }
    }

    async fn listen_sendpays(&self) -> Result<(), LightningError> {
        let mut next_index = 0_u64;

        loop {
            trace!(next_index, "Waiting for new sendpay update...");

            let response = self
                .client
                .clone()
                .wait(WaitRequest {
                    subsystem: WaitSubsystem::Sendpays as i32,
                    indexname: WaitIndexname::Updated as i32,
                    nextvalue: next_index,
                })
                .await
                .map_err(|e| LightningError::Listener(e.to_string()))?
                .into_inner();

            if let Some(sendpays) = response.sendpays {
                let Some(payment_hash_bytes) = sendpays.payment_hash.clone() else {
                    warn!("Sendpay update missing payment hash");
                    continue;
                };

                let payment_hash = hex::encode(&payment_hash_bytes);
                // A sendpay update describes one attempt. Read the aggregate
                // payment status before settling or releasing its reservation.
                self.services
                    .payment
                    .sync_one(payment_hash)
                    .await
                    .map_err(|err| LightningError::EventProcessing(err.to_string()))?;
            }

            if let Some(index) = response.updated {
                next_index = index.saturating_add(1);
            }
        }
    }

    async fn listen_chainmoves(&self) -> Result<(), LightningError> {
        let mut next_index = self
            .services
            .system
            .get_onchain_cursor()
            .await
            .map_err(|e| LightningError::Listener(e.to_string()))?
            .map(|c| match c {
                OnchainSyncCursor::CreatedIndex(index) => index,
                _ => 0,
            })
            .unwrap_or(0);

        loop {
            trace!(next_index, "Waiting for new chainmove...");

            let response = self
                .client
                .clone()
                .wait(WaitRequest {
                    subsystem: WaitSubsystem::Chainmoves as i32,
                    indexname: WaitIndexname::Created as i32,
                    nextvalue: next_index,
                })
                .await
                .map_err(|e| LightningError::Listener(e.to_string()))?
                .into_inner();

            if response.created.is_none() {
                warn!("Chainmoves wait response missing created index");
                continue;
            }

            // Replay from the persisted cursor, not the tip `wait` returned: listing from the tip
            // would skip chainmoves between the cursor and the tip.
            let max_index = self.handle_chainmoves(next_index).await?;
            next_index = max_index.saturating_add(1);
            self.services
                .system
                .set_onchain_cursor(OnchainSyncCursor::CreatedIndex(next_index))
                .await
                .map_err(|e| LightningError::Listener(e.to_string()))?;
        }
    }

    async fn handle_chainmoves(&self, start_index: u64) -> Result<u64, LightningError> {
        let mut client = self.client.clone();

        let response = client
            .list_chain_moves(ListchainmovesRequest {
                index: Some(ListchainmovesIndex::Created as i32),
                start: Some(start_index),
                limit: None,
            })
            .await
            .map_err(|e| LightningError::Listener(e.message().to_string()))?
            .into_inner();

        let mut max_index = start_index;

        for chainmove in response.chainmoves {
            max_index = max_index.max(chainmove.created_index);

            let primary_tag = chainmove.primary_tag();
            let account_id = chainmove.account_id.as_str();

            let outpoint = chainmove
                .utxo
                .as_ref()
                .map(|utxo| (hex::encode(&utxo.txid), utxo.outnum));

            match (primary_tag, account_id) {
                (ListchainmovesChainmovesPrimaryTag::Deposit, "wallet") => {
                    let Some((txid, outnum)) = outpoint.clone() else {
                        warn!("Deposit chainmove missing outpoint");
                        continue;
                    };

                    // Prefer the bounded unspent set; only on a miss fall back to the unbounded
                    // spent-inclusive query, since a replayed deposit's UTXO may already be spent.
                    let resolved = match self.wallet.get_output(&txid, Some(outnum), None, false).await {
                        Ok(None) => self.wallet.get_output(&txid, Some(outnum), None, true).await,
                        other => other,
                    };
                    let output = match resolved {
                        Ok(Some(output)) => output,
                        Ok(None) => {
                            trace!(%txid, outnum, "Output not found in wallet, skipping chainmove");
                            continue;
                        }
                        Err(err) => return Err(LightningError::Listener(err.to_string())),
                    };

                    // Propagate write failures so the cursor isn't advanced past a deposit we
                    // failed to credit; the supervisor reconnects and reprocesses idempotently.
                    self.services
                        .event
                        .onchain_deposit(output.into())
                        .await
                        .map_err(|e| LightningError::EventProcessing(e.to_string()))?;
                }
                (ListchainmovesChainmovesPrimaryTag::Withdrawal, "wallet") => {
                    let Some(spending_txid) = chainmove.spending_txid else {
                        warn!("Withdrawal chainmove missing spending_txid");
                        continue;
                    };

                    let event = OnchainWithdrawalEvent {
                        txid: hex::encode(spending_txid),
                        block_height: Some(chainmove.blockheight),
                    };

                    self.services
                        .event
                        .onchain_withdrawal(event)
                        .await
                        .map_err(|e| LightningError::EventProcessing(e.to_string()))?;
                }
                _ => {}
            }
        }

        if max_index > start_index {
            trace!(start_index, max_index, "Processed chainmoves batch");
        }

        Ok(max_index)
    }
}

#[async_trait]
impl EventsListener for ClnGrpcListener {
    async fn listen(&self) -> Result<(), LightningError> {
        tokio::try_join!(self.listen_invoices(), self.listen_sendpays(), self.listen_chainmoves())?;
        Ok(())
    }
}
