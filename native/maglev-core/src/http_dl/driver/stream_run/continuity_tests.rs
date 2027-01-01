use super::*;
use std::cell::RefCell;
use std::future::ready;
use std::io::Cursor;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

fn run<T>(future: impl Future<Output = T>) -> T {
    match pin!(future).poll(&mut Context::from_waker(Waker::noop())) {
        Poll::Ready(value) => value,
        Poll::Pending => panic!("controlled fetch should complete immediately"),
    }
}

fn held() -> Checkpoint {
    Checkpoint { done: 3, bytes: 6, total: 5, last_len: Some(2) }
}

#[test]
fn matching_prefix_never_changes_the_original_track_length() {
    let old = Checkpoint { done: 2, bytes: 4, total: 6, last_len: Some(2) };
    for candidate in [2, 5, 7] {
        let mut local = Cursor::new(b"a1a2");
        assert_eq!(run(verify(&mut local, old, candidate, 0, |i| {
            ready(Ok::<_, ()>([b"a1", b"a2"][i].to_vec()))
        })), Err(Failure::Mismatch), "{candidate} segments");
    }
}

#[test]
fn matching_total_keeps_exact_checkpoint() {
    let mut local = Cursor::new(b"I0a1a2");
    let items = [b"I0", b"a1", b"a2", b"a3", b"a4"];
    let result = run(verify(&mut local, held(), items.len(), 1, |i| {
        ready(Ok::<_, ()>(items[i].to_vec()))
    }));
    assert_eq!(result, Ok(VerifiedPosition { done: 3, bytes: 6, last_len: 2 }));
}

#[test]
fn moved_packet_numbers_are_the_same_bytes_and_anything_else_is_not() {
    let packet = |number: u8, fill: u8| {
        let mut p = vec![fill; 188];
        p[..4].copy_from_slice(&[0x47, 0, 1, 0x10 | number]);
        p
    };
    let sent = [[packet(0, 1), packet(1, 2)].concat(), [packet(0, 3), packet(1, 4)].concat()];
    let old = Checkpoint { done: 2, bytes: 4 * 188, total: 2, last_len: Some(2 * 188) };
    let mut saved = [sent[0].clone(), packet(2, 3), packet(3, 4)].concat();
    let check = |local: &[u8]| run(verify(&mut Cursor::new(local), old, 2, 0, |i| ready(Ok::<_, ()>(sent[i].clone()))));
    assert_eq!(check(&saved), Ok(VerifiedPosition { done: 2, bytes: 4 * 188, last_len: 2 * 188 }));
    assert_eq!(check(&sent.concat()), Ok(VerifiedPosition { done: 2, bytes: 4 * 188, last_len: 2 * 188 }));
    saved[3 * 188 + 100] ^= 1;
    assert_eq!(check(&saved), Err(Failure::Mismatch));
}

#[test]
fn matching_tail_does_not_authorize_different_prefix() {
    let mut local = Cursor::new(b"I0x1a2");
    let items = [b"I0", b"a1", b"a2", b"a3", b"a4"];
    let result = run(verify(&mut local, held(), items.len(), 1, |i| {
        ready(Ok::<_, ()>(items[i].to_vec()))
    }));
    assert_eq!(result, Err(Failure::Mismatch));
    assert_eq!(local.into_inner(), b"I0x1a2");
}

#[test]
fn invalid_metadata_precedes_network() {
    for checkpoint in [
        Checkpoint { done: 1, ..held() },
        Checkpoint { done: 6, ..held() },
        Checkpoint { last_len: Some(0), ..held() },
        Checkpoint { last_len: Some(7), ..held() },
    ] {
        let mut local = Cursor::new(b"I0a1a2");
        assert_eq!(
            run(verify(&mut local, checkpoint, 5, 1, |_| -> std::future::Ready<Result<Vec<u8>, ()>> {
                panic!("bad checkpoint must be refused before fetching");
            })),
            Err(Failure::Mismatch)
        );
    }
}

#[test]
fn rejects_uncommitted_tail_and_wrong_last_item_length() {
    let items = [b"I0", b"a1", b"a2", b"a3", b"a4"];
    for (bytes, saved) in [
        (&b"I0a1a2tail"[..], held()),
        (&b"I0a1a2"[..], Checkpoint { last_len: Some(1), ..held() }),
    ] {
        assert_eq!(
            run(verify(&mut Cursor::new(bytes), saved, 5, 1, |i| {
                ready(Ok::<_, ()>(items[i].to_vec()))
            })),
            Err(Failure::Mismatch)
        );
    }
}

#[test]
fn propagates_fetch_failure_without_visiting_later_items() {
    let requests = RefCell::new(vec![]);
    let result = run(verify(&mut Cursor::new(b"I0a1a2"), held(), 5, 1, |i| {
        requests.borrow_mut().push(i);
        ready(if i == 1 { Err("expired") } else { Ok(b"I0".to_vec()) })
    }));
    assert_eq!(result, Err(Failure::Fetch("expired")));
    assert_eq!(requests.into_inner(), [0, 1]);
}

#[test]
fn tolerates_missing_legacy_last_length_only_after_complete_byte_check() {
    let mut local = Cursor::new(b"I0a1a2");
    let items = [b"I0", b"a1", b"a2", b"a3", b"a4"];
    let result = run(verify(&mut local, Checkpoint { last_len: None, ..held() }, 5, 1, |i| {
        ready(Ok::<_, ()>(items[i].to_vec()))
    }));
    assert_eq!(result, Ok(VerifiedPosition { done: 3, bytes: 6, last_len: 2 }));
}

#[test]
fn dropping_pending_verification_does_not_fetch_later_items() {
    let mut local = Cursor::new(b"I0a1a2");
    let requests = RefCell::new(vec![]);
    {
        let mut pending = pin!(verify(&mut local, held(), 5, 1, |i| {
            requests.borrow_mut().push(i);
            std::future::pending::<Result<Vec<u8>, ()>>()
        }));
        assert_eq!(
            pending.as_mut().poll(&mut Context::from_waker(Waker::noop())),
            Poll::Pending
        );
    }
    assert_eq!(requests.into_inner(), [0]);
    assert_eq!(local.position(), 0);
}

#[test]
fn verified_resume_supplies_append_cursor() {
    let held_bytes = b"I0a1a2";
    let items = [b"I0", b"a1", b"a2", b"a3", b"a4"];
    let mut local = Cursor::new(held_bytes);
    let position = run(verify(&mut local, held(), items.len(), 1, |i| {
        ready(Ok::<_, ()>(items[i].to_vec()))
    })).unwrap();
    assert_eq!((position.done, position.bytes, position.last_len), (3, 6, 2));
    let mut output = held_bytes.to_vec();
    for item in &items[position.done..] {
        output.extend_from_slice(*item);
    }
    assert_eq!(output, b"I0a1a2a3a4");
}

#[test]
fn a_second_resolve_must_establish_a_fresh_cursor() {
    let items = [b"I0", b"a1", b"a2", b"a3", b"a4"];
    let mut original = Cursor::new(b"I0a1a2");
    assert!(run(verify(&mut original, held(), items.len(), 1, |i| {
        ready(Ok::<_, ()>(items[i].to_vec()))
    })).is_ok());
    let reordered = [b"I0", b"x1", b"a2", b"a3", b"a4"];
    let mut reopened = Cursor::new(b"I0a1a2");
    assert_eq!(run(verify(&mut reopened, held(), reordered.len(), 1, |i| {
        ready(Ok::<_, ()>(reordered[i].to_vec()))
    })), Err(Failure::Mismatch));
    assert_eq!(reopened.into_inner(), b"I0a1a2");
}
