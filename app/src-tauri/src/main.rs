// Sem isto, o Windows abre uma janela de terminal junto com o aplicativo.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o aplicativo");
}
