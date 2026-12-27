const MOJANG_MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[tauri::command]
pub async fn fetch_mojang_manifest() -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .user_agent("NOVALauncher/0.1.0")
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let resp = client
        .get(MOJANG_MANIFEST_URL)
        .send()
        .await
        .map_err(|e| format!("Unable to reach Mojang servers: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Mojang manifest returned HTTP {}", resp.status()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid Mojang manifest JSON: {e}"))
}
