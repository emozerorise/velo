// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--velo-asr-gpu")) {
        velo_lib::transcript::engine::print_gpu();
        return;
    }
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--velo-typhoon-live")) {
        if velo_lib::transcript::edge::live::run().is_err() {
            std::process::exit(1);
        }
        return;
    }
    if velo_lib::transcript::worker::run_if_requested() {
        return;
    }
    velo_lib::run();
}
