// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // `--mcp`: run as an MCP server for AI assistants, without opening a window.
    if args.iter().any(|a| a == "--mcp") {
        std::process::exit(perai_anota_lib::run_mcp(&args));
    }
    perai_anota_lib::run()
}
