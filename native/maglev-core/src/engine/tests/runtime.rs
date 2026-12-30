use super::{shared_runtime, worker_count, MAX_BLOCKING_THREADS};
use std::num::NonZeroUsize;
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

#[test]
fn workers_follow_available_cores_and_memory_budget() {
    for (cores, normal, low) in [
        (1, 2, 2),
        (2, 2, 2),
        (3, 3, 3),
        (4, 4, 4),
        (5, 5, 4),
        (8, 6, 4),
        (16, 6, 4),
    ] {
        let n = NonZeroUsize::new(cores).unwrap();
        assert_eq!(worker_count(Ok(n), false), normal);
        assert_eq!(worker_count(Ok(n), true), low);
    }
    for low in [false, true] {
        assert_eq!(
            worker_count(Err(std::io::ErrorKind::Unsupported.into()), low),
            2
        );
    }
}

// The test thread releases the blocking calls independently of the runtime.
// A stalled runtime therefore fails the test without also hanging teardown.
#[test]
fn loopback_progress_during_blocking_handoffs() {
    for workers in [2, 4, 6] {
        let rt = shared_runtime(workers).unwrap();
        assert_eq!(rt.metrics().num_workers(), workers);
        let (started, ready) = mpsc::channel();
        let mut releases = Vec::new();
        for _ in 0..MAX_BLOCKING_THREADS {
            let (release, wait) = mpsc::channel::<()>();
            releases.push(release);
            let started = started.clone();
            rt.spawn(async move {
                tokio::task::block_in_place(|| {
                    started.send(()).unwrap();
                    let _ = wait.recv();
                });
            });
        }
        let deadline = Duration::from_secs(10);
        for _ in &releases {
            ready.recv_timeout(deadline).unwrap();
        }
        let (sent, received) = mpsc::channel();
        rt.spawn(async move {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let mut client = TcpStream::connect(listener.local_addr().unwrap())
                .await
                .unwrap();
            let (mut server, _) = listener.accept().await.unwrap();
            server.write_all(b"video").await.unwrap();
            let mut buf = [0; 5];
            client.read_exact(&mut buf).await.unwrap();
            sent.send(buf).unwrap();
        });
        assert_eq!(received.recv_timeout(deadline).unwrap(), *b"video");
        drop(releases);
    }
}

// Manual comparison only. No machine-dependent timing threshold in CI.
// cargo test --lib compare_loopback_under_download_load -- --ignored --nocapture
#[test]
#[ignore = "local runtime latency comparison"]
fn compare_loopback_under_download_load() {
    let workers = worker_count(
        std::thread::available_parallelism(),
        crate::http_dl::stream::low_memory(),
    );
    for round in 0..12 {
        for baseline in [round % 2 == 0, round % 2 != 0] {
            let rt = if baseline {
                tokio::runtime::Builder::new_multi_thread()
                    .worker_threads(2)
                    .enable_all()
                    .build()
                    .unwrap()
            } else {
                shared_runtime(workers).unwrap()
            };
            let (p99, worst, chunks_per_sec) = rt.block_on(tokio_bench());
            println!("round={round} baseline={baseline} workers={} p99_us={p99} worst_us={worst} chunks_per_sec={chunks_per_sec}", rt.metrics().num_workers());
        }
    }
}

// Four continuous HTTP responses, piece checks and simulated storage waits.
// Probe a separate persistent loopback connection on the same runtime.
async fn tokio_bench() -> (u128, u128, usize) {
    tokio::time::timeout(Duration::from_secs(30), measure())
        .await
        .unwrap()
}

async fn measure() -> (u128, u128, usize) {
    use sha1w::ISha1;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
    use std::sync::Arc;
    const SIZE: usize = 256 * 1024;
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let mut player = TcpStream::connect(addr).await.unwrap();
    let (mut server, _) = listener.accept().await.unwrap();
    let mut tasks = tokio::task::JoinSet::new();
    let stop = Arc::new(AtomicBool::new(false));
    tasks.spawn(async move {
        while let Ok(n) = server.read_u8().await {
            server.write_all(&[n; 16 * 1024]).await.unwrap();
        }
    });
    let chunks = Arc::new(AtomicUsize::new(0));
    let client = librqbit::maglev_tls::client_builder()
        .no_proxy()
        .build()
        .unwrap();
    let (started, mut ready) = tokio::sync::mpsc::channel(4);
    for _ in 0..4 {
        let (client, chunks, started) = (client.clone(), chunks.clone(), started.clone());
        let done = stop.clone();
        tasks.spawn(async move {
            let mut response = client
                .get(format!("http://{addr}/part"))
                .send()
                .await
                .unwrap()
                .error_for_status()
                .unwrap();
            let mut piece = sha1w::Sha1::new();
            let mut remaining = SIZE;
            let mut first = true;
            while !done.load(Relaxed) {
                let mut data = response
                    .chunk()
                    .await
                    .unwrap()
                    .expect("download ended early");
                while !data.is_empty() {
                    let part = data.split_to(remaining.min(data.len()));
                    piece.update(&part);
                    remaining -= part.len();
                    if remaining == 0 {
                        std::hint::black_box(piece.finish());
                        piece = sha1w::Sha1::new();
                        remaining = SIZE;
                        tokio::task::block_in_place(|| {
                            std::thread::sleep(Duration::from_millis(4))
                        });
                        chunks.fetch_add(1, Relaxed);
                        if first {
                            started.send(()).await.unwrap();
                            first = false;
                        }
                    }
                }
            }
        });
        let (stream, _) = listener.accept().await.unwrap();
        tasks.spawn(async move {
            use tokio::io::{AsyncBufReadExt, BufReader};
            let mut stream = BufReader::new(stream);
            let mut line = String::new();
            while stream.read_line(&mut line).await.unwrap() != 0 && line != "\r\n" {
                line.clear();
            }
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n")
                .await
                .unwrap();
            let body = vec![1; SIZE];
            while stream.write_all(&body).await.is_ok() {}
        });
    }
    drop(started);
    for _ in 0..4 {
        ready.recv().await.unwrap();
    }
    let start = chunks.load(Relaxed);
    let began = Instant::now();
    let mut buf = [0; 16 * 1024];
    let mut times = Vec::new();
    for i in 0..500 {
        std::thread::sleep(Duration::from_millis(2));
        let t = Instant::now();
        player.write_u8(i as u8).await.unwrap();
        player.read_exact(&mut buf).await.unwrap();
        assert_eq!(buf[0], i as u8);
        times.push(t.elapsed().as_micros());
    }
    let rate = (chunks.load(Relaxed) - start) as f64 / began.elapsed().as_secs_f64();
    stop.store(true, Relaxed);
    drop(player);
    while let Some(result) = tasks.join_next().await {
        result.unwrap();
    }
    times.sort_unstable();
    (times[494], times[499], rate as usize)
}
