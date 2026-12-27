pub mod commands;
pub mod models;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::auth::auth_start_device_code,
            commands::auth::auth_poll_device_code,
            commands::auth::auth_sign_out,
            commands::versions::fetch_mojang_manifest,
            commands::downloader::download_verified_file,
            commands::resource_packs::verify_resource_pack_archive,
            commands::resource_packs::install_verified_resource_pack,
            commands::resource_packs::list_profile_resource_packs,
            commands::skins::skins_fetch_profile,
            commands::skins::skins_upload_png,
            commands::skins::skins_reset_active,
            commands::skins::skins_set_active_cape,
            commands::backups::list_profile_worlds,
            commands::backups::list_world_backups,
            commands::backups::create_world_backup,
            commands::backups::restore_world_backup,
            commands::backups::delete_world_backup,
            commands::backups::export_world_backup,
            commands::modpack::export_modpack_archive,
            commands::launcher::launch_game_profile,
            commands::launcher::stop_running_game,
            commands::launcher::open_profile_folder,
            commands::launcher::system_total_memory_mb,
        ])
        .run(tauri::generate_context!())
        .expect("error while running NOVA Launcher");
}
