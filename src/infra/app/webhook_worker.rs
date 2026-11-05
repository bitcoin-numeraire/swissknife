use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    sync::Arc,
    time::Duration,
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, Utc};
use futures_util::{stream, StreamExt};
use hmac::{Hmac, KeyInit, Mac};
use reqwest::{redirect::Policy, StatusCode, Url};
use serde::Serialize;
use serde_json::Value;
use sha2::Sha256;
use tokio::{sync::watch, task::JoinHandle};
use tracing::{debug, error};
use uuid::Uuid;

use crate::{
    application::composition::AppServices,
    domains::event::{ClaimedWebhookDelivery, ClientEventType, WebhookDeliveryFailure},
};

const POLL_INTERVAL: Duration = Duration::from_secs(1);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const DELIVERY_CONCURRENCY: usize = 10;

type HmacSha256 = Hmac<Sha256>;

pub struct WebhookWorker {
    services: Arc<AppServices>,
}

impl WebhookWorker {
    pub fn new(services: Arc<AppServices>) -> Self {
        Self { services }
    }

    pub fn start(self, shutdown: watch::Receiver<bool>) -> JoinHandle<()> {
        tokio::spawn(async move { self.run(shutdown).await })
    }

    async fn run(self, mut shutdown: watch::Receiver<bool>) {
        loop {
            if *shutdown.borrow() {
                break;
            }

            if let Err(error) = self.run_cycle().await {
                error!(%error, "Webhook delivery cycle failed");
            }

            tokio::select! {
                result = shutdown.changed() => {
                    if result.is_err() || *shutdown.borrow() {
                        break;
                    }
                }
                _ = tokio::time::sleep(POLL_INTERVAL) => {}
            }
        }

        debug!("Webhook delivery worker stopped");
    }

    async fn run_cycle(&self) -> anyhow::Result<()> {
        let deliveries = self.services.webhook.claim_deliveries().await?;
        stream::iter(deliveries)
            .for_each_concurrent(DELIVERY_CONCURRENCY, |delivery| async move {
                self.deliver(delivery).await;
            })
            .await;
        Ok(())
    }

    async fn deliver(&self, delivery: ClaimedWebhookDelivery) {
        let result = send_delivery(&delivery).await.map(|status| status.as_u16());
        if let Err(error) = self.services.webhook.record_delivery(&delivery, result).await {
            error!(%error, delivery_id = %delivery.id, "Failed to record webhook delivery outcome");
        }
    }
}

#[derive(Serialize)]
struct WebhookEnvelope<'a> {
    id: &'a str,
    #[serde(rename = "type")]
    event_type: ClientEventType,
    wallet_id: Uuid,
    resource_id: Uuid,
    created_at: DateTime<Utc>,
    data: &'a Value,
}

async fn send_delivery(delivery: &ClaimedWebhookDelivery) -> Result<StatusCode, WebhookDeliveryFailure> {
    tokio::time::timeout(REQUEST_TIMEOUT, send_delivery_request(delivery))
        .await
        .map_err(|_| WebhookDeliveryFailure {
            status: None,
            message: "Webhook request timed out".to_string(),
            permanent: false,
        })?
}

async fn send_delivery_request(delivery: &ClaimedWebhookDelivery) -> Result<StatusCode, WebhookDeliveryFailure> {
    let url = validate_url(&delivery.url)?;
    let timestamp = Utc::now().timestamp();
    let (body, signature) = signed_payload(delivery, timestamp)?;

    let host = url.host_str().ok_or_else(private_address_failure)?;
    let port = url.port_or_known_default().unwrap_or(443);
    let ip = resolve_public_ip(host.trim_matches(['[', ']']), port).await?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(REQUEST_TIMEOUT)
        .resolve(host, SocketAddr::new(ip, port))
        .build()
        .map_err(|error| WebhookDeliveryFailure {
            status: None,
            message: format!("Failed to build webhook HTTP client: {error}"),
            permanent: false,
        })?;

    post_webhook(&client, url, delivery, body, timestamp, signature).await
}

fn signed_payload(
    delivery: &ClaimedWebhookDelivery,
    timestamp: i64,
) -> Result<(Vec<u8>, String), WebhookDeliveryFailure> {
    let body = serde_json::to_vec(&WebhookEnvelope {
        id: &delivery.event.id,
        event_type: delivery.event.event_type,
        wallet_id: delivery.event.wallet_id,
        resource_id: delivery.event.resource_id,
        created_at: delivery.event.created_at,
        data: &delivery.event.data,
    })
    .map_err(|error| WebhookDeliveryFailure {
        status: None,
        message: format!("Failed to serialize webhook body: {error}"),
        permanent: true,
    })?;
    let signature =
        sign_payload(&delivery.signing_secret, timestamp, &body).map_err(|message| WebhookDeliveryFailure {
            status: None,
            message,
            permanent: true,
        })?;
    Ok((body, signature))
}

async fn post_webhook(
    client: &reqwest::Client,
    url: Url,
    delivery: &ClaimedWebhookDelivery,
    body: Vec<u8>,
    timestamp: i64,
    signature: String,
) -> Result<StatusCode, WebhookDeliveryFailure> {
    let response = client
        .post(url)
        .header("content-type", "application/json")
        .header("x-swissknife-event", delivery.event.event_type.to_string())
        .header("x-swissknife-delivery", delivery.id.to_string())
        .header("x-swissknife-timestamp", timestamp.to_string())
        .header("x-swissknife-signature", format!("v1={signature}"))
        .body(body)
        .send()
        .await
        .map_err(|error| WebhookDeliveryFailure {
            status: None,
            message: format!("Webhook request failed: {}", error.without_url()),
            permanent: false,
        })?;
    let status = response.status();
    if status.is_success() {
        return Ok(status);
    }

    Err(WebhookDeliveryFailure {
        status: Some(status.as_u16()),
        message: format!("Webhook endpoint returned HTTP {status}"),
        permanent: !is_retryable_status(status),
    })
}

fn validate_url(raw: &str) -> Result<Url, WebhookDeliveryFailure> {
    let url = Url::parse(raw).map_err(|error| WebhookDeliveryFailure {
        status: None,
        message: format!("Invalid webhook URL: {error}"),
        permanent: true,
    })?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err(WebhookDeliveryFailure {
            status: None,
            message: "Webhook URL must be public HTTPS without credentials or a fragment".to_string(),
            permanent: true,
        });
    }

    Ok(url)
}

async fn resolve_public_ip(host: &str, port: u16) -> Result<IpAddr, WebhookDeliveryFailure> {
    if let Ok(ip) = host.parse::<IpAddr>() {
        return if is_public_ip(ip) {
            Ok(ip)
        } else {
            Err(private_address_failure())
        };
    }

    let addresses = tokio::net::lookup_host((host, port))
        .await
        .map_err(|error| WebhookDeliveryFailure {
            status: None,
            message: format!("Webhook DNS lookup failed: {error}"),
            permanent: false,
        })?;
    let mut public_ip = None;
    for address in addresses {
        if !is_public_ip(address.ip()) {
            return Err(private_address_failure());
        }
        public_ip.get_or_insert(address.ip());
    }

    public_ip.ok_or_else(|| WebhookDeliveryFailure {
        status: None,
        message: "Webhook hostname resolved to no addresses".to_string(),
        permanent: false,
    })
}

fn private_address_failure() -> WebhookDeliveryFailure {
    WebhookDeliveryFailure {
        status: None,
        message: "Webhook hostname resolves to a private, local, or reserved address".to_string(),
        permanent: true,
    }
}

fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_public_ipv4(ip),
        IpAddr::V6(ip) => is_public_ipv6(ip),
    }
}

fn is_public_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(ip.is_unspecified()
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_multicast()
        || ip.is_broadcast()
        || a == 0
        || (a == 100 && (64..=127).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 198 && (b == 18 || b == 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
        || a >= 240)
}

fn is_public_ipv6(ip: Ipv6Addr) -> bool {
    if let Some(ipv4) = ip.to_ipv4_mapped() {
        return is_public_ipv4(ipv4);
    }
    let segments = ip.segments();
    (segments[0] & 0xe000) == 0x2000
        && !(ip.is_unspecified()
            || ip.is_loopback()
            || ip.is_multicast()
            || (segments[0] & 0xfe00) == 0xfc00
            || (segments[0] & 0xffc0) == 0xfe80
            || (segments[0] == 0x2001 && segments[1] < 0x0200)
            || segments[0] == 0x2002
            || (segments[0] == 0x3fff && segments[1] < 0x1000)
            || (segments[0] == 0x2001 && segments[1] == 0x0db8))
}

fn sign_payload(secret: &str, timestamp: i64, body: &[u8]) -> Result<String, String> {
    let key = URL_SAFE_NO_PAD
        .decode(secret)
        .map_err(|error| format!("Invalid webhook signing secret: {error}"))?;
    let mut signer = HmacSha256::new_from_slice(&key).map_err(|error| error.to_string())?;
    signer.update(timestamp.to_string().as_bytes());
    signer.update(b".");
    signer.update(body);
    Ok(hex::encode(signer.finalize().into_bytes()))
}

fn is_retryable_status(status: StatusCode) -> bool {
    status.is_server_error()
        || matches!(
            status,
            StatusCode::REQUEST_TIMEOUT | StatusCode::CONFLICT | StatusCode::TOO_EARLY | StatusCode::TOO_MANY_REQUESTS
        )
}

#[cfg(test)]
mod tests {
    #[cfg(feature = "itest")]
    use crate::domains::event::ClientEvent;
    #[cfg(feature = "itest")]
    use chrono::TimeZone;
    #[cfg(feature = "itest")]
    use serde_json::json;
    #[cfg(feature = "itest")]
    use wiremock::{
        matchers::{method, path},
        Mock, MockServer, ResponseTemplate,
    };

    use super::*;

    #[cfg(feature = "itest")]
    fn delivery() -> ClaimedWebhookDelivery {
        ClaimedWebhookDelivery {
            id: Uuid::parse_str("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa").unwrap(),
            subscription_id: Uuid::parse_str("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb").unwrap(),
            event: ClientEvent {
                id: "42".to_string(),
                event_type: ClientEventType::PaymentSettled,
                wallet_id: Uuid::parse_str("cccccccc-cccc-4ccc-8ccc-cccccccccccc").unwrap(),
                resource_id: Uuid::parse_str("dddddddd-dddd-4ddd-8ddd-dddddddddddd").unwrap(),
                data: json!({"status": "Settled"}),
                created_at: Utc.timestamp_opt(1_700_000_000, 0).unwrap(),
            },
            url: "https://hooks.example.com/swissknife".to_string(),
            signing_secret: URL_SAFE_NO_PAD.encode(b"test secret"),
            attempt_count: 0,
            lease_expires_at: Utc.timestamp_opt(1_700_000_060, 0).unwrap(),
        }
    }

    #[test]
    fn signs_timestamp_dot_raw_body() {
        let secret = URL_SAFE_NO_PAD.encode(b"test secret");
        assert_eq!(
            sign_payload(&secret, 1_700_000_000, br#"{"id":"42"}"#).unwrap(),
            "7be8775da27f23f69337327814786d31f61db99e81fd85e20a6be3f1dd3f3c71"
        );
    }

    #[test]
    fn rejects_local_and_reserved_addresses() {
        for ip in [
            "127.0.0.1",
            "10.0.0.1",
            "169.254.1.1",
            "192.0.2.1",
            "::1",
            "fc00::1",
            "fe80::1",
            "2001:db8::1",
            "::ffff:127.0.0.1",
            "64:ff9b::127.0.0.1",
            "2002:7f00:0001::",
            "2001::1",
            "3fff::1",
        ] {
            assert!(!is_public_ip(ip.parse().unwrap()), "{ip} must not be accepted");
        }
        assert!(is_public_ip("8.8.8.8".parse().unwrap()));
        assert!(is_public_ip("2606:4700:4700::1111".parse().unwrap()));
    }

    #[test]
    fn retries_only_transient_http_statuses() {
        for status in [408, 409, 425, 429, 500, 503] {
            assert!(is_retryable_status(StatusCode::from_u16(status).unwrap()));
        }
        for status in [301, 400, 401, 404, 422] {
            assert!(!is_retryable_status(StatusCode::from_u16(status).unwrap()));
        }
    }

    #[cfg(feature = "itest")]
    #[tokio::test]
    async fn posts_the_documented_signed_wire_contract() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/hook"))
            .respond_with(ResponseTemplate::new(204))
            .mount(&server)
            .await;
        let delivery = delivery();
        let timestamp = 1_700_000_001;
        let (body, signature) = signed_payload(&delivery, timestamp).unwrap();

        let status = post_webhook(
            &reqwest::Client::new(),
            Url::parse(&format!("{}/hook", server.uri())).unwrap(),
            &delivery,
            body.clone(),
            timestamp,
            signature.clone(),
        )
        .await
        .unwrap();
        assert_eq!(status, StatusCode::NO_CONTENT);

        let requests = server.received_requests().await.unwrap();
        assert_eq!(requests.len(), 1);
        let request = &requests[0];
        assert_eq!(request.body, body);
        assert_eq!(request.headers.get("x-swissknife-event").unwrap(), "payment.settled");
        assert_eq!(
            request.headers.get("x-swissknife-delivery").unwrap(),
            "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        );
        assert_eq!(request.headers.get("x-swissknife-timestamp").unwrap(), "1700000001");
        assert_eq!(
            request.headers.get("x-swissknife-signature").unwrap(),
            format!("v1={signature}").as_str()
        );
        assert_eq!(
            serde_json::from_slice::<Value>(&request.body).unwrap(),
            json!({
                "id": "42",
                "type": "payment.settled",
                "wallet_id": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
                "resource_id": "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
                "created_at": "2023-11-14T22:13:20Z",
                "data": {"status": "Settled"}
            })
        );
    }
}
