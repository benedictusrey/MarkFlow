//! Pluggable AI providers: profiles, keys in the OS keychain, two wire formats (Anthropic Messages and
//! OpenAI-compatible chat) and the commands the writing experience calls. All requests leave from Rust.
pub mod anthropic;
pub mod commands;
pub mod keystore;
pub mod openai_compat;
pub mod profiles;
pub mod prompts;
pub mod provider;
pub mod sse;

#[cfg(test)]
mod tests;
