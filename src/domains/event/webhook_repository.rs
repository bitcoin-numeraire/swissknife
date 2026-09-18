use async_trait::async_trait;
use chrono::{DateTime, Utc};
use uuid::Uuid;

use crate::application::errors::DatabaseError;

use super::{
    ClaimedWebhookDelivery, NewWebhookSubscription, StoredWebhookSubscription, UpdateWebhookSubscriptionRequest,
    WebhookDelivery, WebhookDeliveryDetails, WebhookDeliveryFilter, WebhookPayload, WebhookSubscriptionFilter,
};

#[cfg_attr(test, mockall::automock)]
#[async_trait]
pub trait WebhookRepository: Send + Sync {
    async fn insert(&self, subscription: NewWebhookSubscription) -> Result<StoredWebhookSubscription, DatabaseError>;
    async fn find(&self, id: Uuid) -> Result<Option<StoredWebhookSubscription>, DatabaseError>;
    async fn find_many(
        &self,
        filter: WebhookSubscriptionFilter,
    ) -> Result<Vec<StoredWebhookSubscription>, DatabaseError>;
    async fn find_owned(
        &self,
        account_id: Uuid,
        wallet_id: Uuid,
        id: Uuid,
    ) -> Result<Option<StoredWebhookSubscription>, DatabaseError>;
    async fn update(
        &self,
        id: Uuid,
        request: UpdateWebhookSubscriptionRequest,
    ) -> Result<StoredWebhookSubscription, DatabaseError>;
    async fn rotate_secret(&self, id: Uuid, signing_secret: String) -> Result<u64, DatabaseError>;
    async fn delete(&self, id: Uuid) -> Result<u64, DatabaseError>;
    async fn list_deliveries(
        &self,
        subscription_id: Uuid,
        filter: WebhookDeliveryFilter,
    ) -> Result<Vec<WebhookDelivery>, DatabaseError>;
    async fn find_delivery(
        &self,
        subscription_id: Uuid,
        id: Uuid,
    ) -> Result<Option<WebhookDeliveryDetails>, DatabaseError>;
    async fn enqueue_test(
        &self,
        subscription_id: Uuid,
        payload: WebhookPayload,
    ) -> Result<WebhookDelivery, DatabaseError>;
    async fn retry_delivery(&self, subscription_id: Uuid, id: Uuid) -> Result<bool, DatabaseError>;

    /// Fan matching durable events into delivery rows and atomically advance each subscription cursor.
    async fn prepare_deliveries(&self, batch_size: u64) -> Result<u64, DatabaseError>;
    /// Claim due delivery rows with a lease so multiple workers do not send the same attempt concurrently.
    async fn claim_due(
        &self,
        now: DateTime<Utc>,
        locked_until: DateTime<Utc>,
        limit: u64,
    ) -> Result<Vec<ClaimedWebhookDelivery>, DatabaseError>;
    /// Apply an attempt outcome only if the caller still owns the claimed lease.
    async fn mark_delivered(
        &self,
        id: Uuid,
        lease_expires_at: DateTime<Utc>,
        response_status: u16,
    ) -> Result<(), DatabaseError>;
    async fn mark_failed(
        &self,
        id: Uuid,
        lease_expires_at: DateTime<Utc>,
        response_status: Option<u16>,
        error: String,
        next_attempt_at: DateTime<Utc>,
        exhausted: bool,
    ) -> Result<(), DatabaseError>;
}
