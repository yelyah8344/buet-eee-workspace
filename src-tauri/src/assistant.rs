use reqwest::{Client, Response, StatusCode};
use serde_json::Value;
use std::time::Duration;
use tauri::WebviewWindow;

pub(crate) const OLLAMA: &str = "http://127.0.0.1:11434";
pub struct Assistant {
    pub(crate) local: Client,
}

impl Assistant {
    pub fn new() -> reqwest::Result<Self> {
        Ok(Self {
            local: Client::builder()
                .connect_timeout(Duration::from_secs(5))
                .timeout(Duration::from_secs(150))
                .redirect(reqwest::redirect::Policy::none())
                .no_proxy()
                .build()?,
        })
    }
}

pub(crate) fn main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Open the assistant in the main planner window.".into())
    }
}

pub(crate) fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(std::iter::once(0)).collect()
}

pub(crate) async fn ollama_models(client: &Client) -> Option<Vec<String>> {
    let response = client.get(format!("{OLLAMA}/api/tags")).timeout(Duration::from_secs(3)).send().await;
    let data = response_json(response).await.ok()?;
    Some(data["models"].as_array()?.iter().filter_map(|m| m["name"].as_str().map(str::to_owned)).collect())
}

/// A message for a failed Ollama call; `detail` is Ollama's own error text (cloud models report
/// plans, sign-in and retired models there).
fn ollama_error(status: StatusCode, detail: &str) -> String {
    let detail: String = detail.split(" (ref:").next().unwrap_or("").trim().chars().take(300).collect();
    match status {
        StatusCode::PAYMENT_REQUIRED => "Ollama Cloud needs usage credits or a paid plan for this model (ollama.com/plans). Pick another model.".into(),
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => "Ollama Cloud refused this model. Sign in with ollama signin, then retry.".into(),
        StatusCode::NOT_FOUND if detail.is_empty() => "Ollama does not have this model. Pick another one.".into(),
        _ if detail.is_empty() => format!("Ollama returned HTTP {}.", status.as_u16()),
        _ => format!("Ollama: {detail}"),
    }
}

pub(crate) async fn response_json(response: reqwest::Result<Response>) -> Result<Value, String> {
    let mut response = response.map_err(|error| {
        if error.is_timeout() {
            "Ollama timed out. Please retry.".to_owned()
        } else {
            "Ollama is unavailable. Start Ollama and check the connection.".to_owned()
        }
    })?;
    let status = response.status();
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "The Ollama reply was interrupted.".to_owned())?
    {
        if body.len() + chunk.len() > 1_048_576 {
            return Err("The Ollama reply was too large.".into());
        }
        body.extend(chunk);
    }
    if !status.is_success() {
        let data: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
        return Err(ollama_error(status, data["error"].as_str().unwrap_or("")));
    }
    serde_json::from_slice(&body).map_err(|_| "Ollama returned an unreadable reply.".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Regression for 1.8.0 not launching: building the assistant's HTTP client panicked
    /// because no rustls crypto provider was installed.
    #[test]
    fn assistant_client_builds_after_tls_provider_install() {
        crate::install_tls_provider();
        assert!(Assistant::new().is_ok());
    }

    #[test]
    fn ollama_errors_explain_cloud_problems() {
        assert!(ollama_error(StatusCode::PAYMENT_REQUIRED, "Add usage credits (ref: 1)").contains("ollama.com/plans"));
        assert!(ollama_error(StatusCode::UNAUTHORIZED, "").contains("ollama signin"));
        assert_eq!(ollama_error(StatusCode::GONE, "x was retired. Try y. (ref: 9)"), "Ollama: x was retired. Try y.");
        assert!(ollama_error(StatusCode::NOT_FOUND, "").contains("another"));
        assert!(ollama_error(StatusCode::NOT_FOUND, "model 'abc' not found").contains("abc"));
        assert_eq!(ollama_error(StatusCode::INTERNAL_SERVER_ERROR, ""), "Ollama returned HTTP 500.");
    }
}
