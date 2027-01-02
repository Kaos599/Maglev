import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { banners, spaceCheckCopy } from '../../constants/copy';
import type { DownloadAdmission } from '../../utils/useDownloadAdmission';
import { Banner, Button } from '../ui';
import { CARD_TOO_BIG_TITLE } from '../../utils/downloadCopy';
import { addCopy } from '../../constants/addCopy.ts';

interface Props {
  admission: Pick<DownloadAdmission, 'doesntFit' | 'noSpace' | 'holder' | 'recheck' | 'tooBigForCard'>;
  /**
   * Runs `go` to leave for another screen. A browser sheet is a Modal, its own window on Android, so it must close
   * before the next screen can show; it passes a function that closes it and then runs `go`.
   */
  leave?: (go: () => void) => void;
  /**
   * The sheet can't be closed to leave (Change link is waiting on it): only Check again is offered, no action that
   * opens another screen.
   */
  stay?: boolean;
}

/**
 * "Not enough space" on a download sheet: the space to free and what holds it, with Check again (reads free space at
 * once), Free up space (the screen that lists finished downloads to remove) and, when another download holds the
 * space, Open it. Nothing shows while the download fits.
 */
export function NoSpaceBanner({ admission, leave, stay = false }: Props) {
  const router = useRouter();
  const { doesntFit, noSpace, holder, recheck, tooBigForCard } = admission;
  const [checking, setChecking] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const checkAgain = useCallback(async () => {
    setChecking(true);
    try {
      await recheck();
    } finally {
      // A read that throws must not leave the button spinning.
      if (alive.current) setChecking(false);
    }
  }, [recheck]);
  const go = useCallback((fn: () => void) => (leave ? leave(fn) : fn()), [leave]);
  if (!doesntFit) return null;
  // Over 4 GB for a FAT32 card: freeing space would not help, so only the reason shows.
  if (tooBigForCard) return <Banner tone="danger" title={CARD_TOO_BIG_TITLE} body={noSpace} />;
  return (
    <Banner
      tone="danger"
      title={banners.addDownload.notEnoughSpace.title}
      body={noSpace}
      extraAction={
        <>
          <Button label={spaceCheckCopy.checkAgain} variant="secondary" loading={checking} onPress={() => void checkAgain()} />
          {stay ? null : <Button label={spaceCheckCopy.freeUp} variant="ghost" onPress={() => go(() => router.push('/free-space'))} />}
          {holder && !stay ? (
            <Button
              label={spaceCheckCopy.openHolder}
              variant="ghost"
              accessibilityLabel={addCopy.openItem({ name: holder.name })}
              onPress={() =>
                go(() =>
                  holder.kind === 'torrent'
                    ? router.push({ pathname: '/torrent/[id]', params: { id: holder.id } })
                    : router.push({ pathname: '/download/[id]', params: { id: holder.id } }),
                )
              }
            />
          ) : null}
        </>
      }
    />
  );
}
