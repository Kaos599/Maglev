import React, { useEffect, useState } from 'react';
import { AppState, Image, StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { maglevEngine, settingsStore } from 'maglev-engine';
import { radius } from '../../constants/theme';
import { useSettings } from '../../context/SettingsContext';
import { useTheme } from '../../context/ThemeContext';
import { guardedFetch, readCapped } from '../../utils/guardedFetch';
import { getBrowserPrefs, useBrowserPrefs } from '../../utils/prefs/browser';
import { bytesToBase64 } from '../../utils/subtitles/payload';
import type { MediaItem } from '../../utils/search/mediaLab';
import { PixelIcon } from '../PixelIcon';

/** Only public stills from the three provider CDNs. No search terms, signatures or user info. */
function publicStill(url: string): boolean {
  return url.length <= 512 && !/[\s\x00-\x1f]/.test(url) && (
    /^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/(?:mq|hq|sd|maxres)?default\.jpg$/.test(url) ||
    /^https:\/\/i1\.sndcdn\.com\/(?:artworks|avatars)-[\w-]+\.(?:jpg|png|webp)$/.test(url) ||
    /^https:\/\/i[012]\.hdslb\.com\/bfs\/(?:[\w-]+\/)+[\w-]+\.(?:jpg|jpeg|png|webp)$/.test(url)
  );
}

/** React Native Image gets only local bytes, so it cannot send a browser cookie or follow another address. */
async function loadStill(url: string, request: AbortController): Promise<string | undefined> {
  const stop = () => request.abort();
  const response = await guardedFetch(url, {
    credentials: 'omit',
    signal: request.signal,
    beforeRequest: async hop => {
      if (hop !== 0 || AppState.currentState !== 'active') throw new Error('Unavailable');
      const { proxy, vpnOnly, wifiOnly } = settingsStore.getSettings().network;
      if (proxy.enabled || vpnOnly || getBrowserPrefs().privateBrowsing) throw new Error('Unavailable');
      if (wifiOnly) {
        const state = await maglevEngine.getNetworkState();
        if (!state.ok || !state.connected || state.metered) throw new Error('Unavailable');
      }
    },
  });
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || response.url !== url || !mime || !/^image\/(jpeg|png|webp)$/.test(mime)) {
    stop();
    return;
  }
  const bytes = await readCapped(response, 256 * 1024, stop);
  if (bytes?.length && !request.signal.aborted) return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/** Decorative media artwork. The containing row supplies the title and all interaction. */
export function MediaLabThumbnail({ url, title, provider, expanded }: { expanded?: boolean; url?: string; title: string; provider?: MediaItem['provider'] }) {
  const audio = provider ? provider === 'soundcloud' : url?.startsWith('https://i1.sndcdn.com/');
  const { colors } = useTheme();
  const focused = useIsFocused();
  const { settings: { network } } = useSettings();
  const [browser] = useBrowserPrefs();
  const allowed = focused && !browser.privateBrowsing && !network.proxy.enabled && !network.vpnOnly;
  const source = allowed && url && publicStill(url) ? url : undefined;
  const [image, setImage] = useState<{ url: string; uri: string }>();
  useEffect(() => {
    setImage(undefined);
    if (!source) return;
    let pending: AbortController | undefined;
    let settled = false;
    const cancel = () => {
      pending?.abort();
      pending = undefined;
    };
    const start = () => {
      if (settled || pending) return;
      const request = new AbortController();
      pending = request;
      const timeout = setTimeout(() => request.abort(), 6000);
      void loadStill(source, request).then(uri => {
        if (uri && !request.signal.aborted) setImage({ url: source, uri });
      }).catch(() => undefined).finally(() => {
        clearTimeout(timeout);
        // A cancelled read can finish after the foreground retry has already started.
        if (pending === request) {
          pending = undefined;
          settled = true;
        }
      });
    };
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') start();
      else cancel();
    });
    if (AppState.currentState === 'active') start();
    return () => {
      listener.remove();
      cancel();
    };
  }, [source, network.wifiOnly]);
  return (
    <View style={[styles.frame, expanded && styles.expanded, { backgroundColor: colors.surfaceRaised, borderColor: colors.outline }]}
      pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <PixelIcon name={audio ? 'file-audio' : 'file-video'} color={colors.textMuted} />
      {image && image.url === source ? (
        <Image key={source} source={{ uri: image.uri }} style={StyleSheet.absoluteFill} resizeMode={expanded ? "contain" : "cover"}
          resizeMethod="resize" accessibilityIgnoresInvertColors accessibilityLabel={title}
          onError={() => setImage(current => current === image ? undefined : current)} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  expanded: { width: '100%', height: undefined, aspectRatio: 16 / 9, maxHeight: 360 },
  frame: { width: 96, height: 54, flexShrink: 0, borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
