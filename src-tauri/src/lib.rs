use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

struct AppState {
    registered_shortcut: Mutex<Option<String>>,
}

#[derive(serde::Serialize, Clone)]
struct BrowserInfo {
    id: String,
    name: String,
    path: String,
}

fn show_and_focus(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        // 最小化状态下仅 show() 在 Windows 上不会恢复窗口，必须先 unminimize
        let _ = w.unminimize();
        let _ = w.show();
        // 短暂置顶以绕过 Windows 前台锁定，确保浮到最前
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            let _ = w2.set_always_on_top(false);
        });
    }
}

fn config_path() -> Result<PathBuf, String> {
    // 便携式：配置放在 exe 同目录，拷走即用，不写系统目录
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = exe.parent().ok_or_else(|| "无法定位 exe 目录".to_string())?;
    Ok(dir.join("config.json"))
}

/// 从 shell\open\command 的原始命令中提取 exe 路径
fn extract_exe(raw: &str) -> String {
    let s = raw.trim();
    if let Some(rest) = s.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            return rest[..end].to_string();
        }
    }
    if let Some(pos) = s.to_lowercase().find(".exe") {
        return s[..pos + 4].to_string();
    }
    s.split_whitespace().next().unwrap_or("").to_string()
}

#[cfg(windows)]
fn default_browser_exe() -> Option<(String, String)> {
    use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER};
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let uc = hkcu
        .open_subkey(r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice")
        .ok()?;
    let progid: String = uc.get_value("ProgId").ok()?;
    let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
    let cmd = hkcr
        .open_subkey(format!("{}\\shell\\open\\command", progid))
        .ok()?;
    let raw: String = cmd.get_value("").ok()?;
    Some((progid, extract_exe(&raw)))
}

#[cfg(not(windows))]
fn default_browser_exe() -> Option<(String, String)> { None }

fn guess_name(path: &str) -> String {
    let lower = path.to_lowercase();
    if lower.contains("chrome.exe") && !lower.contains("chromium") { "Google Chrome" }
    else if lower.contains("msedge.exe") { "Microsoft Edge" }
    else if lower.contains("firefox.exe") { "Mozilla Firefox" }
    else if lower.contains("brave.exe") { "Brave" }
    else if lower.contains("opera.exe") { "Opera" }
    else if lower.contains("360chrome") { "360 极速浏览器" }
    else if lower.contains("qqbrowser") { "QQ 浏览器" }
    else if lower.contains("sogou") { "搜狗浏览器" }
    else { "未知浏览器" }.to_string()
}

#[tauri::command]
fn get_default_browser() -> BrowserInfo {
    match default_browser_exe() {
        Some((progid, path)) => BrowserInfo {
            id: progid.clone(),
            name: guess_name(&path),
            path,
        },
        None => BrowserInfo { id: String::new(), name: String::new(), path: String::new() },
    }
}

#[tauri::command]
fn list_browsers() -> Vec<BrowserInfo> {
    let mut found: Vec<BrowserInfo> = Vec::new();
    let mut push = |path: String| {
        if path.is_empty() || !std::path::Path::new(&path).exists() { return; }
        let key = path.to_lowercase();
        if found.iter().any(|b| b.path.to_lowercase() == key) { return; }
        found.push(BrowserInfo {
            id: guess_name(&path),
            name: guess_name(&path),
            path,
        });
    };

    if let Some((_, path)) = default_browser_exe() { push(path); }

    #[cfg(windows)]
    {
        use winreg::enums::HKEY_LOCAL_MACHINE;
        use winreg::RegKey;
        let app_paths = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey(r"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths")
            .ok();
        let names = [
            "chrome.exe", "msedge.exe", "firefox.exe", "opera.exe",
            "brave.exe", "360chrome.exe", "QQBrowser.exe", "SogouExplorer.exe",
        ];
        if let Some(ap) = app_paths {
            for n in names {
                if let Ok(sub) = ap.open_subkey(n) {
                    if let Ok(raw) = sub.get_value::<String, _>("") {
                        push(extract_exe(&raw));
                    }
                }
            }
        }
        let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
        let pf = std::env::var("ProgramFiles").unwrap_or_default();
        let pf86 = std::env::var("ProgramFiles(x86)").unwrap_or_default();
        let candidates = vec![
            format!("{}\\Google\\Chrome\\Application\\chrome.exe", pf),
            format!("{}\\Google\\Chrome\\Application\\chrome.exe", pf86),
            format!("{}\\Microsoft\\Edge\\Application\\msedge.exe", pf),
            format!("{}\\Microsoft\\Edge\\Application\\msedge.exe", pf86),
            format!("{}\\Mozilla Firefox\\firefox.exe", pf),
            format!("{}\\Mozilla Firefox\\firefox.exe", pf86),
            format!("{}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe", local),
            format!("{}\\Opera\\Launcher\\opera.exe", pf),
        ];
        for c in candidates { push(c); }
    }

    found
}

fn normalize_url(u: &str) -> String {
    let s = u.trim();
    if s.is_empty() { return String::new(); }
    if s.starts_with("http://") || s.starts_with("https://") || s.starts_with("file://") {
        s.to_string()
    } else {
        format!("https://{}", s)
    }
}

#[cfg(windows)]
fn open_url_shell(u: &str) -> Result<(), String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SHOW_WINDOW_CMD;

    let file = HSTRING::from(u);
    let op = HSTRING::from("open");
    // ShellExecuteW 直接交给系统关联程序打开，不经过 cmd，
    // 因此 URL 中的 & ? = % 空格等字符都不会被当作命令语法解析。
    let res = unsafe {
        ShellExecuteW(
            None,
            &op,
            &file,
            PCWSTR::null(),
            PCWSTR::null(),
            SHOW_WINDOW_CMD(5), // SW_SHOW
        )
    };
    if (res.0 as isize) > 32 {
        Ok(())
    } else {
        Err(format!("打开链接失败（错误码 {}）", res.0 as isize))
    }
}

#[tauri::command]
fn open_urls(browser: Option<String>, urls: Vec<String>) -> Result<(), String> {
    let urls: Vec<String> = urls.iter().map(|u| normalize_url(u)).filter(|u| !u.is_empty()).collect();
    if urls.is_empty() { return Ok(()); }

    let exe = match browser {
        Some(b) if !b.trim().is_empty() => b.trim().to_string(),
        _ => String::new(),
    };

    if !exe.is_empty() && std::path::Path::new(&exe).exists() {
        // 显式指定了浏览器：直接以 argv 传参，不经过 shell，& 安全
        std::process::Command::new(&exe)
            .args(&urls)
            .spawn()
            .map_err(|e| format!("启动浏览器失败: {}", e))?;
    } else {
        // 交给系统默认关联程序打开（ShellExecuteW），避免 cmd 拆分 & 参数
        #[cfg(windows)]
        for u in &urls {
            open_url_shell(u)?;
        }
        #[cfg(not(windows))]
        for u in &urls {
            let _ = u;
        }
    }
    Ok(())
}

#[tauri::command]
fn read_config() -> Result<Option<String>, String> {
    let path = config_path()?;
    if !path.exists() { return Ok(None); }
    std::fs::read_to_string(path).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_config(content: String) -> Result<(), String> {
    let path = config_path()?;
    std::fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn register_hotkey(app: AppHandle, state: State<AppState>, shortcut: String) -> Result<(), String> {
    if shortcut.trim().is_empty() {
        app.global_shortcut().unregister_all().map_err(|e| e.to_string())?;
        *state.registered_shortcut.lock().unwrap() = None;
        return Ok(());
    }
    let s: Shortcut = shortcut.parse().map_err(|e| format!("无效的快捷键「{}」: {:?}", shortcut, e))?;
    app.global_shortcut().unregister_all().ok();
    app.global_shortcut()
        .register(s)
        .map_err(|e| format!("注册快捷键失败（可能被其他程序占用）: {}", e))?;
    *state.registered_shortcut.lock().unwrap() = Some(shortcut);
    Ok(())
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    if enabled {
        app.autolaunch().enable().map_err(|e| e.to_string())
    } else {
        app.autolaunch().disable().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn is_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        show_and_focus(app);
                    }
                })
                .build(),
        )
        .manage(AppState { registered_shortcut: Mutex::new(None) })
        .invoke_handler(tauri::generate_handler![
            get_default_browser,
            list_browsers,
            open_urls,
            read_config,
            write_config,
            register_hotkey,
            set_autostart,
            is_autostart,
            quit_app,
        ])
        .setup(|app| {
            let tray_icon = Image::from_bytes(include_bytes!("../icons/icon.png"))
                .expect("load tray icon");
            let show_item = MenuItem::with_id(app, "show", "呼出面板", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;
            let _tray = TrayIconBuilder::with_id("main-tray")
                .icon(tray_icon)
                .menu(&menu)
                .tooltip("ConvenientWeb · 一键打开网页")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_and_focus(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_and_focus(tray.app_handle());
                    }
                })
                .build(app)?;

            if let Ok(Some(raw)) = read_config() {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(hk) = v.get("hotkey").and_then(|x| x.as_str()) {
                        let _ = register_hotkey(
                            app.handle().clone(),
                            app.state::<AppState>(),
                            hk.to_string(),
                        );
                    }
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
