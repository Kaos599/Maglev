use tokio::runtime::{Handle, RuntimeFlavor};

/// Keep synchronous saves ordered while letting Tokio replace a worker during disk I/O.
pub(crate) fn on_disk<T>(save: impl FnOnce() -> T) -> T {
    if Handle::try_current().is_ok_and(|rt| rt.runtime_flavor() == RuntimeFlavor::MultiThread) {
        tokio::task::block_in_place(save)
    } else {
        save()
    }
}

#[cfg(test)]
mod tests {
    use super::on_disk;

    #[tokio::test(flavor = "multi_thread", worker_threads = 1)]
    async fn saves_leave_the_worker_available() {
        tokio::spawn(async {
            on_disk(|| {
                let (tx, rx) = std::sync::mpsc::channel();
                tokio::spawn(async move { tx.send(42).unwrap() });
                assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap(), 42);
            });
        }).await.unwrap();
    }

    #[tokio::test]
    async fn saves_also_run_inline_on_single_thread_runtimes() {
        assert_eq!(on_disk(|| 42), 42);
    }
}
