//! Governance passes: Wi-Fi only, VPN, offline and storage tags pause and release downloads.

use super::dispatch::block_event;
use super::*;

/// The steps of one pass, which moves many downloads. Each save writes and flushes the whole list, so the pass saves once
/// when it is done. Killed before that, Maglev finds the list from before the pass, and the next start applies the rules
/// to it again under its startup hold. Each step still writes its own sidecar, so no bytes are lost.
struct Pass<'a> {
    list: &'a Arc<Downloads>,
    unsaved: bool,
}

impl<'a> Pass<'a> {
    fn new(list: &'a Arc<Downloads>) -> Self {
        Pass { list, unsaved: false }
    }

    /// `Downloads::dispatch_if`, saved by `finish`.
    fn step(&mut self, id: &str, tag: Option<&str>, prepare: impl FnOnce(&mut DlRecord) -> Option<Event>) -> Option<State> {
        let (state, _, changed, _) = self.list.step_unsaved(id, tag, None, |_| true, |rec, _| prepare(rec))?;
        self.unsaved |= changed;
        Some(state)
    }

    fn finish(self) {
        if self.unsaved {
            self.list.save();
        }
    }
}

impl Downloads {
    // ---- governance ---------------------------------------------------------------------------------------------------

    pub fn set_blocked(self: &Arc<Self>, blocked: &[String]) {
        *self.blocked.lock() = download_tags(blocked);
        self.govern();
    }

    /// Applies holds without releasing paused downloads or pumping the queue.
    pub(crate) fn enforce_blocks(self: &Arc<Self>, blocked: &[String]) {
        let tags = download_tags(blocked);
        let has_holds = !tags.is_empty();
        *self.blocked.lock() = tags;
        if has_holds {
            let ids: Vec<_> = self.inner.lock().records.keys().cloned().collect();
            let mut pass = Pass::new(self);
            for id in ids {
                self.apply_governance_hold(&mut pass, &id);
            }
            pass.finish();
        }
    }

    fn apply_governance_hold(&self, pass: &mut Pass, id: &str) {
        let Some(state) = self.state_of(id) else { return };
        if let Some((ev, tag)) = gov_event(state, &self.blocked_for(id)) {
            pass.step(id, Some(tag.as_str()), |rec| Some(block_event(rec, ev, Event::UserPause)));
        }
    }

    /// Starts queued downloads when a slot is free.
    pub fn pump(self: &Arc<Self>) {
        self.govern();
    }

    /// One governance pass: block or clear by the engine's reasons, restart dead tasks, fill free slots.
    pub fn govern(self: &Arc<Self>) {
        let blocked = self.blocked.lock().clone();
        let mut pass = Pass::new(self);

        // Snapshot the facts, then act without holding the lock.
        struct Fact {
            id: String,
            state: State,
            tag: Option<String>,
            dead: bool,
            added_at: i64,
            folder: String,
            name: String,
            delivery_tree: Option<String>,
            size: Option<u64>,
            held: u64,
            allowed: bool,
            no_access: bool,
        }
        let facts: Vec<Fact> = {
            let inner = self.inner.lock();
            // A file that ends during a shutdown still gets here. The shutdown has stopped the others by then, which
            // looks like a crash below and would be saved as an error.
            if inner.closing {
                return;
            }
            inner
                .records
                .values()
                .map(|r| (r, inner.write_budget(r)))
                .map(|(r, (size, held))| Fact {
                    id: r.id.clone(),
                    state: r.state,
                    tag: r.paused_tag.clone(),
                    dead: r.state == State::Downloading
                        && inner
                            .live
                            .get(&r.id)
                            .map(|l| l.task.as_ref().map(|t| t.is_finished()).unwrap_or(true))
                            .unwrap_or(true),
                    added_at: r.added_at,
                    // Admission reads paused destinations, and storage errors check whether the card was removed.
                    folder: match r.state {
                        State::Paused(_) | State::Error(DlError::StorageUnavailable | DlError::Permission) => r.folder.clone(),
                        _ => String::new(),
                    },
                    name: if r.state == State::Paused(PauseReason::Storage) { r.name.clone() } else { String::new() },
                    delivery_tree: if matches!(r.state, State::Paused(_)) { r.delivery_tree.clone() } else { None },
                    size,
                    held,
                    allowed: r.allowed_anyway,
                    no_access: waits_for_access(r),
                })
                .collect()
        };

        // Downloads whose rule (other than storage) no longer applies, with the reason they were paused for.
        let mut lifted: Vec<(&Fact, PauseReason)> = Vec::new();
        for f in &facts {
            match f.state {
                State::Downloading => {
                    if f.dead {
                        // The task ended without a state change (a panic). Do not leave the download spinning.
                        pass.step(&f.id, None, |_| Some(Event::Transient { attempts: MAX_ATTEMPTS }));
                    }
                }
                // It failed while the card was going. It waits for the card like the others.
                State::Error(DlError::StorageUnavailable | DlError::Permission) if card_is_out(Path::new(&f.folder)) => {
                    pass.step(&f.id, None, |_| Some(Event::CardOut));
                }
                State::Paused(r) if r != PauseReason::User && r != PauseReason::Storage => {
                    let mine = effective_blocked(f.allowed, &blocked);
                    let still = f.tag.as_ref().map(|t| mine.contains(t)).unwrap_or(false);
                    // The startup hold never takes over a rule's own tag, as `scheduler::plan` does for torrents: a
                    // download Wi-Fi only held when the app closed keeps `wifi_only` while the hold is on top, so the
                    // lift that later lets it go is a rule's lift, which is admitted below. Cleared here, the second
                    // pass would pause it again as `startup`, and the hold's lift starts it with no check of the room.
                    let startup_keeps = f.tag.as_deref().is_some_and(|t| t != crate::engine::STARTUP_HOLD)
                        && top_block(&mine).map(String::as_str) == Some(crate::engine::STARTUP_HOLD);
                    if !still && !startup_keeps {
                        lifted.push((f, r));
                    }
                }
                _ => {}
            }
        }

        // Storage pauses clear on their own once the governance tag is gone and the space is back: the same room a
        // resume asks for (`resume_fits_space`), not the engine's 200 MB floor, or the download would write into the
        // band under the reserve until the guard paused it again. Under the resume admission's lock, counting the
        // transfers writing now or next, so a resume can't take the same room meanwhile. Each download let go is
        // counted with the writers before the next check, so one pass can't let several go that only fit one at a
        // time.
        //
        // A rule other than storage lifting (Wi-Fi is back, the schedule opens) lets a download write again with no tap,
        // so it is admitted the same way, under the same lock, before it is let go: without the room it goes to
        // Paused(Storage) and comes back by the clear below, like a resume that found no room. Startup also
        // rechecks staged destinations.
        let tagged = blocked.iter().any(|t| reason_for_tag(t) == PauseReason::Storage);
        let storage_held: Vec<&Fact> =
            facts.iter().filter(|f| f.state == State::Paused(PauseReason::Storage)).collect();
        let clears = !tagged && !storage_held.is_empty();
        if !lifted.is_empty() || clears {
            let _admission = self.admission();
            // The torrents are read once for the pass (each torrent's stats and each folder's stat cost something);
            // the link downloads are read again after each one let go, so it counts only when it takes a slot free
            // now, the way `writer_rows` counts the queue: one that waits past the slot limit writes nothing yet.
            let torrents = self.torrent_rows();
            let rows = |s: &Self| {
                let mut w = s.writer_rows(None);
                w.extend(torrents.iter().cloned());
                w
            };
            let mut writers = rows(self);
            // The startup hold's lifts first, then oldest first, as the queue starts them. Those put back what was
            // running before the engine started. Each lift checked below must count them. If let go
            // after a newer checked lift, one would start next to it with no room counted for it.
            let startup_last = |f: &Fact| f.tag.as_deref() != Some(crate::engine::STARTUP_HOLD);
            lifted.sort_by(|a, b| (startup_last(a.0), a.0.added_at, &a.0.id).cmp(&(startup_last(b.0), b.0.added_at, &b.0.id)));
            for (f, r) in lifted {
                let folder = Path::new(&f.folder);
                // An independent destination may have filled while the app was stopped.
                // Startup writers already appear in writers, so exclude this row from its own debt.
                let startup = f.tag.as_deref() == Some(crate::engine::STARTUP_HOLD);
                let target = self.download_target(f.delivery_tree.as_deref());
                let checked = (!startup || target.is_some() || Self::picked_root(folder).is_some()
                    || self.target_bytes(folder).is_some()) && self.gov_allows_for(&f.id);
                let others = if startup && checked {
                    self.others_need(folder, Some(&f.id), target.as_ref())
                } else {
                    self.bound_debt(folder, writers.iter(), target.as_ref())
                };
                if checked && self.resume_bound(folder, f.size, f.held, others, tagged, target.as_ref()).held {
                    pass.step(&f.id, Some(crate::scheduler::TAG_STORAGE_FULL), |rec| {
                        (rec.state == State::Paused(r)).then_some(Event::UserResumeBlocked(PauseReason::Storage))
                    });
                    continue;
                }
                if pass.step(&f.id, None, |_| Some(Event::GovClear(r))) == Some(State::Queued) {
                    writers = rows(self);
                }
            }
            for f in storage_held.into_iter().filter(|_| clears) {
                // Not while the startup hold is on: cleared here, the second pass below pauses it again as `startup`,
                // and the hold's lift then starts it with no check of the room. Held as Storage full, it is checked
                // by this clear after the hold lifts.
                if self.blocked_for(&f.id).iter().any(|t| t == crate::engine::STARTUP_HOLD) {
                    continue;
                }
                let folder = Path::new(&f.folder);
                let target = self.download_target(f.delivery_tree.as_deref());
                let others = self.bound_debt(folder, writers.iter(), target.as_ref());
                let closed = f.no_access && (crate::folder_access::must_wait_lately(folder) || own_part_refused(folder, &f.name));
                // Without the card the figures are those of the drive that its folder's name is on.
                if self.state_of(&f.id) == Some(State::Paused(PauseReason::Storage))
                    && !closed
                    && !card_is_out(folder)
                    && !self.resume_bound(folder, f.size, f.held, others, false, target.as_ref()).held
                {
                    pass.step(&f.id, None, |_| Some(Event::GovClear(PauseReason::Storage)));
                    writers = rows(self);
                } else {
                    // Still held, perhaps for the other reason by now: the card is back but full, or it was taken out.
                    self.update(&f.id, |r, _| {
                        if r.state == State::Paused(PauseReason::Storage) { self.note_storage_hold(r, None, closed); }
                    });
                }
            }
        }

        // Second pass, on the states the first pass left: a download that is working, waiting or probing while a tag
        // still blocks is paused for the top tag. This catches a download that a cleared reason just put back in
        // the queue while another reason still applies, and one that `resume` just woke up.
        if !blocked.is_empty() {
            for f in &facts {
                self.apply_governance_hold(&mut pass, &f.id);
            }
        }

        // Queued downloads start in `added_at` order while slots are free and nothing blocks.
        {
            let mut queued: Vec<(i64, String)> = facts
                .into_iter()
                .filter(|f| matches!(f.state, State::Queued) || self.state_of(&f.id) == Some(State::Queued))
                .filter(|f| self.gov_allows_for(&f.id))
                .map(|f| (f.added_at, f.id))
                .collect();
            queued.sort();
            queued.dedup();
            for (_, id) in queued {
                // The destination can fill while a download waits for a slot.
                let _admission = self.admission();
                let _start = self.start_lock.lock();
                if !self.has_free_slot(&self.inner.lock()) {
                    break;
                }
                if self.state_of(&id) != Some(State::Queued) || !self.gov_allows_for(&id) {
                    continue;
                }
                let event = if self.resume_admission(&id).held {
                    Event::GovBlock(PauseReason::Storage)
                } else {
                    Event::SlotFree { gov_allows: true }
                };
                pass.step(&id, None, |r| (r.state == State::Queued && !r.start_paused).then_some(event));
            }
        }
        // Last, with the admission lock let go: a flush can take long, and a resume must not wait behind it.
        pass.finish();
    }
}
