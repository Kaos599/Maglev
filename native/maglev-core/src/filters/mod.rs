//! The browser's ad blocker: Brave's adblock-rust, network and cosmetic rules.
//!
//! Kotlin (`FilterStore`) owns the lists, the generations on disk, the epoch and the swap lock. This module
//! compiles list texts into an engine, writes and reads the engine file, runs the canaries, and holds the
//! engine pages read. That engine sits behind one `ArcSwapOption`: a swap is one pointer store, a check in
//! flight finishes on the engine it started with, and the next check sees the new engine whole.
//!
//! Network and cosmetic rules are parsed (`RuleTypes::All`), so the engine can answer `cosmetic` (the CSS selectors,
//! procedural filters and `$generichide` state for one address) and `hidden_selectors` (the generic selectors for
//! the classes and ids a page has). Scriptlet rules come back as one script built from the resources Kotlin loads
//! (`load_resources`: uBO's scriptlets and redirect files, Brave's scriptlets). A `$redirect` or `$redirect-rule` match
//! answers with the named resource; without resources loaded it is a plain block.
//!
//! Pure apart from file I/O: no JVM, so it is unit tested on any host. The JNI exports are in `jni.rs`.

pub mod canary;
pub mod preprocess;

#[cfg(feature = "jni-bridge")]
pub mod jni;

use std::collections::{hash_map::Entry, HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::sync::{Arc, LazyLock};
use std::time::Instant;

use adblock::lists::{
    parse_filter, FilterFormat, FilterParseError, FilterSet, ParseOptions, RuleTypes,
};
use adblock::request::{Request, RequestType};
use adblock::resources::{
    InMemoryResourceStorage, PermissionMask, Resource, ResourceImpl, ResourceStorageBackend,
};
use adblock::Engine;
use arc_swap::ArcSwapOption;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::json;

/// The adblock crate version pinned in Cargo.toml. Written into every engine file: adblock-rust promises no
/// file format across versions, so a file from another version is never loaded, only compiled again.
pub const ADBLOCK_VERSION: &str = "0.13.11";

/// What else shapes an engine file besides the adblock version: the crate features that change how rules parse
/// (`css-validation` turns procedural cosmetic rules into ones the engine keeps). Written next to the version, so a file
/// compiled by a build with other features is compiled again rather than loaded. Bump the number whenever such a
/// feature or parse option changes.
pub const ENGINE_BUILD: &str = "b1 css-validation";

/// The first bytes of Maglev's engine file, before the version line and adblock-rust's own bytes.
/// Version 2: the engine holds cosmetic rules. A version 1 file (network rules only) is refused and the engine
/// is compiled again from the stored texts.
const MAGIC: &[u8; 8] = b"MGLVFLT2";

/// WebView calls `shouldInterceptRequest` on several threads at once, so the engine must be shareable.
/// adblock's `single-thread` feature would make it neither `Send` nor `Sync`; this fails the build if a
/// change of features ever brings it back.
#[allow(dead_code)]
fn assert_engine_is_shareable() {
    fn shareable<T: Send + Sync>() {}
    shareable::<Engine>();
}

/// A filter failure, with one of the codes on `handbook/engine-boundary.md`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FilterError {
    pub code: &'static str,
    pub message: String,
}

impl FilterError {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn to_json(&self) -> String {
        json!({ "ok": false, "code": self.code, "message": self.message }).to_string()
    }
}

/// One list to compile: Kotlin's id for it, where its text is, and how to read it.
#[derive(Debug, Clone, Deserialize)]
pub struct ListSpec {
    pub id: String,
    pub path: String,
    #[serde(default)]
    pub format: String,
    /// A list Maglev ships itself (uBO's own lists). Only these may use scriptlets that need the "trusted" permission.
    #[serde(default)]
    pub trusted: bool,
}

/// The one permission bit Maglev uses: a scriptlet marked `requiresTrust` in uBO's resources carries it, and only a
/// list parsed with it may inject that scriptlet. A custom list the user added is never given it.
pub const TRUSTED: PermissionMask = PermissionMask::from_bits(1);

fn format_of(name: &str) -> FilterFormat {
    if name.eq_ignore_ascii_case("hosts") {
        FilterFormat::Hosts
    } else {
        FilterFormat::Standard
    }
}

fn parse_options(format: FilterFormat, trusted: bool) -> ParseOptions {
    ParseOptions {
        format,
        rule_types: RuleTypes::All,
        permissions: if trusted {
            TRUSTED
        } else {
            PermissionMask::default()
        },
    }
}

fn read_text(path: &str) -> Result<String, FilterError> {
    let bytes = fs::read(path).map_err(|_| {
        FilterError::new(
            "FILTERS_UNREADABLE",
            "A filter list on the phone couldn't be read.",
        )
    })?;
    // A list with a stray invalid byte is still a list: replace it rather than refuse the whole text.
    Ok(String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned()))
}

/// Builds an engine from list texts that are already in memory: `(id, text, format)`.
pub fn compile_texts(lists: &[(&str, &str, &str)]) -> Engine {
    compile_texts_trusted(lists, &[])
}

/// Same, with the lists named in `trusted` parsed with the trusted permission.
pub fn compile_texts_trusted(lists: &[(&str, &str, &str)], trusted: &[&str]) -> Engine {
    let mut set = FilterSet::new(false);
    for (id, text, format) in lists {
        let f = format_of(format);
        set.add_filter_list(preprocess::preprocess(*text).into_owned(), parse_options(f, trusted.contains(id)));
    }
    let mut engine = Engine::new_with_filter_set(set);
    use_loaded_resources(&mut engine);
    engine
}

/// The scriptlet and redirect resources Kotlin loaded from the APK (`load_resources`). An engine doesn't keep them in
/// its file, so each engine, compiled or read back, gets them again.
static RESOURCES: Mutex<Option<Arc<InMemoryResourceStorage>>> = Mutex::new(None);

struct SharedResources(Arc<InMemoryResourceStorage>);

impl ResourceStorageBackend for SharedResources {
    fn get_resource(&self, resource_ident: &str) -> Option<ResourceImpl> {
        self.0.get_resource(resource_ident)
    }
}

fn use_loaded_resources(engine: &mut Engine) {
    let loaded = RESOURCES.lock().clone();
    if let Some(r) = loaded {
        engine.use_resource_storage(SharedResources(r));
    }
}

/// Reads `[Resource]` JSON (adblock-rust's own shape: `name`, `aliases`, `kind`, base64 `content`, `dependencies`,
/// `permission`) and keeps it for every engine built or loaded from now on. Returns how many it holds.
pub fn load_resources(path: &str) -> Result<usize, FilterError> {
    let bytes = fs::read(path).map_err(|_| {
        FilterError::new("FILTERS_UNREADABLE", "The filter resources couldn't be read.")
    })?;
    let list: Vec<Resource> = serde_json::from_slice(&bytes).map_err(|_| {
        FilterError::new("FILTERS_UNREADABLE", "The filter resources couldn't be read.")
    })?;
    let n = list.len();
    let storage = InMemoryResourceStorage::from_resources(list);
    *RESOURCES.lock() = Some(Arc::new(storage));
    Ok(n)
}

/// The line after the magic: the adblock version and [ENGINE_BUILD].
fn header_line() -> String {
    format!("{ADBLOCK_VERSION} {ENGINE_BUILD}")
}

/// Maglev's engine file: magic, the version line ([header_line]), then adblock-rust's own bytes (which carry their
/// own format version and checksum).
fn write_engine(mut out: impl Write, body: &[u8]) -> std::io::Result<()> {
    out.write_all(MAGIC)?;
    writeln!(out, "{}", header_line())?;
    out.write_all(body)
}

pub fn encode(engine: &Engine) -> Vec<u8> {
    let body = engine.serialize();
    let mut out = Vec::with_capacity(MAGIC.len() + header_line().len() + 1 + body.len());
    write_engine(&mut out, &body).expect("writing to a Vec cannot fail");
    out
}

/// Reads an engine file back. Refuses another file, another adblock version or build, or a damaged body.
pub fn decode(bytes: &[u8]) -> Result<Engine, FilterError> {
    decode_owned(bytes.to_vec())
}

fn decode_owned(mut bytes: Vec<u8>) -> Result<Engine, FilterError> {
    let format = || {
        FilterError::new(
            "FILTERS_FORMAT",
            "The saved filter engine is from another version or damaged.",
        )
    };
    let rest = bytes.strip_prefix(MAGIC.as_slice()).ok_or_else(format)?;
    let nl = rest.iter().position(|&b| b == b'\n').ok_or_else(format)?;
    if rest[..nl] != *header_line().as_bytes() {
        return Err(format());
    }
    let mut engine = Engine::default();
    // Move the body to the aligned start of the allocation without retaining a second copy.
    let start = MAGIC.len() + nl + 1;
    bytes.copy_within(start.., 0);
    bytes.truncate(bytes.len() - start);
    // SAFETY: the engine takes sole ownership of this Vec; its byte slice is stable and immutable.
    unsafe { engine.deserialize_from_owner(bytes) }.map_err(|_| format())?;
    use_loaded_resources(&mut engine);
    Ok(engine)
}

/// Writes the engine header and body to `path` through a temp file in the same folder, synced, then renamed over it.
fn write_atomic(path: &str, body: &[u8]) -> Result<(), FilterError> {
    let err = || {
        FilterError::new(
            "FILTERS_WRITE",
            "The filter engine couldn't be saved. The phone may be out of space.",
        )
    };
    let tmp = format!("{path}.tmp");
    let res = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        write_engine(&mut f, body)?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
        return Err(err());
    }
    Ok(())
}

/// The lists parsed with the trusted permission: the ones Kotlin marked, except any list from uBlock Origin's catalog
/// (`ubo:` ids), which a user turns on and Maglev downloads onto that phone. Kotlin never marks one; this holds even if
/// a bug there did, because such a list's rules come from third parties Maglev has not reviewed.
pub(crate) fn trusted_ids(specs: &[ListSpec]) -> Vec<&str> {
    specs
        .iter()
        .filter(|s| s.trusted && !s.id.starts_with("ubo:"))
        .map(|s| s.id.as_str())
        .collect()
}

/// What a compile reports back.
#[derive(Debug, Serialize)]
pub struct Compiled {
    pub epoch: i64,
    pub bytes: usize,
    pub ms: u64,
}

/// The engine pages read. `None` until the first engine goes live.
static ACTIVE: LazyLock<ArcSwapOption<Engine>> = LazyLock::new(ArcSwapOption::empty);

/// The engines compiles built and verified, one per epoch of their job. Each waits here until Kotlin swaps it in
/// (`load` with the same epoch) or drops it because the job was given up. A given-up compile that ends late can't
/// replace the engine of the job that is live now: they have different epochs.
static PENDING: Mutex<Vec<(i64, Arc<Engine>)>> = Mutex::new(Vec::new());

/// Compiles the lists into `out_path`, then proves the file: read back, deserialized, canaries run on the
/// engine that came from the file. Only then is it kept for `load`. Nothing here touches the engine in use.
pub fn compile_to_file(
    epoch: i64,
    specs: &[ListSpec],
    out_path: &str,
) -> Result<Compiled, FilterError> {
    let started = Instant::now();
    // FilterSet owns the processed lists. Move each plain list into it directly and
    // drop each conditional list's raw text before reading the next file.
    let trusted = trusted_ids(specs);
    let mut set = FilterSet::new(false);
    for spec in specs {
        let text = preprocess::preprocess(read_text(&spec.path)?).into_owned();
        let opts = parse_options(format_of(&spec.format), trusted.contains(&spec.id.as_str()));
        set.add_filter_list(text, opts);
    }
    let built = Engine::new_with_filter_set(set);
    // Resources are not serialized. decode() attaches them to the verified engine.
    let body = built.serialize();
    drop(built);
    write_atomic(out_path, &body)?;
    drop(body);
    let written = fs::read(out_path).map_err(|_| {
        FilterError::new("FILTERS_WRITE", "The filter engine couldn't be read back.")
    })?;
    let bytes = written.len();
    let engine = decode_owned(written)?;
    let ids: Vec<&str> = specs.iter().map(|s| s.id.as_str()).collect();
    canary::run(&engine, &ids).map_err(|m| FilterError::new("FILTERS_CANARY", m))?;
    {
        let mut p = PENDING.lock();
        p.retain(|(e, _)| *e != epoch);
        p.push((epoch, Arc::new(engine)));
    }
    Ok(Compiled {
        epoch,
        bytes,
        ms: started.elapsed().as_millis() as u64,
    })
}

/// Puts an engine in use: the one the compile of `epoch` kept, or else the file at `path`. One pointer swap.
pub fn load(path: &str, epoch: i64) -> Result<usize, FilterError> {
    let kept = {
        let mut p = PENDING.lock();
        match p.iter().position(|(e, _)| *e == epoch && epoch >= 0) {
            Some(i) => Some(p.remove(i).1),
            None => None,
        }
    };
    let size = fs::metadata(path).map(|m| m.len() as usize).unwrap_or(0);
    let engine = match kept {
        Some(e) => e,
        None => {
            let bytes = fs::read(path).map_err(|_| {
                FilterError::new("FILTERS_FORMAT", "The saved filter engine is missing.")
            })?;
            Arc::new(decode_owned(bytes)?)
        }
    };
    ACTIVE.store(Some(engine));
    Ok(size)
}

/// Frees the engine a given-up job kept, if it is still waiting.
pub fn drop_pending(epoch: i64) {
    PENDING.lock().retain(|(e, _)| *e != epoch);
}

/// `nativeFiltersCheck`'s answers.
pub const BLOCK: i32 = 1;
/// A block with a replacement body. Android only needs a second lookup to retrieve that body.
pub const REDIRECT: i32 = 3;
pub const ALLOW: i32 = 0;
/// A blocking rule matched and an exception rule overrode it. Callers that try several request types need this
/// apart from ALLOW: an exception for one type wins, but a type no rule matched must not undo another type's block.
pub const EXCEPTED: i32 = 2;
pub const NO_ENGINE: i32 = -1;
pub const UNREADABLE: i32 = -2;

/// One request against an engine. `should_block` already folds in exceptions, `$important` and
/// `$badfilter`; a `$redirect` match without a resource is a block.
pub fn check_with(engine: &Engine, url: &str, source: &str, kind: &str, method: &str) -> i32 {
    let (kind, second) = match kind {
        "media,xmlhttprequest" => ("media", Some(RequestType::Xmlhttprequest)),
        "other,xmlhttprequest" => ("other", Some(RequestType::Xmlhttprequest)),
        "xmlhttprequest,other" => ("xmlhttprequest", Some(RequestType::Other)),
        _ => (kind, None),
    };
    match Request::new(
        url,
        source,
        kind,
        if method.is_empty() { "GET" } else { method },
    ) {
        Ok(mut req) => {
            let first = verdict(engine, &req);
            let Some(other) = second else { return first };
            if first == EXCEPTED {
                return first;
            }
            // Request::new overrides the caller's type for WebSocket URLs.
            if req.request_type != RequestType::Websocket {
                req.request_type = other;
            }
            first | (verdict(engine, &req) << 2)
        }
        Err(_) => UNREADABLE,
    }
}

fn verdict(engine: &Engine, req: &Request) -> i32 {
    let result = engine.check_network_request(req);
    if result.should_block() {
        match result.redirect.as_deref() {
            Some(url) if url.starts_with("data:") => REDIRECT,
            _ => BLOCK,
        }
    } else if result.exception.is_some() {
        EXCEPTED
    } else {
        ALLOW
    }
}

/// One request against the engine in use.
pub fn check(url: &str, source: &str, kind: &str, method: &str) -> i32 {
    match ACTIVE.load().as_ref() {
        Some(engine) => check_with(engine, url, source, kind, method),
        None => NO_ENGINE,
    }
}

/// The body to serve in place of a blocked request, as a `data:` URL, when the matching rule is a `$redirect` or
/// `$redirect-rule` whose resource is loaded. `None` for a plain block, an allowed request, or a missing resource.
pub fn redirect_with(engine: &Engine, url: &str, source: &str, kind: &str, method: &str) -> Option<String> {
    let req = Request::new(url, source, kind, if method.is_empty() { "GET" } else { method }).ok()?;
    let r = engine.check_network_request(&req);
    if r.should_block() {
        r.redirect.map(|u| as_javascript(&u))
    } else {
        None
    }
}

/// uBO's `.js` redirect files are built with a mime type adblock-rust doesn't know, so a `+js(...)` rule can't run one
/// as a scriptlet (scripts/build-filter-resources.js, `REDIRECT_JS_MIME`). adblock-rust hands such a body back as
/// `application/octet-stream`; nothing else in the resources has that type, so it is served as the script it is.
fn as_javascript(data_url: &str) -> String {
    match data_url.strip_prefix("data:application/octet-stream;") {
        Some(rest) => format!("data:application/javascript;{rest}"),
        None => data_url.to_string(),
    }
}

pub fn redirect(url: &str, source: &str, kind: &str, method: &str) -> Option<String> {
    ACTIVE
        .load()
        .as_ref()
        .and_then(|e| redirect_with(e, url, source, kind, method))
}

/// The address a main-frame navigation should go to instead, when a `$removeparam` rule strips something. `None` when
/// the address stays as it is (or the request is blocked, which is judged elsewhere).
pub fn rewrite_with(engine: &Engine, url: &str, source: &str) -> Option<String> {
    let req = Request::new(url, source, "document", "GET").ok()?;
    let r = engine.check_network_request(&req);
    if r.should_block() {
        return None;
    }
    r.rewritten_url.filter(|u| u != url)
}

pub fn rewrite(url: &str, source: &str) -> Option<String> {
    ACTIVE.load().as_ref().and_then(|e| rewrite_with(e, url, source))
}

/// A single parsed scriptlet call from `adblock-rust`'s `injected_script`.
/// Emitted only when every call block matches `<ident>(<json-string>, ...)` so callers can run
/// safe isolated-world scriptlets without `eval()` and fall back to `script` otherwise.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ScriptCall {
    pub name: String,
    pub args: Vec<String>,
}

/// What a frame needs to hide things: the answer to `nativeFiltersCosmetic`.
#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Cosmetic {
    /// False when no engine is in use yet. The caller must not remember such an answer.
    pub ready: bool,
    /// CSS selectors to hide with `display:none!important`.
    pub hide: Vec<String>,
    /// JSON strings, each `{"selector":[{"type","arg"}],"action":{"type","arg"}?}`, for the procedural runner.
    pub procedural: Vec<String>,
    /// Class and id selectors the generic hider must hand back to `hidden_selectors`.
    pub exceptions: Vec<String>,
    /// A `$generichide` exception matches: the page asks for no generic selectors.
    pub generichide: bool,
    /// The scriptlets to run in the page's world before its own scripts, as one piece of JavaScript. Empty when none
    /// match or when the resources they need aren't loaded.
    pub script: String,
    /// Structured scriptlet calls parsed from `injected_script` when every trailing call block matches
    /// the safe `<ident>(<json-string>, ...)` grammar. Empty (omitted) otherwise; `script` is always kept.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub script_calls: Vec<ScriptCall>,
}

fn is_ident(s: &str) -> bool {
    let mut chars = s.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !(first.is_ascii_alphabetic() || first == '_' || first == '$') {
        return false;
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
}

fn parse_call_expr(expr: &str) -> Option<ScriptCall> {
    let expr = expr.trim();
    let expr = expr.strip_suffix(';').unwrap_or(expr).trim();
    let expr = expr.strip_suffix(')')?;
    let open = expr.find('(')?;
    let name = expr[..open].trim();
    if !is_ident(name) {
        return None;
    }
    let inner = expr[open + 1..].trim();
    let args: Vec<String> = if inner.is_empty() {
        Vec::new()
    } else {
        serde_json::from_str(&format!("[{inner}]")).ok()?
    };
    Some(ScriptCall {
        name: name.to_string(),
        args,
    })
}

/// Parses trailing `try {\n<ident>(<json-strings>)\n} catch ( e ) { }` blocks from `adblock-rust`'s
/// `injected_script`. Returns empty if any trailing block doesn't match the strict grammar, so callers
/// fall back to `script` without dropping a rule.
pub(crate) fn parse_script_calls(script: &str) -> Vec<ScriptCall> {
    const CATCH: &str = "} catch ( e ) { }";
    const TRY: &str = "try {";
    let mut rest = script.trim_end();
    let mut calls = Vec::new();
    while let Some(before_catch) = rest.strip_suffix(CATCH) {
        let mut pos = before_catch.len();
        let try_at = loop {
            let Some(idx) = before_catch[..pos].rfind(TRY) else {
                return Vec::new();
            };
            let start_ok = idx == 0 || before_catch.as_bytes()[idx - 1] == b'\n';
            let after = idx + TRY.len();
            let end_ok = before_catch
                .as_bytes()
                .get(after)
                .is_some_and(|&b| b == b'\n' || b == b'\r');
            if start_ok && end_ok {
                break idx;
            }
            pos = idx;
        };
        let body = before_catch[try_at + TRY.len()..].trim();
        let Some(call) = parse_call_expr(body) else {
            return Vec::new();
        };
        calls.push(call);
        rest = before_catch[..try_at].trim_end();
    }
    calls.reverse();
    calls
}

fn sorted(set: HashSet<String>) -> Vec<String> {
    let mut v: Vec<String> = set.into_iter().collect();
    v.sort();
    v
}

/// The cosmetic resources of one address against an engine.
pub fn cosmetic_with(engine: &Engine, url: &str) -> Cosmetic {
    let r = engine.url_cosmetic_resources(url);
    let script_calls = parse_script_calls(&r.injected_script);
    Cosmetic {
        ready: true,
        hide: sorted(r.hide_selectors),
        procedural: sorted(r.procedural_actions),
        exceptions: sorted(r.exceptions),
        generichide: r.generichide,
        script: wrap_scriptlets(&r.injected_script),
        script_calls,
    }
}

/// The notice every injected script starts with. uBO's scriptlets are GPL-3.0 and their files carry this header; the
/// script a page gets is built from them, so it carries the header too, once per script rather than once per
/// scriptlet (a page can get dozens). Brave's resources, the other source, are MPL-2.0.
pub const SCRIPTLET_NOTICE: &str = "/*******************************************************************************

    uBlock Origin - a comprehensive, efficient content blocker
    Copyright (C) 2019-present Raymond Hill

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see {http://www.gnu.org/licenses/}.

    Home: https://github.com/gorhill/uBlock

    Also contains resources from https://github.com/brave/adblock-resources
    under the Mozilla Public License 2.0.

*/
";

/// adblock-rust's script is the scriptlets' helper functions, then each `+js(...)` call in its own try/catch, so one
/// that throws doesn't stop the rest. It goes in one function: the helpers' names (`safeSelf`, `setConstant`, ...)
/// stay off the page's `window`, where the page could find or replace them. Strict mode, as uBO's scriptlets are
/// ES module code there: an assignment to an undeclared name throws instead of making a page global. uBO's
/// scriptlets read a `scriptletGlobals` object that uBO's extension normally declares around them (logging and its own
/// file origin); an empty one means "no logger, no extension files", which every scriptlet handles.
fn wrap_scriptlets(script: &str) -> String {
    if script.trim().is_empty() {
        return String::new();
    }
    format!("{SCRIPTLET_NOTICE}(function(){{\n'use strict';\nconst scriptletGlobals = {{}};\n{script}\n}})();\n")
}

/// The cosmetic resources of one address against the engine in use.
pub fn cosmetic(url: &str) -> Cosmetic {
    match ACTIVE.load().as_ref() {
        Some(engine) => {
            let result = cosmetic_with(engine, url);
            #[cfg(any(feature = "jni-bridge", test))]
            remember_exceptions(&result.exceptions);
            result
        }
        None => Cosmetic::default(),
    }
}

#[cfg(any(feature = "jni-bridge", test))]
struct ExceptionSet {
    canonical: Box<str>,
    android: Option<Box<str>>,
    selectors: Arc<HashSet<String>>,
    charge: usize,
}

// Cache only list-derived selectors. Never retain an address, a page's classes or arbitrary JNI input.
#[cfg(any(feature = "jni-bridge", test))]
static EXCEPTIONS: Mutex<Vec<ExceptionSet>> = Mutex::new(Vec::new());

#[cfg(any(feature = "jni-bridge", test))]
fn remember_exceptions(selectors: &[String]) {
    remember_exceptions_in(&EXCEPTIONS, selectors);
}

#[cfg(any(feature = "jni-bridge", test))]
fn remember_exceptions_in(cache: &Mutex<Vec<ExceptionSet>>, selectors: &[String]) {
    const BUDGET: usize = 1024 * 1024;
    if selectors.is_empty() || selectors.len() > 4000 {
        return;
    }
    let Ok(json) = serde_json::to_string(selectors) else { return };
    if json.len() > 256 * 1024 || cached_exceptions(cache, &json).is_some() {
        return;
    }
    let android = json.contains('/').then(|| json.replace('/', "\\/").into_boxed_str());
    let parsed: HashSet<String> = selectors.iter().cloned().collect();
    // Admission budget, not process RSS. Include both encodings and charge two slots per
    // usable entry for hash table slack, in addition to the owned selector strings.
    let charge = json.len()
        + android.as_deref().map_or(0, str::len)
        + parsed.capacity() * 2 * (std::mem::size_of::<String>() + 1)
        + parsed.iter().map(String::capacity).sum::<usize>();
    if charge > BUDGET {
        return;
    }
    let set = ExceptionSet {
        android,
        canonical: json.into_boxed_str(),
        selectors: Arc::new(parsed),
        charge,
    };
    let mut entries = cache.lock();
    if entries.iter().any(|s| s.canonical == set.canonical) {
        return;
    }
    let mut total = charge + entries.iter().map(|s| s.charge).sum::<usize>();
    while entries.len() >= 8 || total > BUDGET {
        total -= entries.remove(0).charge;
    }
    entries.push(set);
}

#[cfg(any(feature = "jni-bridge", test))]
fn cached_exceptions(cache: &Mutex<Vec<ExceptionSet>>, json: &str) -> Option<Arc<HashSet<String>>> {
    cache
        .lock()
        .iter()
        .find(|s| s.canonical.as_ref() == json || s.android.as_deref() == Some(json))
        .map(|s| Arc::clone(&s.selectors))
}

#[cfg(any(feature = "jni-bridge", test))]
fn parse_exceptions(json: &str) -> serde_json::Result<Arc<HashSet<String>>> {
    if json != "[]" {
        if let Some(set) = cached_exceptions(&EXCEPTIONS, json) {
            return Ok(set);
        }
    }
    serde_json::from_str(json).map(Arc::new)
}

/// Stop before JNI makes a second, oversized copy. Always emit complete JSON strings.
#[cfg(any(feature = "jni-bridge", test))]
fn selectors_reply(selectors: Vec<String>) -> String {
    let mut out = String::from(r#"{"ok":true,"selectors":["#);
    for (index, selector) in selectors.into_iter().take(4000).enumerate() {
        if selector.len() > 256 * 1024 {
            break;
        }
        let Ok(encoded) = serde_json::to_string(&selector) else { break };
        if out.len() + encoded.len() + usize::from(index != 0) + 2 > 256 * 1024 {
            break;
        }
        if index != 0 {
            out.push(',');
        }
        out.push_str(&encoded);
    }
    out.push_str("]}");
    out
}

/// The generic selectors for the classes and ids a page has, minus the page's exceptions.
pub fn hidden_selectors_with(
    engine: &Engine,
    classes: &[String],
    ids: &[String],
    exceptions: &HashSet<String>,
) -> Vec<String> {
    engine.hidden_class_id_selectors(classes, ids, exceptions)
}

/// Same, against the engine in use. No engine: nothing to hide.
pub fn hidden_selectors(classes: &[String], ids: &[String], exceptions: &HashSet<String>) -> Vec<String> {
    match ACTIVE.load().as_ref() {
        Some(engine) => hidden_selectors_with(engine, classes, ids, exceptions),
        None => Vec::new(),
    }
}

/// The counts the update checks need for one list text.
#[derive(Debug, Default, Serialize, PartialEq, Eq)]
pub struct Inspect {
    /// Lines adblock-rust reads as a rule of any kind (network or cosmetic).
    pub rules: usize,
    /// Lines that look like rules but don't parse.
    pub bad_lines: usize,
    /// Rules in this text and not in the old one, and the other way round.
    pub added: usize,
    pub removed: usize,
}

/// Counts one list text after `!#if`, and how its rules differ from `old`'s.
pub fn inspect_texts(text: &str, format: &str, old: Option<&str>) -> Inspect {
    let opts = ParseOptions {
        format: format_of(format),
        ..ParseOptions::default()
    };
    let mut out = Inspect::default();
    // The key is the exact trimmed rule text. The value records whether the old list has the rule.
    let mut rules = HashMap::new();
    preprocess::for_each_line(text, |line| {
        let t = line.trim();
        if let Entry::Vacant(rule) = rules.entry(t) {
            match parse_filter(t, false, opts) {
                Ok(_) => {
                    rule.insert(false);
                }
                Err(FilterParseError::Network(_)) | Err(FilterParseError::Cosmetic(_)) => {
                    out.bad_lines += 1;
                }
                // Comments, headers and syntax adblock-rust deliberately leaves out (HTML filters).
                Err(_) => {}
            }
        }
    });
    out.rules = rules.len();
    if let Some(old) = old {
        out.added = out.rules;
        preprocess::for_each_line(old, |line| {
            let t = line.trim();
            match rules.entry(t) {
                // A successful parse is reusable because both lists use the same format and options.
                Entry::Occupied(mut rule) if !*rule.get() => {
                    *rule.get_mut() = true;
                    out.added -= 1;
                }
                Entry::Vacant(rule) if parse_filter(t, false, opts).is_ok() => {
                    rule.insert(true);
                    out.removed += 1;
                }
                _ => {}
            }
        });
    }
    out
}

pub fn inspect(path: &str, format: &str, old_path: &str) -> Result<Inspect, FilterError> {
    let text = read_text(path)?;
    let old = if old_path.is_empty() {
        None
    } else {
        Some(read_text(old_path)?)
    };
    Ok(inspect_texts(&text, format, old.as_deref()))
}

#[cfg(test)]
mod tests;
