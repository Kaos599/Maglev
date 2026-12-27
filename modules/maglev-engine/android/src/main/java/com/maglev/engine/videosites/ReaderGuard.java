package com.maglev.engine.videosites;

import java.util.UUID;
import java.util.LinkedHashMap;
import java.util.concurrent.locks.ReentrantReadWriteLock;

/** Binds a specific match to one URL and one reader while excluding reader swaps. */
final class ReaderGuard {
    interface Privacy { String status(); }
    interface Work<T> { T run() throws Exception; }
    interface Lookup<T> { T get(); }
    static final class Rejected extends Exception { }
    static final class Ticket {
        private final ReaderGuard owner;
        private final String generation;
        private final String url;
        private Ticket(ReaderGuard owner, String generation, String url) {
            this.owner = owner; this.generation = generation; this.url = url;
        }
    }

    private final ReentrantReadWriteLock lock;
    private String generation = UUID.randomUUID().toString();
    private final LinkedHashMap<String, Ticket> tickets = new LinkedHashMap<>();

    ReaderGuard(ReentrantReadWriteLock lock) { this.lock = lock; }

    /** Unbound cache and running reads cannot answer a match-directed request. */
    static <T> T cached(boolean bound, boolean eligible, Lookup<T> lookup) {
        return !bound && eligible ? lookup.get() : null;
    }

    static <T> T running(boolean bound, Lookup<T> lookup) {
        return !bound ? lookup.get() : null;
    }

    private Ticket ticket(String url) {
        if (url == null || url.isEmpty()) throw new IllegalArgumentException("empty URL");
        lock.readLock().lock();
        try { return new Ticket(this, generation, url); }
        finally { lock.readLock().unlock(); }
    }

    String issue(String url) {
        if (lock.getReadHoldCount() == 0) throw new IllegalStateException("match read lock required");
        Ticket value = ticket(url);
        synchronized (tickets) {
            if (tickets.size() >= 64) tickets.remove(tickets.keySet().iterator().next());
            String id = UUID.randomUUID().toString();
            tickets.put(id, value);
            return id;
        }
    }

    Ticket take(String id) { synchronized (tickets) { return tickets.remove(id); } }

    /** Called before any attempted change, under the same write lock as the reader. */
    void rotate() {
        if (!lock.isWriteLockedByCurrentThread()) throw new IllegalStateException("reader write lock required");
        generation = UUID.randomUUID().toString();
    }

    <T> T run(Ticket ticket, String url, Privacy privacy, Work<T> work) throws Exception {
        lock.readLock().lock();
        try {
            if (ticket == null || ticket.owner != this || !ticket.generation.equals(generation) || !ticket.url.equals(url))
                throw new Rejected();
            final String status;
            try { status = privacy.status(); } catch (Throwable unavailable) { throw new Rejected(); }
            if (!"regular".equals(status)) throw new Rejected();
            return work.run();
        } finally { lock.readLock().unlock(); }
    }
}
