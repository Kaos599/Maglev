// React hook for the assistant chat. Thin: wires real prefs, the secure-store key, expo/fetch and
// AppState into createChatController. The controller is kept per runner so the chat survives leaving the screen
// (the chat is also saved to the kv-store and restored when the controller is created).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useIsFocused } from 'expo-router';
import { fetch as expoFetch } from 'expo/fetch'; // Streaming fetch: response.body.getReader() (SDK 52+).
import type { AssistantChat, ToolRunner } from '../assistant/runtime.ts';
import { addTokensUsed, keyFor, type TaggedKey } from '../prefs/assistant.ts';
import { assistantPrefs, useAssistantPrefs } from '../prefs/assistantApp';
import { kvGet, kvSet } from '../prefs/kv';
import { createChatStore } from './chatStore.ts';
import { createStreamFn, withSavedPair, type FetchLike } from './client.ts';
import { setUnseenReply } from './unseenReply.ts';
import { createChatController, goneTargets, type ChatController } from './chatController.ts';
import { useEngineFact, type EngineTelemetryValue } from '../../context/EngineContext';

/** Every transfer there is, as one string: the same until one is added or removed. */
const transferIds = ({ telemetry, downloads }: EngineTelemetryValue) =>
  [...telemetry.torrents.map((t) => t.id), ...downloads.map((d) => `dl:${d.id}`)].join('\n');

// Tells the chat whether a key is there. It is tagged with the preset it belongs to; keyFor() returns it only for that preset.
// A request never uses it: it reads its own key, together with the address (withSavedPair).
let loadedKey: TaggedKey | null = null;
const controllers = new WeakMap<ToolRunner, ChatController>();
const chatStore = createChatStore({ getItem: kvGet, setItem: kvSet });

function controllerFor(runner: ToolRunner): ChatController {
  let c = controllers.get(runner);
  if (!c) {
    c = createChatController({
      runner,
      stream: withSavedPair(createStreamFn(expoFetch as unknown as FetchLike), () => assistantPrefs.readPair()),
      getPrefs: () => assistantPrefs.get(),
      getKey: () => keyFor(loadedKey, assistantPrefs.get()),
      onUnseenChange: setUnseenReply,
      store: chatStore,
      addUsage: (usage) => {
        assistantPrefs.update((p) => addTokensUsed(p, usage));
      },
    });
    controllers.set(runner, c);
  }
  return c;
}

export function useAssistantChat(runner: ToolRunner): AssistantChat {
  const controller = controllerFor(runner);
  const prefs = useAssistantPrefs();
  const [loaded, setLoaded] = useState<TaggedKey | null>(loadedKey);

  // Load the key from secure storage whenever the provider or its key name changes.
  useEffect(() => {
    let live = true;
    if (!prefs.keyRef) return;
    void assistantPrefs.readKey(prefs.presetId).then((k) => {
      if (!live) return;
      loadedKey = { presetId: prefs.presetId, key: k };
      setLoaded(loadedKey);
    });
    return () => {
      live = false;
    };
  }, [prefs.presetId, prefs.keyRef]);

  // A key is saved but not yet loaded for this provider (a switch in progress): do not look at the gate yet,
  // or the missing key would read as "removed" and clear the chat. Only a real removal (keyRef null) clears.
  const loadPending = prefs.keyRef !== null && (loaded === null || loaded.presetId !== prefs.presetId);

  // Prefs or key changed: recompute the gate; key removed means Clear, Assistant off means Disabled.
  useEffect(() => {
    if (loadPending) return;
    controller.refresh();
  }, [controller, prefs, loaded, loadPending]);

  // Going to the background does not stop a turn: it keeps running while the OS lets the app. Whether the
  // Assistant tab is in view decides if a finished reply is marked unseen.
  const focused = useIsFocused();
  useEffect(() => {
    controller.setFocused(focused);
  }, [controller, focused]);

  // A card whose download was removed elsewhere expires instead of looking valid until Confirm.
  // Checked when a transfer comes or goes and when the chat changes, not on every tick of a download's speed.
  const chat = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const liveIds = useEngineFact(transferIds);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const live = new Set<string>(liveIds ? liveIds.split('\n') : []);
    for (const id of live) seen.current.add(id);
    const targets = controller
      .getSnapshot()
      .items.flatMap((i) =>
        i.kind === 'card' && (i.state.kind === 'proposed' || i.state.kind === 'failed')
          ? (runner.cardTargets?.(i.id) ?? [runner.cardTarget(i.id)])
          : [],
      );
    const resolve = (h: string) => {
      const v = runner.registry.resolve(h, 'transfer');
      return v === null ? null : String(v);
    };
    for (const h of goneTargets(targets, resolve, live, seen.current)) controller.targetGone(h);
  }, [liveIds, chat.items, controller, runner]);

  return chat;
}
