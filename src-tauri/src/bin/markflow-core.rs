//! The Linux app's core, started by the Electron shell (`electron/`).
fn main() {
    markflow_lib::headless::run()
}
