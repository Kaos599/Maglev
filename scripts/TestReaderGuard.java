package com.maglev.engine.videosites;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantReadWriteLock;

/** Synthetic tests of the actual reader guard; no Android or network is involved. */
public final class TestReaderGuard {
    private static void check(boolean value) { if (!value) throw new AssertionError(); }
    private static String issue(ReaderGuard guard, ReentrantReadWriteLock lock, String url) {
        lock.readLock().lock();
        try { return guard.issue(url); } finally { lock.readLock().unlock(); }
    }
    private static void rejected(ReaderGuard guard, ReaderGuard.Ticket t, String url, ReaderGuard.Privacy privacy) throws Exception {
        AtomicBoolean called = new AtomicBoolean();
        try {
            guard.run(t, url, privacy, () -> { called.set(true); return null; });
            throw new AssertionError("unsafe read was accepted");
        } catch (ReaderGuard.Rejected expected) { check(!called.get()); }
    }
    public static void main(String[] args) throws Exception {
        ReentrantReadWriteLock lock = new ReentrantReadWriteLock();
        ReaderGuard guard = new ReaderGuard(lock);
        try { guard.issue("https://example.test/a"); throw new AssertionError("match lock required"); }
        catch (IllegalStateException expected) { }
        String oneUse = issue(guard, lock, "https://example.test/a");
        ReaderGuard.Ticket issued = guard.take(oneUse);
        check(issued != null && guard.take(oneUse) == null && guard.take("missing") == null);
        check(guard.run(issued, "https://example.test/a", () -> "regular", () -> 1) == 1);
        String oldest = issue(guard, lock, "https://example.test/old");
        for (int i = 0; i < 64; i++) issue(guard, lock, "https://example.test/" + i);
        check(guard.take(oldest) == null);
        ReaderGuard.Ticket t = guard.take(issue(guard, lock, "https://example.test/a"));
        AtomicInteger cacheCalls = new AtomicInteger(), joinCalls = new AtomicInteger();
        check(ReaderGuard.cached(true, true, () -> { cacheCalls.incrementAndGet(); return "cached"; }) == null);
        check(ReaderGuard.running(true, () -> { joinCalls.incrementAndGet(); return "running"; }) == null);
        check(cacheCalls.get() == 0 && joinCalls.get() == 0);
        check("cached".equals(ReaderGuard.cached(false, true, () -> { cacheCalls.incrementAndGet(); return "cached"; })));
        check(ReaderGuard.cached(false, false, () -> { cacheCalls.incrementAndGet(); return "cached"; }) == null);
        check("running".equals(ReaderGuard.running(false, () -> { joinCalls.incrementAndGet(); return "running"; })));
        check(cacheCalls.get() == 1 && joinCalls.get() == 1);
        check(guard.run(t, "https://example.test/a", () -> "regular", () -> 42) == 42);
        rejected(guard, t, "https://example.test/b", () -> "regular");
        rejected(guard, t, "https://example.test/a", () -> "private");
        rejected(guard, t, "https://example.test/a", () -> "unknown");
        rejected(guard, t, "https://example.test/a", () -> null);
        rejected(guard, t, "https://example.test/a", () -> { throw new IllegalStateException(); });
        lock.writeLock().lock();
        try { guard.rotate(); } finally { lock.writeLock().unlock(); }
        rejected(guard, t, "https://example.test/a", () -> "regular");
        lock.writeLock().lock();
        try { guard.rotate(); } finally { lock.writeLock().unlock(); }
        rejected(guard, t, "https://example.test/a", () -> "regular");
        ReaderGuard.Ticket current = guard.take(issue(guard, lock, "https://example.test/a"));
        CountDownLatch entered = new CountDownLatch(1), release = new CountDownLatch(1);
        AtomicBoolean failed = new AtomicBoolean();
        Thread reader = new Thread(() -> {
            try { guard.run(current, "https://example.test/a", () -> "regular", () -> {
                entered.countDown(); release.await(); return null;
            }); } catch (Exception e) { failed.set(true); }
        });
        reader.start();
        try {
            check(entered.await(2, TimeUnit.SECONDS));
            boolean got = lock.writeLock().tryLock();
            if (got) lock.writeLock().unlock();
            check(!got);
        } finally { release.countDown(); reader.join(2000); }
        check(!reader.isAlive() && !failed.get());
        System.out.println("reader guard: passed");
    }
}
