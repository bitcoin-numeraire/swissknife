use async_trait::async_trait;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::Utc;
use reqwest::Url;
use tracing::{debug, info, trace, warn};
use uuid::Uuid;

use crate::application::{
    composition::AppStore,
    errors::{ApplicationError, DataError, DatabaseError},
};

use super::{
    ClaimedWebhookDelivery, ClientEventType, CreateWebhookSubscriptionRequest, CreatedWebhookSubscription,
    NewWebhookSubscription, RotateWebhookSecretResponse, UpdateWebhookSubscriptionRequest, WebhookDelivery,
    WebhookDeliveryDetails, WebhookDeliveryFailure, WebhookDeliveryFilter, WebhookPayload, WebhookSubscription,
    WebhookSubscriptionFilter, WebhookUseCases, MAX_WEBHOOK_ATTEMPTS,
};

const LEASE_SECONDS: i64 = 60;
const PREPARE_BATCH_SIZE: u64 = 100;
const DELIVERY_BATCH_SIZE: u64 = 20;
const MAX_ERROR_LENGTH: usize = 2_000;
const DELIVERY_HISTORY_LIMIT: u64 = 100;
const DUPLICATE_URL_MESSAGE: &str = "A webhook already exists for this URL.";

pub struct WebhookService {
    store: AppStore,
}

impl WebhookService {
    pub fn new(store: AppStore) -> Self {
        Self { store }
    }

    fn generate_secret() -> String {
        let bytes: [u8; 32] = rand::random();
        URL_SAFE_NO_PAD.encode(bytes)
    }

    fn map_write_error(error: DatabaseError) -> ApplicationError {
        match error {
            DatabaseError::Conflict(_) => DataError::Conflict(DUPLICATE_URL_MESSAGE.to_string()).into(),
            error => error.into(),
        }
    }

    pub(crate) fn validate_url(url: &str) -> Result<(), DataError> {
        let parsed =
            Url::parse(url).map_err(|_| DataError::Validation("Webhook URL must be a valid HTTPS URL.".to_string()))?;
        if parsed.scheme() != "https" || parsed.host_str().is_none() {
            return Err(DataError::Validation(
                "Webhook URL must use HTTPS and include a host.".to_string(),
            ));
        }
        if !parsed.username().is_empty() || parsed.password().is_some() || parsed.fragment().is_some() {
            return Err(DataError::Validation(
                "Webhook URL cannot include credentials or a fragment.".to_string(),
            ));
        }

        Ok(())
    }

    fn validate_event_types(event_types: Vec<ClientEventType>) -> Result<Vec<ClientEventType>, DataError> {
        if event_types.is_empty() {
            return Err(DataError::Validation(
                "At least one webhook event type is required.".to_string(),
            ));
        }

        let mut unique = Vec::with_capacity(event_types.len());
        for event_type in event_types {
            if !unique.contains(&event_type) {
                unique.push(event_type);
            }
        }
        Ok(unique)
    }
}

#[async_trait]
impl WebhookUseCases for WebhookService {
    async fn claim_deliveries(&self) -> Result<Vec<ClaimedWebhookDelivery>, ApplicationError> {
        let prepared = self.store.webhook.prepare_deliveries(PREPARE_BATCH_SIZE).await?;
        let now = Utc::now();
        let deliveries = self
            .store
            .webhook
            .claim_due(now, now + chrono::Duration::seconds(LEASE_SECONDS), DELIVERY_BATCH_SIZE)
            .await?;
        debug!(
            prepared,
            claimed = deliveries.len(),
            "Processing durable webhook deliveries"
        );
        Ok(deliveries)
    }

    async fn record_delivery(
        &self,
        delivery: &ClaimedWebhookDelivery,
        result: Result<u16, WebhookDeliveryFailure>,
    ) -> Result<(), ApplicationError> {
        match result {
            Ok(status) => {
                self.store
                    .webhook
                    .mark_delivered(delivery.id, delivery.lease_expires_at, status)
                    .await?
            }
            Err(failure) => {
                let attempt = delivery.attempt_count + 1;
                let exhausted = failure.permanent || attempt >= MAX_WEBHOOK_ATTEMPTS;
                self.store
                    .webhook
                    .mark_failed(
                        delivery.id,
                        delivery.lease_expires_at,
                        failure.status,
                        truncate_error(failure.message),
                        Utc::now() + retry_delay(delivery.attempt_count),
                        exhausted,
                    )
                    .await?;
                if exhausted {
                    warn!(delivery_id = %delivery.id, subscription_id = %delivery.subscription_id, attempts = attempt, "Webhook delivery exhausted");
                }
            }
        }
        Ok(())
    }

    async fn create(
        &self,
        wallet_id: Uuid,
        request: CreateWebhookSubscriptionRequest,
    ) -> Result<CreatedWebhookSubscription, ApplicationError> {
        debug!(%wallet_id, "Creating webhook subscription");
        let wallet = self
            .store
            .wallet
            .find(wallet_id)
            .await?
            .ok_or_else(|| DataError::NotFound("Wallet not found.".to_string()))?;
        let account_id = wallet.account_id;
        Self::validate_url(&request.url)?;
        let event_types = Self::validate_event_types(request.event_types)?;

        let signing_secret = Self::generate_secret();
        let stored = self
            .store
            .webhook
            .insert(NewWebhookSubscription {
                id: Uuid::new_v4(),
                account_id,
                wallet_id,
                url: request.url,
                event_types,
                signing_secret: signing_secret.clone(),
            })
            .await
            .map_err(Self::map_write_error)?;

        info!(%account_id, %wallet_id, subscription_id = %stored.id, "Webhook subscription created successfully");
        Ok(CreatedWebhookSubscription {
            subscription: stored.into(),
            signing_secret,
        })
    }

    async fn get(&self, id: Uuid) -> Result<WebhookSubscription, ApplicationError> {
        trace!(%id, "Fetching webhook subscription");
        self.store
            .webhook
            .find(id)
            .await?
            .map(Into::into)
            .ok_or_else(|| DataError::NotFound("Webhook subscription not found.".to_string()).into())
    }

    async fn get_by_account_id(
        &self,
        account_id: Uuid,
        wallet_id: Uuid,
        id: Uuid,
    ) -> Result<WebhookSubscription, ApplicationError> {
        trace!(%account_id, %wallet_id, %id, "Fetching account webhook subscription");
        self.store
            .webhook
            .find_owned(account_id, wallet_id, id)
            .await?
            .map(Into::into)
            .ok_or_else(|| DataError::NotFound("Webhook subscription not found.".to_string()).into())
    }

    async fn list(&self, filter: WebhookSubscriptionFilter) -> Result<Vec<WebhookSubscription>, ApplicationError> {
        trace!(?filter, "Listing webhook subscriptions");
        Ok(self
            .store
            .webhook
            .find_many(filter)
            .await?
            .into_iter()
            .map(Into::into)
            .collect())
    }

    async fn update(
        &self,
        id: Uuid,
        request: UpdateWebhookSubscriptionRequest,
    ) -> Result<WebhookSubscription, ApplicationError> {
        debug!(subscription_id = %id, "Updating webhook subscription");
        self.get(id).await?;
        let mut request = request;
        if let Some(url) = &request.url {
            Self::validate_url(url)?;
        }
        if let Some(event_types) = request.event_types.take() {
            request.event_types = Some(Self::validate_event_types(event_types)?);
        }
        let stored = self
            .store
            .webhook
            .update(id, request)
            .await
            .map_err(Self::map_write_error)?;
        info!(subscription_id = %id, "Webhook subscription updated successfully");
        Ok(stored.into())
    }

    async fn delete(&self, id: Uuid) -> Result<(), ApplicationError> {
        debug!(subscription_id = %id, "Deleting webhook subscription");
        if self.store.webhook.delete(id).await? == 0 {
            return Err(DataError::NotFound("Webhook subscription not found.".to_string()).into());
        }
        info!(subscription_id = %id, "Webhook subscription deleted successfully");
        Ok(())
    }

    async fn rotate_secret(&self, id: Uuid) -> Result<RotateWebhookSecretResponse, ApplicationError> {
        debug!(subscription_id = %id, "Rotating webhook signing secret");
        let signing_secret = Self::generate_secret();
        if self.store.webhook.rotate_secret(id, signing_secret.clone()).await? == 0 {
            return Err(DataError::NotFound("Webhook subscription not found.".into()).into());
        }
        info!(subscription_id = %id, "Webhook signing secret rotated successfully");
        Ok(RotateWebhookSecretResponse { signing_secret })
    }

    async fn list_deliveries(
        &self,
        subscription_id: Uuid,
        mut filter: WebhookDeliveryFilter,
    ) -> Result<Vec<WebhookDelivery>, ApplicationError> {
        trace!(%subscription_id, "Listing webhook deliveries");
        self.get(subscription_id).await?;
        filter.limit = Some(
            filter
                .limit
                .unwrap_or(DELIVERY_HISTORY_LIMIT)
                .clamp(1, DELIVERY_HISTORY_LIMIT),
        );
        Ok(self.store.webhook.list_deliveries(subscription_id, filter).await?)
    }

    async fn get_delivery(&self, subscription_id: Uuid, id: Uuid) -> Result<WebhookDeliveryDetails, ApplicationError> {
        trace!(%subscription_id, %id, "Fetching webhook delivery");
        self.get(subscription_id).await?;
        self.store
            .webhook
            .find_delivery(subscription_id, id)
            .await?
            .ok_or_else(|| DataError::NotFound("Webhook delivery not found.".to_string()).into())
    }

    async fn send_test(&self, subscription_id: Uuid) -> Result<WebhookDelivery, ApplicationError> {
        debug!(%subscription_id, "Queuing webhook test event");
        let subscription = self.get(subscription_id).await?;
        let payload = WebhookPayload {
            id: Uuid::new_v4().to_string(),
            event_type: "webhook.test".to_string(),
            wallet_id: subscription.wallet_id,
            resource_id: None,
            created_at: Utc::now(),
            data: serde_json::json!({"message": "This is a SwissKnife test webhook."}),
        };
        let delivery = self
            .store
            .webhook
            .enqueue_test(subscription_id, payload)
            .await
            .map_err(|error| match error {
                DatabaseError::Conflict(message) => ApplicationError::from(DataError::Conflict(message)),
                error => error.into(),
            })?;
        info!(%subscription_id, delivery_id = %delivery.id, "Webhook test event queued");
        Ok(delivery)
    }

    async fn retry_delivery(&self, subscription_id: Uuid, id: Uuid) -> Result<WebhookDelivery, ApplicationError> {
        debug!(%subscription_id, delivery_id = %id, "Retrying webhook delivery");
        self.get_delivery(subscription_id, id).await?;
        if !self.store.webhook.retry_delivery(subscription_id, id).await? {
            return Err(DataError::Conflict("Only terminal deliveries with attempts remaining can be retried. Enable the subscription and wait for any in-flight attempt to finish.".to_string()).into());
        }
        info!(%subscription_id, delivery_id = %id, "Webhook delivery queued for retry");
        Ok(self.get_delivery(subscription_id, id).await?.delivery)
    }
}

fn retry_delay(attempt_count: u32) -> chrono::Duration {
    let seconds = 60_i64.saturating_mul(1_i64 << attempt_count.min(6)).min(3_600);
    chrono::Duration::seconds(seconds)
}

fn truncate_error(mut error: String) -> String {
    if error.len() > MAX_ERROR_LENGTH {
        let mut end = MAX_ERROR_LENGTH;
        while !error.is_char_boundary(end) {
            end -= 1;
        }
        error.truncate(end);
    }
    error
}

#[cfg(test)]
mod tests {
    use crate::{
        application::composition::MockAppStoreBuilder,
        domains::{event::StoredWebhookSubscription, wallet::Wallet},
    };

    use super::*;

    #[test]
    fn truncates_errors_at_a_utf8_boundary() {
        let error = format!("{}é", "x".repeat(MAX_ERROR_LENGTH - 1));
        assert_eq!(truncate_error(error).len(), MAX_ERROR_LENGTH - 1);
    }

    #[test]
    fn retry_backoff_caps_at_one_hour() {
        assert_eq!(retry_delay(0), chrono::Duration::minutes(1));
        assert_eq!(retry_delay(3), chrono::Duration::minutes(8));
        assert_eq!(retry_delay(7), chrono::Duration::hours(1));
    }

    #[tokio::test]
    async fn rotation_does_not_return_a_secret_when_the_subscription_is_gone() {
        let mut store = MockAppStoreBuilder::new();
        store.webhook.expect_rotate_secret().times(1).returning(|_, _| Ok(0));
        let result = WebhookService::new(store.build()).rotate_secret(Uuid::new_v4()).await;
        assert!(matches!(result, Err(ApplicationError::Data(DataError::NotFound(_)))));
    }

    #[test]
    fn validates_https_urls_and_nonempty_event_filters() {
        assert!(WebhookService::validate_url("https://hooks.example.com/swissknife").is_ok());
        for url in [
            "http://hooks.example.com",
            "https://user:password@hooks.example.com",
            "https://hooks.example.com/path#fragment",
            "not a url",
        ] {
            assert!(WebhookService::validate_url(url).is_err(), "{url} must be rejected");
        }
        assert!(WebhookService::validate_event_types(Vec::new()).is_err());
        assert_eq!(
            WebhookService::validate_event_types(vec![
                ClientEventType::InvoicePaid,
                ClientEventType::InvoicePaid,
                ClientEventType::PaymentSettled,
            ])
            .unwrap(),
            vec![ClientEventType::InvoicePaid, ClientEventType::PaymentSettled]
        );
    }

    #[test]
    fn maps_unique_storage_conflicts_to_the_public_duplicate_error() {
        let error = WebhookService::map_write_error(DatabaseError::Conflict("unique violation".to_string()));
        assert!(matches!(
            error,
            ApplicationError::Data(DataError::Conflict(message)) if message == DUPLICATE_URL_MESSAGE
        ));
    }

    #[tokio::test]
    async fn creation_starts_after_latest_event_and_returns_secret_once() {
        let account_id = Uuid::new_v4();
        let wallet_id = Uuid::new_v4();
        let mut store = MockAppStoreBuilder::new();
        store
            .wallet
            .expect_find()
            .withf(move |id| *id == wallet_id)
            .times(1)
            .returning(move |_| {
                Ok(Some(Wallet {
                    id: wallet_id,
                    account_id,
                    ..Default::default()
                }))
            });
        store
            .webhook
            .expect_insert()
            .withf(move |subscription| {
                subscription.account_id == account_id
                    && subscription.wallet_id == wallet_id
                    && subscription.signing_secret.len() == 43
            })
            .times(1)
            .returning(|subscription| {
                Ok(StoredWebhookSubscription {
                    id: subscription.id,
                    account_id: subscription.account_id,
                    wallet_id: subscription.wallet_id,
                    url: subscription.url,
                    event_types: subscription.event_types,
                    active: true,
                    last_event_id: 42,
                    created_at: Utc::now(),
                    updated_at: None,
                })
            });

        let created = WebhookService::new(store.build())
            .create(
                wallet_id,
                CreateWebhookSubscriptionRequest {
                    wallet_id: None,
                    url: "https://hooks.example.com/swissknife".to_string(),
                    event_types: vec![ClientEventType::PaymentSettled],
                },
            )
            .await
            .unwrap();

        assert_eq!(created.subscription.wallet_id, wallet_id);
        assert_eq!(URL_SAFE_NO_PAD.decode(created.signing_secret).unwrap().len(), 32);
    }
}
