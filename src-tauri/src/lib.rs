mod crash;
mod armory;
mod links;
mod mcp;
mod meter;
mod places;
mod savefile;
mod skill_squares;
mod telemetry;
mod updates;

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};

/// JSON without indentation, for big stores (fights.json: the indentation alone doubled it).
fn compact_json(
    cache: &std::collections::HashMap<String, serde_json::Value>,
) -> Result<Vec<u8>, Box<dyn std::error::Error + Send + Sync>> {
    Ok(serde_json::to_vec(cache)?)
}

/// The page saved (tray "Quit", `tray-quit`).
#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be the first plugin: a second launch exits and brings the running window to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::new().register_serialize_fn("compact".into(), compact_json).build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(meter::MeterState::default())
        .invoke_handler(tauri::generate_handler![
            savefile::file_load,
            savefile::file_save,
            quit,
            meter::meter_start,
            meter::meter_reset,
            meter::meter_pause,
            meter::meter_target_mode,
            meter::meter_who,
            meter::dummy_arm,
            meter::dummy_set_goal,
            meter::dummy_stop,
            meter::dummy_cancel,
            meter::meter_watch,
            meter::meter_view,
            meter::meter_reconnect,
            meter::meter_overlay,
            meter::meter_overlay_hide,
            meter::meter_idle,
            meter::events_overlay,
            meter::overlay_style,
            meter::overlay_opacity,
            meter::recorder_start,
            meter::recorder_mark,
            meter::recorder_stop,
            meter::recorder_status,
            meter::cube_popup,
            meter::radar_overlay,
            meter::net_overlay,
            meter::boss_overlay,
            meter::boss_tiles,
            meter::boss_tiles_state,
            meter::dv_guide,
            meter::dv_guide_state,
            meter::skill_overlay,
            meter::skill_picks,
            meter::skill_picks_state,
            meter::skill_overlay_mode,
            skill_squares::skill_square_unlink,
            skill_squares::skill_square_unlink_all,
            skill_squares::skill_square_links,
            skill_squares::skill_square_size,
            meter::souls_popup,
            meter::souls_popup_state,
            meter::hud_edit,
            meter::hud_edit_state,
            meter::hud_cancel,
            meter::overlay_places,
            meter::overlay_set_places,
            crash::crash_log,
            links::open_url,
            armory::armory_get,
            updates::update_check_beta,
            mcp::mcp_server,
            meter::meter_cube_codes,
            meter::meter_item_codes,
        ])
        .setup(|app| {
            crash::install(app.handle());
            telemetry::start(app.handle()); // after crash.rs: Sentry's panic hook runs first, then crash.log
            places::load(app.handle());
            skill_squares::load(app.handle());
            places::autosave();
            if let Some(w) = app.get_webview_window("main") {
                places::keep_place(app.handle(), "main", &w);
            }
            let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let mute = MenuItem::with_id(app, "mute", "Mute for 1 hour", true, None::<&str>)?;
            let hud = MenuItem::with_id(app, "hud", "Edit overlays", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &hud, &mute, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("AION 2 Companion")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main(app),
                    // Mute state lives in the frontend data: notify it with an event.
                    "mute" => {
                        let _ = app.emit("tray-mute", ());
                    }
                    // The presets live in the frontend data: the main window opens the editor.
                    "hud" => {
                        let _ = app.emit("hud-open", ());
                    }
                    // The page saves what is still waiting, then calls `quit`; a page that doesn't answer doesn't keep the app open.
                    "quit" => {
                        let _ = app.emit("tray-quit", ());
                        let app = app.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_secs(3));
                            app.exit(0);
                        });
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = e
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window = hiding it to the tray (the overlay just closes).
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
