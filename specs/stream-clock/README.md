# One clock for a stream's picture and sound

A stream from a website often has adverts cut into it, and every advert counts its time from somewhere else. Maglev puts the pieces of such a stream into one mp4. The video has to run from start to end without freezing, and the sound has to stay with the picture through every cut.

The join sees only the time of the next picture and the next piece of sound. The two tracks are not cut at the same sample, so one of them always comes to a cut first. The model checks what the join may conclude from that, for a show with an advert in it where either track can be a little shorter, start late, fall silent or be missing.

Check it:

```bash
node scripts/check-models.js specs/stream-clock
```

## States

```mermaid
stateDiagram-v2
  state "Writing both tracks" as Writing
  state "One track jumped, writing the other" as Waiting
  state "Joined" as Joined
  state "Refused" as Refused
  [*] --> Writing
  Writing --> Waiting: the clock of one track goes back
  Waiting --> Writing: the other one jumps too, both move to the end of the run
  Writing --> Writing: both go ahead a long way, both move to the end of the run
  Waiting --> Refused: the other one never jumps
  Writing --> Joined: nothing is left
```

Refused is not lost: a stream in one file is kept as the `.ts` it came as, and separate picture and sound files are kept for Try again ([stream-join](../stream-join/README.md)).

## Rules

| Rule | In plain words |
|---|---|
| `InStep` | In a finished file the sound of every run is where it was against the picture. |
| `RunsFollow` | No run plays over the one before it, so no two pictures share one time. |
| `NoHole` | Where the clock jumped the next run starts right behind the last one. Nothing stands still. Only with picture and sound in files of their own, and only where a run has no sound or no picture, may a pause stay. |
| `WholeStreamsJoin` | A stream is refused only when one of its runs has no sound or no picture. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `StreamClock.cfg` | The track that comes to a jump first waits for the other. When both are there, both get the same shift, so that the run starts where the later of the two ended. When the other never jumps back, the join is refused. When only one track has a long pause in front of it, that may be a jump or a real pause: a stream in one file is refused, because it can stay as it came, and with files of their own the pause is kept, because nothing but the join makes them a video. After such a pause no other jump is closed. A pause in one track is no jump, and neither is a long step between pictures that are always far apart. | All rules hold. |
| `AsTheyCome.cfg` | Write every sample with the time it has on the clock. | `RunsFollow` breaks: an advert that starts over at zero is written over the start of the show. |
| `EachAlone.cfg` | Each track closes its own jumps. | `InStep` breaks: where the sound ended a little before the picture, everything after the cut is that much out of step, and it adds up. |
| `OneIsEnough.cfg` | A jump or a long pause in one track moves both at once. | `InStep` breaks: silence in the middle of a run is cut out of the picture's time too, and the rest of the run before a cut is moved with the run after it. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `WritePicture`, `WriteSound` | The loop of `writeJoin` in `storage/StreamMuxer.kt`: `StreamClock.next` names the track, `place` gives the time in the file, `wrote` remembers it |
| `Jump` | `StreamClock.jump` |
| `Refuse` | `StreamClock.refuse`, which throws `CANT_JOIN` |
| `Keeps` | The end of `StreamClock.next`, where `kept` is set |
| `Finish` | `next` returns `NONE`; `writeJoin` then checks that both tracks were read to their end and finishes the file |

## What the model leaves out

- Real lengths. Pictures and sound last equally long here, and every step back is a jump. In the code pictures are stored out of order, so a step back counts from a quarter of a second, and one of less than a second only when both tracks make it.
- A pause of one to ten seconds in both tracks at once that does not begin and end together. The code leaves it as it is, as a player would.
- Streams whose clock tells two stories (`Readable`). When sound goes missing at the end of a run and the next run starts inside that hole, or when a run without sound has the clock of another run, the times alone don't say which run the sound belongs to.
- The 33-bit clock that starts over after 26.5 hours. `StreamClock.start` and `jump` bring the sound to the same turn as the picture before any of this.
- A picture or a packet of sound that an encoder stamped wrong. `SteadyTimes` mends the time of a lone one, with the next ones back on the line, before `StreamClock` sees it.
- A part that a server sent twice, in one track only. With files of their own, `StreamClock.again` leaves the second copy out, when it lies inside what was written and both tracks end together after it. Everything else that goes back alone is refused.
- Tags in plain AAC that say the wrong time. When they don't go with the picture, or stand still, `writeJoin` counts both files from zero, as it does for sound without tags.
- Sound or pictures with other settings after a cut. An mp4 track states them once, so `writeJoin` refuses such a stream.
- Android closing Maglev. The join keeps nothing between two starts and begins again from the parts, which [stream-join](../stream-join/README.md) covers.
